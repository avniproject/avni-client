import _ from "lodash";
import {Consent, Individual, ObservationsHolder, StaticFormElementGroup} from "openchs-models";
import AbstractDataEntryState from "./AbstractDataEntryState";
import Wizard from "./Wizard";
import General from "../utility/General";
import ConsentDraft, {CONSENT_DRAFT_FIELDS} from "../service/consent/ConsentDraft";
import {validateConfirmation, validateSignerAge, validateSigner} from "../service/consent/ConsentRules";

export const CONSENT_PAGE = Object.freeze({notice: "notice", signer: "signer", form: "form", confirm: "confirm"});
export const CONSENT_MODE = Object.freeze({registration: "registration", change: "change", profile: "profile"});

const NOTICE_FIELDS = ["publishedNoticeUuid", "noticeLanguage", "versionLabel"];

// The consent being taken (#2285), held apart from the registration on the approval-form precedent. The Consent here
// is never saved by this state: it becomes a consent draft that the registration carries to its save (#2278).
class ConsentFormState extends AbstractDataEntryState {
    constructor(consent, validationResults, formElementGroup, wizard, filteredFormElements) {
        super(validationResults, formElementGroup, wizard, true, filteredFormElements);
        this.consent = consent;
    }

    static newConsent() {
        const consent = new Consent();
        consent.uuid = General.randomUUID();
        consent.observations = [];
        return consent;
    }

    // A copy, so leaving a change of consent never alters the draft the registration still holds.
    static consentFromDraft(draft) {
        const consent = ConsentFormState.newConsent();
        consent.publishedNoticeUuid = draft.publishedNoticeUuid;
        consent.noticeLanguage = draft.noticeLanguage;
        CONSENT_DRAFT_FIELDS.forEach((field) => consent[field] = _.isUndefined(draft[field]) ? null : draft[field]);
        consent.consentDate = _.isNil(draft.consentDate) ? null : new Date(draft.consentDate);
        consent.observations = ObservationsHolder.clone(draft.observations || []);
        return consent;
    }

    // Rules on the Consent form bind `individual` from the entity context. At registration nobody is saved yet, so
    // they get an empty person of the subject type: a rule on the subject type works, one on registration answers sees none.
    static contextIndividualFor(mode, subjectType, individual) {
        if (mode !== CONSENT_MODE.registration && !_.isNil(individual)) return individual;
        const person = Individual.createEmptySubjectInstance();
        person.subjectType = subjectType;
        return person;
    }

    static createWithForm(consent, form, formElementGroup, filteredFormElements, formElementStatuses) {
        const indexOfGroup = _.findIndex(form.getFormElementGroups(), (feg) => feg.uuid === formElementGroup.uuid) + 1;
        const state = new ConsentFormState(consent, [], formElementGroup, new Wizard(form.numberOfPages, indexOfGroup, indexOfGroup), filteredFormElements);
        state.observationsHolder.updatePrimitiveCodedObs(filteredFormElements, formElementStatuses);
        return state;
    }

    static createWithoutFormPages(consent, form) {
        return new ConsentFormState(consent, [], new StaticFormElementGroup(form), new Wizard(1), []);
    }

    get observationsHolder() {
        return new ObservationsHolder(this.consent.observations);
    }

    get staticFormElementIds() {
        return [];
    }

    getEntity() {
        return this.consent;
    }

    getEntityType() {
        return Consent.schema.name;
    }

    getEntityContext() {
        return {individual: this.contextIndividual};
    }

    getEffectiveDataEntryDate() {
        return _.isNil(this.consent.consentDate) ? new Date() : this.consent.consentDate;
    }

    // The signer always; the tick, the date and the age recheck (a person with a date of birth) on the last page only.
    validateEntity() {
        const results = validateSigner(this.consent);
        if (this.page !== CONSENT_PAGE.confirm) return results;
        results.push(...validateConfirmation(this.consent, {notBefore: this.notBefore}));
        results.push(validateSignerAge(this.individual, this.consent, this.options));
        return results;
    }

    // The notice and language are the ones shown; in change mode, where the notice is not shown again, the original's.
    toDraft() {
        const base = _.isNil(this.document) ? _.pick(this.originalDraft, NOTICE_FIELDS) : _.pick(ConsentDraft.start(this.document), NOTICE_FIELDS);
        return {
            ...base,
            ..._.fromPairs(CONSENT_DRAFT_FIELDS.map((field) => [field, _.isUndefined(this.consent[field]) ? null : this.consent[field]])),
            consentDate: this.consent.consentDate,
            under18: _.isNil(this.under18) ? null : this.under18,
            observations: this.consent.observations,
        };
    }

    // A whitelist (P-11 accepts that), so every field is listed here and in ConsentFormStateTest.
    clone() {
        const newState = new ConsentFormState();
        newState.consent = this.consent;
        newState.mode = this.mode;
        newState.subjectType = this.subjectType;
        newState.individual = this.individual;
        newState.contextIndividual = this.contextIndividual;
        newState.document = this.document;
        newState.notice = this.notice;
        newState.appLocale = this.appLocale;
        newState.decision = this.decision;
        newState.under18 = this.under18;
        newState.disabilityGuardian = this.disabilityGuardian;
        newState.options = this.options;
        newState.askDisability = this.askDisability;
        newState.blockedMessageKey = this.blockedMessageKey;
        newState.form = this.form;
        newState.hasFormPages = this.hasFormPages;
        newState.formComplete = this.formComplete;
        newState.page = this.page;
        newState.signerComplete = this.signerComplete;
        newState.canContinue = this.canContinue;
        newState.registerParams = this.registerParams;
        newState.originalDraft = this.originalDraft;
        newState.notBefore = this.notBefore;
        super.clone(newState);
        return newState;
    }
}

export default ConsentFormState;
