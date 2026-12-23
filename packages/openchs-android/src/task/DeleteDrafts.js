import General from "../utility/General";
import moment from "moment";
import _ from "lodash";
import BaseTask from "./BaseTask";
import ErrorHandler from "../utility/ErrorHandler";
import GlobalContext from "../GlobalContext";

// A draft registration's consent photos and recordings go with it (#2285). What the draft stored is copied before the
// delete, and its files are deleted only once the draft is gone, so a draft that stays keeps its files.
// A draft with no consent stored has no such files. Failing to delete the files is logged; the draft is already gone.
const deleteDraftSubject = (service, uuid, beanRegistry) => {
    const storedConsent = _.get(service.findByUUID(uuid), "consentDraft");
    service.deleteDraftSubjectByUUID(uuid);
    if (_.isEmpty(storedConsent)) return null;
    try {
        return beanRegistry.getService("consentService").discardDraftEvidence({uuid, getConsentDraft: () => JSON.parse(storedConsent)});
    } catch (e) {
        General.logError("DeleteDrafts", `Could not delete the consent files of DraftSubject ${uuid}: ${e.message}`);
        return null;
    }
};

const DRAFT_SERVICES = [
    {serviceName: "draftSubjectService", draftType: "DraftSubject", deleteByUUID: deleteDraftSubject},
    {serviceName: "draftEncounterService", draftType: "DraftEncounter", deleteByUUID: (service, uuid) => service.deleteDraftByUUID(uuid)},
    {serviceName: "draftEnrolmentService", draftType: "DraftEnrolment", deleteByUUID: (service, uuid) => service.deleteDraftByUUID(uuid)},
    {serviceName: "draftProgramEncounterService", draftType: "DraftProgramEncounter", deleteByUUID: (service, uuid) => service.deleteDraftByUUID(uuid)},
];

class DeleteDrafts extends BaseTask {
    deleteOldDrafts(beanRegistry, {serviceName, draftType, deleteByUUID}, ttlDate) {
        const service = beanRegistry.getService(serviceName);
        // Collected before deleting: Realm results are live and shrink as drafts go.
        const uuids = service.findAll().filtered('updatedOn <= $0', ttlDate).map(draft => draft.uuid);
        General.logInfo("DeleteDrafts", `Found ${uuids.length} ${draftType} records to delete`);
        const fileDeletions = [];
        uuids.forEach(uuid => {
            try {
                fileDeletions.push(deleteByUUID(service, uuid, beanRegistry));
            } catch (e) {
                General.logError("DeleteDrafts", `Could not delete ${draftType} ${uuid}: ${e.message}`);
                ErrorHandler.postScheduledJobError(e);
            }
        });
        return Promise.all(fileDeletions);
    }

    async execute() {
        try {
            await this.initDependencies();

            General.logInfo("DeleteDrafts", "Starting DeleteDrafts");
            const ttl = 30;
            const ttlDate = moment().subtract(ttl, 'days').endOf('day').toDate();
            General.logInfo("DeleteDrafts", `Deleting older drafts before ${ttlDate}`);
            // GlobalContext.db is always Realm; the registry's services are bound to the active backend.
            const beanRegistry = GlobalContext.getInstance().beanRegistry;
            for (const draftService of DRAFT_SERVICES) {
                await this.deleteOldDrafts(beanRegistry, draftService, ttlDate);
            }

            General.logInfo("DeleteDrafts", "Completed");
        } catch (e) {
            ErrorHandler.postScheduledJobError(e);
        }
    }
}

export default new DeleteDrafts();
