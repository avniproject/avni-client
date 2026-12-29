import BaseService from "./BaseService";
import Service from "../framework/bean/Service";
import {Concept, Consent, ConsentWithdrawal, Encounter, Individual, MediaQueue, ProgramEncounter, ProgramEnrolment} from 'openchs-models';
import General from "../utility/General";
import _ from 'lodash';
import {get, post, isHttpRequestSuccessful} from '../framework/http/requests';
import RNFetchBlob from 'react-native-blob-util';
import FileSystem from "../model/FileSystem";
import fs from 'react-native-fs';
import IndividualService from "./IndividualService";
import EncounterService from "./EncounterService";
import ProgramEncounterService from "./program/ProgramEncounterService";
import ProgramEnrolmentService from "./ProgramEnrolmentService";
import * as mime from 'react-native-mime-types';
import moment from "moment";
import I18n from 'i18n-js';
import ErrorUtil from "../framework/errorHandling/ErrorUtil";
import MediaUploadError from "../framework/errorHandling/MediaUploadError";
import AuthenticationError from "./AuthenticationError";
import {TransferStats} from "../utility/SyncBandwidth";
const PARALLEL_UPLOAD_COUNT = 1;
// The server refuses more names than this in one POST /media/uploadUrls.
const UPLOAD_URL_BATCH_SIZE = 50;
// S3 and MinIO answer an expired or wrong signature with 403; GCS answers an expired one with 400 ExpiredToken.
function isSignatureRejected(error) {
    return error.httpStatus === 403 || (error.httpStatus === 400 && _.includes(error.responseBody, 'ExpiredToken'));
}
// Room for one upload on a slow link, so a URL is not started this close to its expiry.
const UPLOAD_URL_EXPIRY_MARGIN_MS = 2 * 60 * 1000;
const UPLOAD_PROGRESS_TIMEOUT_MS = 60000;
const MAX_ERROR_BODY_LENGTH = 500;

async function responseBody(response) {
    try {
        return _.toString(await response.text());
    } catch (e) {
        return '';
    }
}

async function checkUploadStatus(response, mediaDisplayText) {
    const statusCode = response.info().status;
    if (!isHttpRequestSuccessful(statusCode)) {
        const error = new Error("Media upload failed. HTTP Status:" + statusCode + ". " + mediaDisplayText);
        error.httpStatus = statusCode;
        // Only a 400 needs its body read, to tell an expired GCS signature from a bad request.
        if (statusCode === 400) error.responseBody = (await responseBody(response)).substring(0, MAX_ERROR_BODY_LENGTH);
        throw error;
    }
    General.logDebug('MediaQueueService', `Upload of ${mediaDisplayText} done`);
}

function urlLifetimeMs(url) {
    const match = /[?&]X-(?:Amz|Goog)-Expires=(\d+)/.exec(url);
    return match ? Number(match[1]) * 1000 : null;
}

@Service("mediaQueueService")
class MediaQueueService extends BaseService {
    static DumpType = {
        Catchment: 'catchment',
        CatchmentSqlite: 'catchmentSqlite',
        Adhoc: 'Adhoc'
    }

    constructor(db, context) {
        super(db, context);
    }

    getSchema() {
        return MediaQueue.schema.name;
    }

    fileExistsInQueue(fileName) {
        return this.getAll().filtered(`fileName == '${fileName}'`).length > 0;
    }

    addToQueue(entity, schemaName, fileName, datatype, entityTargetField = "observations", conceptUUID) {
        //Guard against infinite loop. Uploading MediaQueueItem saves entity with the uploaded url.
        //This will trigger an addToQueue once again.
        const fileHasAlreadyBeenUploaded = _.startsWith(fileName, 'http');
        if (fileHasAlreadyBeenUploaded) {
            General.logDebug("MediaQueueService", `${fileName} has already been uploaded. Ignoring... `);
            return;
        }

        // Another phone took it and uploads it; queuing it here would upload it twice, or never.
        if (this.getService('clinicMediaService').isFromAnotherPhone(fileName)) return;
        General.logInfo('MediaQueueService', `Adding ${fileName} to queue`);
        if (this.fileExistsInQueue(fileName)) return;
        this.runInTransaction(() => {
            this.repository.create(
                MediaQueue.create(entity.uuid, schemaName, fileName, datatype, entityTargetField, conceptUUID));
        });
        this.getService('clinicMediaService').recordOwnMedia(fileName);
    }

    mediaItems(entity, schemaName) {
        if (!_.isFunction(entity.findMediaObservations)) return [];
        const items = [];
        if (schemaName === Individual.schema.name && !_.isEmpty(entity.getProfilePicture())) {
            items.push({fileName: entity.getProfilePicture(), type: 'Profile-Pics', entityTargetField: "profilePicture"});
        }
        _.forEach(entity.findMediaObservations(), (observation) => {
            const values = observation.concept.datatype === Concept.dataType.ImageV2
                ? _.map(JSON.parse(observation.getValue()), (mediaObject) => mediaObject.uri)
                : _.flatten([observation.getValue()]);
            values.forEach((fileName) => items.push({fileName, type: observation.concept.datatype, entityTargetField: "observations", conceptUUID: observation.concept.uuid}));
        });
        return items;
    }

    addMediaToQueue(entity, schemaName) {
        this.mediaItems(entity, schemaName).forEach(({fileName, type, entityTargetField, conceptUUID}) =>
            this.addToQueue(entity, schemaName, fileName, type, entityTargetField, conceptUUID));
    }

    popItem(mediaQueueItem) {
        General.logDebug("MediaQueueService", `Deleting Media QueueItem ${mediaQueueItem.uuid} - ${mediaQueueItem.fileName}`);
        const itemToBeDeleted = this.findByUUID(mediaQueueItem.uuid, MediaQueue.schema.name);
        this.transactionManager.write(() => this.getRepository(MediaQueue.schema.name).deleteInTransaction(itemToBeDeleted));
    }

    getDirByType(mediaQueueItem) {
        switch (mediaQueueItem.type) {
            case 'Image':
            case 'ImageV2':
                return FileSystem.getImagesDir();
            case 'Profile-Pics':
                return FileSystem.getProfilePicsDir();
            case 'Video':
                return FileSystem.getVideosDir();
            case 'Audio':
                return FileSystem.getAudioDir();
            case 'File':
                return FileSystem.getFileDir();
        }
    }

    getAbsoluteFileName(mediaQueueItem) {
        const directory = this.getDirByType(mediaQueueItem);
        return `${directory}/${mediaQueueItem.fileName}`;
    }

    getDumpUploadUrl(dumpType, fileName) {
        const serverUrl = this.getServerUrl();
        if (dumpType === MediaQueueService.DumpType.Catchment)
            return get(`${serverUrl}/media/mobileDatabaseBackupUrl/upload`, false, false);
        else if (dumpType === MediaQueueService.DumpType.CatchmentSqlite)
            return get(`${serverUrl}/media/fastSyncUpload`, false, false);
        else if (dumpType === MediaQueueService.DumpType.Adhoc)
            return get(`${serverUrl}/media/uploadUrl/${fileName}`, false, false);
    }

    // The server answers for every name or for none: any non-200 rejects before a URL is read.
    getUploadUrls(fileNames) {
        return post(`${this.getServerUrl()}/media/uploadUrls`, fileNames)
            .then((response) => response.json());
    }

    // Timed from before the request is sent, as the server signs while the request is in flight.
    async issueUploadUrls(mediaQueueItems) {
        const requestedAt = moment.now();
        const urls = await this.getUploadUrls(_.map(mediaQueueItems, 'fileName'));
        return {urls, requestedAt};
    }

    // Measured on the phone's clock alone, so the phone's clock being off from the server's does not matter.
    isNearExpiry(url, requestedAt) {
        const lifetime = urlLifetimeMs(url);
        if (lifetime === null) return false;
        // Half the lifetime at most, so a short-lived URL is not already near expiry when it arrives.
        const margin = Math.min(UPLOAD_URL_EXPIRY_MARGIN_MS, lifetime / 2);
        return moment.now() - requestedAt + margin >= lifetime;
    }

    getUploadUrl(mediaQueueItem) {
        return this.getUploadUrls([mediaQueueItem.fileName])
            .then((uploadUrls) => this.urlFor(mediaQueueItem, uploadUrls));
    }

    urlFor(mediaQueueItem, uploadUrls) {
        const url = uploadUrls[mediaQueueItem.fileName];
        if (_.isEmpty(url)) {
            throw new Error(`No upload URL was returned for ${mediaQueueItem.fileName}`);
        }
        return url;
    }

    mediaExists(mediaQueueItem) {
        return fs.exists(this.getAbsoluteFileName(mediaQueueItem));
    }

    uploadToUrl(url, mediaQueueItem) {
        General.logDebug("MediaQueueService", `Uploading media to ${url}`);
        const contentType = mime.lookup(mediaQueueItem.fileName);
        const uploadTask = RNFetchBlob
            .fetch('PUT', url, {
                "Content-Type": contentType,
            }, RNFetchBlob.wrap(this.getAbsoluteFileName(mediaQueueItem)));

        let jobTimeoutHandler = this.cancelUploadIfNoProgress(new Date(), uploadTask, mediaQueueItem.fileName)
        const returnPromise = uploadTask
            .then((x) => checkUploadStatus(x, mediaQueueItem.getDisplayText()))
            .finally(() => clearTimeout(jobTimeoutHandler));

        uploadTask.uploadProgress({interval: 1000},(sent, total) => {
            General.logDebug('MediaQueueService', `${mediaQueueItem.fileName} uploadProgress ${sent}/${total}`);
            clearTimeout(jobTimeoutHandler);
            jobTimeoutHandler = this.cancelUploadIfNoProgress(new Date(), uploadTask, mediaQueueItem.fileName);
        });
        return returnPromise;
    }

    cancelUploadIfNoProgress(lastProgressTime, uploadTask, fileName, onTimeout) {
        return setTimeout(() => {
            General.logDebug("MediaQueueService", `Canceling upload of ${fileName}. No progress since ${lastProgressTime}`);
            if (onTimeout) onTimeout();
            uploadTask.cancel();
        }, UPLOAD_PROGRESS_TIMEOUT_MS);
    }

    foregroundUpload(url, fullFilePath, cb) {
        General.logDebug("MediaQueueService", `foreground uploading ${fullFilePath} to ${url}`);
        // basename only: keeps the signed URL out of user-facing error messages
        const uploadFileName = url.split('?')[0].split('/').pop();
        const uploadTask = RNFetchBlob.fetch('PUT', url, {
            "Content-Type": "application/octet-stream",
        }, RNFetchBlob.wrap(fullFilePath));

        // cancel() rejects with a generic "canceled"; flag our stall so the error names it
        let stalled = false;
        const markStalled = () => { stalled = true; };
        let jobTimeoutHandler = this.cancelUploadIfNoProgress(new Date(), uploadTask, fullFilePath, markStalled);
        uploadTask.uploadProgress({interval: 1000}, (written, total) => {
            General.logDebug("MediaQueueService", 'uploaded', written / total);
            clearTimeout(jobTimeoutHandler);
            jobTimeoutHandler = this.cancelUploadIfNoProgress(new Date(), uploadTask, fullFilePath, markStalled);
            cb(written, total);
        });
        return uploadTask
            .then((x) => checkUploadStatus(x, uploadFileName))
            .catch((error) => {
                if (stalled)
                    throw new Error(`Upload stalled - no progress for ${UPLOAD_PROGRESS_TIMEOUT_MS / 1000} seconds`);
                throw error;
            })
            .finally(() => clearTimeout(jobTimeoutHandler));
    }

    deleteFile(mediaQueueItem) {
        let absoluteFileName = this.getAbsoluteFileName(mediaQueueItem);
        General.logDebug("MediaQueueService", `Deleting media ${absoluteFileName}`);
        return fs.unlink(absoluteFileName);
    }

    // Returns false when nothing referenced mediaQueueItem.fileName — the entity is then left
    // unwritten (no EntityQueue push of an unchanged entity).
    replaceObservation(mediaQueueItem, url) {
        General.logDebug("MediaQueueService", `Replacing observation with value ${url}`);
        return this.replaceMediaValue(mediaQueueItem, url.substring(0, url.indexOf("?")));
    }

    replaceMediaValue(mediaQueueItem, canonicalUrl) {
        const entity = this.findByUUID(mediaQueueItem.entityUUID, mediaQueueItem.entityName).cloneForEdit();
        if (mediaQueueItem.entityTargetField === "profilePicture") {
            entity.updateProfilePicture(canonicalUrl);
        } else if (mediaQueueItem.entityTargetField === "observations") {
            // Replaces the value in EVERY observation referencing it — the same file can be
            // referenced by multiple concepts (e.g. a rule-copied read-only display element),
            // which is also why the fileName-only dedup in addToQueue is sufficient.
            const replaced = entity.replaceMediaObservation(mediaQueueItem.fileName, canonicalUrl, mediaQueueItem.conceptUUID);
            if (!replaced) return false;
        } else {
            throw new Error(`Unknown entityTargetField '${mediaQueueItem.entityTargetField}' on MediaQueue item ${mediaQueueItem.uuid}`);
        }
        switch (mediaQueueItem.entityName) {
            case Individual.schema.name:
                this.getService(IndividualService).updateObservations(entity);
                break;
            case Encounter.schema.name:
                this.getService(EncounterService).updateObservations(entity);
                break;
            case ProgramEncounter.schema.name:
                this.getService(ProgramEncounterService).updateObservations(entity);
                break;
            case ProgramEnrolment.schema.name:
                this.getService(ProgramEnrolmentService).updateObservations(entity);
                break;
            case Consent.schema.name:
            case ConsentWithdrawal.schema.name:
                this.getService("consentService").updateObservations(entity, mediaQueueItem.entityName);
                break;
            default:
                throw new Error(`Unknown entityName '${mediaQueueItem.entityName}' on MediaQueue item ${mediaQueueItem.uuid}`);
        }
        return true;
    }

    // A missing file is left in the queue so it can be surfaced to the user; nothing is requested for it.
    async itemsWithMediaPresent(mediaQueueItems) {
        const exists = await Promise.all(_.map(mediaQueueItems, (mediaQueueItem) => this.mediaExists(mediaQueueItem)));
        return _.filter(mediaQueueItems, (mediaQueueItem, i) => {
            if (!exists[i]) this.logMissing(mediaQueueItem);
            return exists[i];
        });
    }

    logMissing(mediaQueueItem) {
        General.logDebug("MediaQueueService", `mediaQueueItem ${mediaQueueItem.fileName} does not exist. Ignoring...`);
    }

    // Only the PUT is timed; summing PUT times assumes PARALLEL_UPLOAD_COUNT stays 1.
    async timedUploadToUrl(uploadUrl, mediaQueueItem) {
        const putStart = performance.now();
        await this.uploadToUrl(uploadUrl, mediaQueueItem);
        await this.recordUploadedFile(mediaQueueItem, General.elapsedMs(putStart));
    }

    resetUploadStats() {
        this.uploadStats = new TransferStats();
    }

    getUploadStats() {
        return this.uploadStats;
    }

    // A size that can't be read leaves the file out of the speed rather than failing the upload.
    recordUploadedFile(mediaQueueItem, transferMs) {
        return Promise.resolve()
            .then(() => fs.stat(this.getAbsoluteFileName(mediaQueueItem)))
            .then(({size}) => {
                if (this.uploadStats) this.uploadStats.add({bytes: Number(size), transferMs});
            })
            .catch((error) => General.logDebug("MediaQueueService",
                `Could not read size of ${mediaQueueItem.fileName}: ${error}`));
    }

    // A URL checked before the upload started can still expire during it, or carry no lifetime to check.
    async uploadWithFreshUrlOnRejection(mediaQueueItem, uploadUrl) {
        try {
            await this.timedUploadToUrl(uploadUrl, mediaQueueItem);
            return uploadUrl;
        } catch (error) {
            if (!isSignatureRejected(error)) throw error;
            General.logInfo("MediaQueueService", `Upload of ${mediaQueueItem.fileName} was refused with ${error.httpStatus}; retrying once with a fresh URL`);
            const freshUrl = await this.getUploadUrl(mediaQueueItem);
            await this.timedUploadToUrl(freshUrl, mediaQueueItem);
            return freshUrl;
        }
    }

    async uploadMediaQueueItem(mediaQueueItem, uploadUrl) {
        // The user can remove a photo while a long media sync is still working through the queue.
        if (!await this.mediaExists(mediaQueueItem)) {
            this.logMissing(mediaQueueItem);
            return;
        }
        const url = await this.uploadWithFreshUrlOnRejection(mediaQueueItem, uploadUrl);
        const replaced = this.replaceObservation(mediaQueueItem, url);
        if (!replaced) {
            // Benign causes are common — the user edited/removed the photo between enqueue
            // and sync — so log loudly but don't page.
            const message = `replaceMediaObservation found no observation referencing '${mediaQueueItem.fileName}' on ${mediaQueueItem.entityName} ${mediaQueueItem.entityUUID} (concept ${mediaQueueItem.conceptUUID})`;
            General.logError("MediaQueueService", message);
        }
        return this.popItem(mediaQueueItem);
    }

    isMediaUploadRequired() {
        return this.findAll().length > 0;
    }

    // Stops at the first failure; a refused URL request fails its whole group.
    async uploadMedia(statusMessageCallback) {
        this.resetUploadStats();
        const mediaQueueItems = _.map(this.findAll(), (mediaQueueItem) => mediaQueueItem.clone());
        General.logDebug("MediaQueueService", `Number of media queue items: ${mediaQueueItems.length}`);
        General.logInfo("MediaQueueService", `Upload URL batch size ${UPLOAD_URL_BATCH_SIZE}, upload batch size ${PARALLEL_UPLOAD_COUNT}`);
        const startTime = moment.now();
        try {
            let count = 0;
            for (const queuedGroup of _.chunk(mediaQueueItems, UPLOAD_URL_BATCH_SIZE)) {
                const group = await this.itemsWithMediaPresent(queuedGroup);
                count += queuedGroup.length - group.length;
                if (_.isEmpty(group)) continue;
                const chunks = _.chunk(group, PARALLEL_UPLOAD_COUNT);
                let issued = await this.issueUploadUrls(group);
                for (const [chunkIndex, mediaQueueItemsChunk] of chunks.entries()) {
                    if (statusMessageCallback) {
                        statusMessageCallback(`${I18n.t("uploadMedia")} (${count}/${mediaQueueItems.length})`);
                    }
                    // Every URL is looked up before any upload starts, so a missing one cannot orphan a running upload.
                    let urls = _.map(mediaQueueItemsChunk, (mediaQueueItem) => this.urlFor(mediaQueueItem, issued.urls));
                    if (_.some(urls, (url) => this.isNearExpiry(url, issued.requestedAt))) {
                        General.logInfo("MediaQueueService", `Upload URLs are close to expiry; asking again for the rest of the group`);
                        issued = await this.issueUploadUrls(_.flatten(chunks.slice(chunkIndex)));
                        urls = _.map(mediaQueueItemsChunk, (mediaQueueItem) => this.urlFor(mediaQueueItem, issued.urls));
                    }
                    await Promise.all(_.map(mediaQueueItemsChunk,
                        (mediaQueueItem, i) => this.uploadMediaQueueItem(mediaQueueItem, urls[i])));
                    count += mediaQueueItemsChunk.length;
                    General.logInfo("MediaQueueService", `MediaUpload: Time taken ${(moment.now() - startTime)}`);
                }
            }
            General.logInfo("MediaQueueService", `MediaUpload:Total time taken ${(moment.now() - startTime)}`);
        } catch (error) {
            General.logError("MediaQueueService", error);
            ErrorUtil.notifyBugsnag(error, "MediaQueueService");
            // Unwrapped, so SyncComponent still sends an expired session to login.
            if (error instanceof AuthenticationError) throw error;
            // Wrapped so the sync dialog can say a media file is stuck.
            throw new MediaUploadError(error);
        }
    }
}

export default MediaQueueService;
