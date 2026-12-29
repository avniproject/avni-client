import BaseService from "../BaseService";
import Service from "../../framework/bean/Service";
import {DraftSubject, ObservationsHolder} from "avni-models";
import FormMappingService from "../FormMappingService";
import IdentifierAssignmentService from "../IdentifierAssignmentService";
import UpdateMode from "../../repository/UpdateMode";

@Service("draftSubjectService")
class DraftSubjectService extends BaseService {

    constructor(db, context) {
        super(db, context);
    }

    getSchema() {
        return DraftSubject.schema.name;
    }

    saveDraftSubject(subject) {
        ObservationsHolder.convertObsForSave(subject.observations);
        const registrationForm = this.getService(FormMappingService).findRegistrationForm(subject.subjectType);
        this.transactionManager.write(() => {
            this.repository.create(subject, UpdateMode.Modified);
            this.getService(IdentifierAssignmentService).assignPopulatedIdentifiersFromObservations(registrationForm, subject.observations);
        });
    }

    // Change consent (#2285) on a registration with a draft: only the draft's consent is rewritten. False when there is no draft.
    updateConsentDraft(subjectUUID, storableConsentDraft) {
        if (!this.findByUUID(subjectUUID)) return false;
        this.transactionManager.write(() => {
            this.repository.create({uuid: subjectUUID, consentDraft: JSON.stringify(storableConsentDraft)}, UpdateMode.Modified);
        });
        return true;
    }

    deleteDraftSubjectByUUID(subjectUUID) {
        const draftSubject = this.findByUUID(subjectUUID);
        if (draftSubject) {
            this.transactionManager.write(() => {
                this.repository.deleteInTransaction(draftSubject.observations);
                this.safeDelete(draftSubject.registrationLocation);
                this.repository.deleteInTransaction(draftSubject);
            });
        }
    }
}

export default DraftSubjectService;
