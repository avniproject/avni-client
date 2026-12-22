import _ from "lodash";
import {Consent, ConsentStatus, EntityQueue, Individual, ObservationsHolder, Privilege} from "openchs-models";
import Service from "../../framework/bean/Service";
import BaseService from "../BaseService";
import PrivilegeService from "../PrivilegeService";
import PublishedConsentNoticeService from "./PublishedConsentNoticeService";
import {ENGLISH} from "../../utility/NoticeLanguage";
import General from "../../utility/General";
import UpdateMode from "../../repository/UpdateMode";
import {CONSENT_DRAFT_FIELDS} from "./ConsentDraft";

const NEEDS_SYNC = "needsSync";
const SOURCE_APP = "app";

const setAudit = (record, userInfo) => {
    record.createdByUUID = userInfo.userUUID;
    record.createdBy = userInfo.name;
    record.lastModifiedByUUID = userInfo.userUUID;
    record.lastModifiedBy = userInfo.name;
};

const consentRequired = (subjectType) => {
    try {
        return !_.isNil(subjectType) && _.get(subjectType.getSettings(), "consentRequired") === true;
    } catch (e) {
        return false;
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
        if (!consentRequired(subjectType)) return {allowed: true};
        const noticeService = this._noticeService();
        const document = noticeService.documentFor(noticeService.getLive(subjectType), ENGLISH);
        return _.isNil(document) ? {allowed: false, reason: NEEDS_SYNC} : {allowed: true};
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
        return ConsentStatus.of({subjectType, liveNotice: this._noticeService().getLive(subjectType), consents, withdrawals, registrationDate});
    }

    hasEditOrRegister(subjectType) {
        const privilegeService = this.getService(PrivilegeService);
        if (privilegeService.hasAllPrivileges()) return true;
        const criteria = `(privilege.name = '${Privilege.privilegeName.registerSubject}' OR privilege.name = '${Privilege.privilegeName.editSubject}') AND privilege.entityType = '${Privilege.privilegeEntityType.subject}'`;
        return _.includes(privilegeService.allowedEntityTypeUUIDListForCriteria(criteria, "subjectTypeUuid"), _.get(subjectType, "uuid"));
    }

    canWithdraw(individual) {
        return this.hasEditOrRegister(individual.subjectType) && ConsentStatus.canWithdraw(this._records(individual));
    }

    canCaptureConsent(individual) {
        return this.hasEditOrRegister(individual.subjectType) && ConsentStatus.canCaptureConsent(this.statusFor(individual).status);
    }
}

export default ConsentService;
