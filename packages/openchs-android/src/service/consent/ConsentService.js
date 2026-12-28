import _ from "lodash";
import moment from "moment";
import fs from "react-native-fs";
import {Concept, Consent, ConsentStatus, ConsentWithdrawal, EntityQueue, Individual, ObservationsHolder, Privilege} from "openchs-models";
import Service from "../../framework/bean/Service";
import BaseService from "../BaseService";
import PrivilegeService from "../PrivilegeService";
import PublishedConsentNoticeService from "./PublishedConsentNoticeService";
import {ENGLISH} from "../../utility/NoticeLanguage";
import General from "../../utility/General";
import UpdateMode from "../../repository/UpdateMode";
import ConsentDraft, {CONSENT_DRAFT_FIELDS} from "./ConsentDraft";
import {SIGNER, under18AnswerOf} from "./ConsentRules";

const NEEDS_SYNC = "needsSync";

// The values the server stores for who asked for a withdrawal and how it was made (#2287).
export const WITHDRAWAL_REQUESTED_BY = Object.freeze({person: "PERSON", parentOrGuardian: "PARENT_OR_GUARDIAN"});
export const WITHDRAWAL_METHOD_FIELD_WORKER = "FIELD_WORKER";
const SOURCE_APP = "app";

const setAudit = (record, userInfo) => {
    record.createdByUUID = userInfo.userUUID;
    record.createdBy = userInfo.name;
    record.lastModifiedByUUID = userInfo.userUUID;
    record.lastModifiedBy = userInfo.name;
};

// Settings that cannot be read are "unknown", never "off": registration must not open and save no consent.
const UNKNOWN = "unknown";
const consentRequirement = (subjectType) => {
    if (_.isNil(subjectType)) return false;
    try {
        return _.get(subjectType.getSettings(), "consentRequired") === true;
    } catch (e) {
        return UNKNOWN;
    }
};

// Consent rules on the phone (#2278). A status is worked out each time it is asked for, never stored.
@Service("consentService")
class ConsentService extends BaseService {
    constructor(db, context) {
        super(db, context);
    }

    getSchema() {
        return Consent.schema.name;
    }

    _noticeService() {
        return this.getService(PublishedConsentNoticeService);
    }

    // A new registration on a subject type with consent on needs its live notice, with English text, on the phone.
    canRegister(subjectType) {
        const requirement = consentRequirement(subjectType);
        if (requirement === UNKNOWN) return {allowed: false, reason: NEEDS_SYNC};
        if (!requirement) return {allowed: true};
        const noticeService = this._noticeService();
        const document = noticeService.documentFor(noticeService.getLive(subjectType), ENGLISH);
        return _.isNil(document) ? {allowed: false, reason: NEEDS_SYNC} : {allowed: true};
    }

    // True when a new person on this subject type must be saved with a consent. Unreadable settings count as required.
    isConsentRequired(subjectType) {
        return consentRequirement(subjectType) !== false;
    }

    // A new record from a consent draft. The notice and language come from the draft: what was shown, not what is live now.
    buildConsent(individual, draft, now = new Date()) {
        const consent = new Consent();
        consent.uuid = General.randomUUID();
        consent.individual = individual;
        consent.publishedNoticeUuid = draft.publishedNoticeUuid;
        consent.noticeLanguage = draft.noticeLanguage;
        consent.consentDate = _.isNil(draft.consentDate) ? now : new Date(draft.consentDate);
        CONSENT_DRAFT_FIELDS.forEach((field) => consent[field] = _.isUndefined(draft[field]) ? null : draft[field]);
        consent.observations = ObservationsHolder.clone(draft.observations || []);
        ObservationsHolder.convertObsForSave(consent.observations);
        consent.savedDateTime = now;
        consent.source = SOURCE_APP;
        consent.voided = false;
        setAudit(consent, this.getUserInfo() || {});
        return consent;
    }

    // Runs inside the caller's write: the record, its upload, its photos, and the person's list, together or not at all.
    // On Realm the person's consents list is filled in the same write, as ProgramEnrolmentService.enrol does for enrolments.
    saveRecordInTransaction(individual, record, schemaName) {
        const saved = this.getRepository(schemaName).create(record, UpdateMode.Modified);
        this.getRepository(EntityQueue.schema.name).create(EntityQueue.create(saved, schemaName));
        this.getService("mediaQueueService").addMediaToQueue(saved, schemaName);
        if (schemaName === Consent.schema.name) individual.addConsent(saved);
        else individual.addConsentWithdrawal(saved);
        this.getRepository(Individual.schema.name).create(individual, true);
        return saved;
    }

    addConsentInTransaction(individual, draft) {
        return this.saveRecordInTransaction(individual, this.buildConsent(individual, draft), Consent.schema.name);
    }

    // The person is re-read inside the write, so a copy taken when the profile opened never overwrites what was saved since.
    _saveForPerson(individual, saveFn) {
        return this.transactionManager.write(() => saveFn(this.findByUUID(individual.uuid, Individual.schema.name)));
    }

    // A consent captured from the profile; the same write shape as a registration's.
    saveConsent(individual, draft) {
        return this._saveForPerson(individual, (person) => this.addConsentInTransaction(person, draft));
    }

    // `document` is what the withdrawal screen showed (PublishedConsentNoticeService.withdrawalDocumentFor), or null
    // when the phone had no notice: then the withdrawal names no notice and no language. A direct withdrawal has a null consent.
    buildWithdrawal(individual, {consentUuid = null, withdrawalDate, requestedBy = null, method = null, reason = null, observations = []} = {}, document, now = new Date()) {
        const withdrawal = new ConsentWithdrawal();
        withdrawal.uuid = General.randomUUID();
        withdrawal.individual = individual;
        withdrawal.consentUuid = _.isEmpty(consentUuid) ? null : consentUuid;
        withdrawal.publishedNoticeUuid = _.isNil(document) ? null : document.notice.uuid;
        withdrawal.noticeLanguage = _.isNil(document) ? null : document.language;
        withdrawal.withdrawalDate = moment(_.isNil(withdrawalDate) ? now : withdrawalDate).startOf("day").toDate();
        withdrawal.requestedBy = requestedBy;
        withdrawal.method = method;
        withdrawal.reason = reason;
        withdrawal.observations = ObservationsHolder.clone(observations);
        ObservationsHolder.convertObsForSave(withdrawal.observations);
        withdrawal.savedDateTime = now;
        withdrawal.source = SOURCE_APP;
        withdrawal.voided = false;
        setAudit(withdrawal, this.getUserInfo() || {});
        return withdrawal;
    }

    // What the withdrawal screen records (#2287): today, in person to the field worker, naming the person's current
    // consent. A guardian's consent is withdrawn at the parent or guardian's request. A consent with no signer (paper,
    // an outside system) counts as the person's own, as does a direct withdrawal with no consent.
    withdrawalFieldsFor(individual, now = new Date()) {
        // From the records, never from the status: a guardian's consent stays the guardian's even when consent is
        // switched off and the status has nothing to say.
        const latest = _.head(this.historyFor(individual));
        const consent = !_.isNil(latest) && latest.kind === "consent" ? latest.record : null;
        const signer = _.get(consent, "signer");
        const byGuardian = !_.isNil(signer) && signer !== SIGNER.self;
        return {
            consentUuid: _.isNil(consent) ? null : consent.uuid,
            withdrawalDate: now,
            requestedBy: byGuardian ? WITHDRAWAL_REQUESTED_BY.parentOrGuardian : WITHDRAWAL_REQUESTED_BY.person,
            method: WITHDRAWAL_METHOD_FIELD_WORKER,
        };
    }

    // Never asks whether registration may start, and never waits for a sync.
    saveWithdrawal(individual, withdrawal) {
        return this._saveForPerson(individual, (person) => {
            withdrawal.individual = person;
            return this.saveRecordInTransaction(person, withdrawal, ConsentWithdrawal.schema.name);
        });
    }

    // After a media upload the stored link replaces the file name. The record is not queued again: the upload holds it
    // back until its media is up (SyncService), and the server ignores a repeat of one already sent.
    updateObservations(record, schemaName) {
        this.transactionManager.write(() => {
            ObservationsHolder.convertObsForSave(record.observations);
            this.getRepository(schemaName).create({uuid: record.uuid, observations: record.observations}, UpdateMode.Modified);
        });
    }

    // Photos and recordings taken on the consent step are files on the phone before anything is saved (#2285). Leaving the
    // step deletes them, except those a draft still points at (`keep`). A file already gone is logged, never thrown.
    discardUnsavedEvidence(observations, keep = []) {
        const mediaQueueService = this.getService("mediaQueueService");
        const filesOf = (answers) => {
            const holder = new Consent();
            holder.observations = _.toArray(answers || []);
            return mediaQueueService.mediaItems(holder, Consent.schema.name);
        };
        const kept = new Set(filesOf(keep).map((item) => item.fileName));
        const toDelete = filesOf(observations).filter((item) => !kept.has(item.fileName));
        return Promise.all(toDelete.map((item) => {
            const path = `${mediaQueueService.getDirByType(item)}/${item.fileName}`;
            return Promise.resolve()
                .then(() => fs.unlink(path))
                .catch((e) => General.logWarn("ConsentService", `Could not delete consent evidence ${item.fileName}: ${e.message}`));
        }));
    }

    // The photos and recordings of the consent a draft registration stored, deleted when that draft is deleted from the
    // list or its consent is taken again (#2285). A stored consent that cannot be read is logged and left.
    discardDraftEvidence(draftSubject, keep = []) {
        let observations;
        try {
            const stored = draftSubject.getConsentDraft();
            if (_.isNil(stored)) return Promise.resolve([]);
            observations = ConsentDraft.fromStorable(stored, (conceptUUID) => this.findByUUID(conceptUUID, Concept.schema.name)).observations;
        } catch (e) {
            General.logWarn("ConsentService", `Could not read the consent of draft ${draftSubject.uuid} to delete its files: ${e.message}`);
            return Promise.resolve([]);
        }
        return this.discardUnsavedEvidence(observations, keep);
    }

    // The consent kept in a draft registration, or null when the consent step must ask again: no consent was taken,
    // it cannot be read, its notice is no longer on the phone, a newer notice that needs fresh consent has arrived, or
    // nobody was asked whether the person is under 18.
    consentDraftForResume(draftSubject) {
        try {
            const stored = draftSubject.getConsentDraft();
            if (_.isNil(stored)) return null;
            const notices = this._noticeService().allFor(draftSubject.subjectType);
            if (ConsentStatus.draftNeedsReconsent(stored.publishedNoticeUuid, notices)) return null;
            if (_.isNil(under18AnswerOf(stored))) return null;
            return ConsentDraft.fromStorable(stored, (conceptUUID) => this.findByUUID(conceptUUID, Concept.schema.name));
        } catch (e) {
            General.logWarn("ConsentService", `Draft ${draftSubject.uuid} has a consent that cannot be resumed; asking again`);
            return null;
        }
    }

    _records(individual) {
        return {
            consents: _.toArray(individual.consents),
            withdrawals: _.toArray(individual.consentWithdrawals),
            registrationDate: individual.registrationDate,
        };
    }

    statusFor(individual) {
        const subjectType = individual.subjectType;
        const {consents, withdrawals, registrationDate} = this._records(individual);
        const noticeService = this._noticeService();
        // Every notice, not only the live one: one that asked for a fresh consent still counts after another replaced it.
        return ConsentStatus.of({
            subjectType, liveNotice: noticeService.getLive(subjectType), notices: noticeService.allFor(subjectType),
            consents, withdrawals, registrationDate,
        });
    }

    // Every non-voided consent and withdrawal, newest first (#2286). The order is ConsentStatus's: the date entered, by
    // day, then the save time, so the first entry is always the record the status comes from.
    historyFor(individual) {
        const {consents, withdrawals} = this._records(individual);
        const entries = _.concat(
            _.reject(consents, "voided").map((record) => ({kind: "consent", record, date: record.consentDate})),
            _.reject(withdrawals, "voided").map((record) => ({kind: "withdrawal", record, date: record.withdrawalDate}))
        );
        return _.sortBy(entries, [
            ({date}) => moment(date).startOf("day").valueOf(),
            ({record}) => _.isNil(record.savedDateTime) ? -Infinity : moment(record.savedDateTime).valueOf(),
        ]).reverse();
    }

    // A consent captured now may not be dated before this, or it would not become the person's current record.
    latestRecordDate(individual) {
        const latest = _.head(this.historyFor(individual));
        return _.isNil(latest) ? null : latest.date;
    }

    currentWithdrawal(individual) {
        const {status, current} = this.statusFor(individual);
        return status === ConsentStatus.statuses.Withdrawn ? current : null;
    }

    // A record leaves the upload queue once the server has it. A consent held back for its photos keeps its row, so it
    // reads as not synced, which it is.
    isSynced(record) {
        return this.findAll(EntityQueue.schema.name).filtered("entityUUID = $0", record.uuid).length === 0;
    }

    hasEditOrRegister(subjectType) {
        const privilegeService = this.getService(PrivilegeService);
        if (privilegeService.hasAllPrivileges()) return true;
        const criteria = `(privilege.name = '${Privilege.privilegeName.registerSubject}' OR privilege.name = '${Privilege.privilegeName.editSubject}') AND privilege.entityType = '${Privilege.privilegeEntityType.subject}'`;
        return _.includes(privilegeService.allowedEntityTypeUUIDListForCriteria(criteria, "subjectTypeUuid"), _.get(subjectType, "uuid"));
    }

    // Never for a voided person (#2287), as for capture.
    canWithdraw(individual) {
        return individual.voided !== true && this.hasEditOrRegister(individual.subjectType) && ConsentStatus.canWithdraw(this._records(individual));
    }

    // Never for a voided person (#2286).
    canCaptureConsent(individual) {
        return individual.voided !== true && this.hasEditOrRegister(individual.subjectType) && ConsentStatus.canCaptureConsent(this.statusFor(individual).status);
    }

    // Everything the profile shows about a person's consent (#2286), read once when the dashboard loads, regains focus
    // or a sync ends, and reused on every draw. The person is read afresh: the copy a screen holds can be stale on SQLite.
    // Null when the person is no longer on the phone.
    profileFor(individual) {
        const person = this.findByUUID(individual.uuid, Individual.schema.name);
        if (_.isNil(person)) return null;
        const statusResult = this.statusFor(person);
        const history = this.historyFor(person);
        const records = _.uniqBy(_.compact([statusResult.current, ...history.map(({record}) => record)]), "uuid");
        const noticeService = this._noticeService();
        const versionLabels = {};
        _.uniq(_.compact(records.map((record) => record.publishedNoticeUuid))).forEach((uuid) => {
            const notice = noticeService.findByUuid(uuid);
            if (!_.isNil(notice)) versionLabels[uuid] = notice.versionLabel;
        });
        return {
            individualUUID: person.uuid,
            statusResult,
            history,
            voided: person.voided === true,
            canCapture: person.voided !== true && this.hasEditOrRegister(person.subjectType) && ConsentStatus.canCaptureConsent(statusResult.status),
            canWithdraw: this.canWithdraw(person),
            versionLabels,
            syncedUUIDs: records.filter((record) => this.isSynced(record)).map((record) => record.uuid),
            form: this.getService("FormMappingService").findConsentForm(person.subjectType),
        };
    }

    // Asked again just before a captured consent is saved (#2286), on the person read afresh: a sync during the step
    // may have brought in a consent, a withdrawal or a change to what this user may do, and the date entered must not
    // be before the latest record.
    captureStillAllowed(individual, consentDraft) {
        const person = this.findByUUID(individual.uuid, Individual.schema.name);
        if (_.isNil(person) || !this.canCaptureConsent(person)) return false;
        const latest = this.latestRecordDate(person);
        const date = _.get(consentDraft, "consentDate");
        return _.isNil(latest) || _.isNil(date) || !moment(date).isBefore(moment(latest), "day");
    }
}

export default ConsentService;
