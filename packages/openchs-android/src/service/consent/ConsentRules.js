import _ from "lodash";
import moment from "moment";
import {ValidationResult} from "openchs-models";

// The rules of the consent step (#2285), kept apart from any screen so they can be tested on their own.
// The value lists are the ones the server stores; openchs-models has no constants for them.
export const SIGNER = Object.freeze({
    self: "SELF",
    parentOrGuardianOfMinor: "PARENT_OR_GUARDIAN_OF_MINOR",
    guardianOfPersonWithDisability: "GUARDIAN_OF_PERSON_WITH_DISABILITY",
});

export const IDENTIFIED_BY = Object.freeze({
    idSeen: "ID_SEEN",
    knownToFieldWorker: "KNOWN_TO_FIELD_WORKER",
    courtOrAuthorityOrder: "COURT_OR_AUTHORITY_ORDER",
    other: "OTHER",
});

export const GUARDIANSHIP_BASIS = Object.freeze({
    courtOrder: "COURT_ORDER",
    authorityOrder: "AUTHORITY_ORDER",
    noFormalOrder: "NO_FORMAL_ORDER",
});

// The subject type settings keys the server writes (avni-server SubjectTypeConsentService).
export const GUARDIAN_SETTINGS = Object.freeze({
    minor: "minorGuardianAllowed",
    disability: "disabilityGuardianAllowed",
});

export const CONSENT_KEYS = Object.freeze({
    signer: "CONSENT_SIGNER",
    guardianName: "CONSENT_GUARDIAN_NAME",
    guardianRelationship: "CONSENT_GUARDIAN_RELATIONSHIP",
    guardianIdentifiedBy: "CONSENT_GUARDIAN_IDENTIFIED_BY",
    guardianIdentifiedByNote: "CONSENT_GUARDIAN_IDENTIFIED_BY_NOTE",
    guardianshipBasis: "CONSENT_GUARDIANSHIP_BASIS",
    fieldWorkerConfirmed: "CONSENT_FIELD_WORKER_CONFIRMED",
    consentDate: "CONSENT_DATE",
    signerAge: "CONSENT_SIGNER_AGE",
});

export const PARENT_OPTION_OFF = "consentParentOptionOff";
export const MINOR_NEEDS_GUARDIAN = "consentMinorNeedsGuardian";
const REQUIRED = "emptyValidationMessage";

// Unreadable settings count as both options off. Registration does not open then anyway: canRegister refuses them.
export function guardianOptions(subjectType) {
    try {
        const settings = (subjectType && subjectType.getSettings()) || {};
        return {minor: settings[GUARDIAN_SETTINGS.minor] === true, disability: settings[GUARDIAN_SETTINGS.disability] === true};
    } catch (e) {
        return {minor: false, disability: false};
    }
}

// "Is this person under 18?" is always asked, whichever options are on: a subject type with no date of birth has no
// later check to catch a child. The disability question is only for an adult, with that option on.
export function asksDisability(under18, options) {
    return options.disability === true && under18 === false;
}

// The under-18 answer a consent draft holds, or null when it was never asked. A guardian's consent says it by its signer.
export function under18AnswerOf(consentDraft) {
    const {signer, under18} = consentDraft || {};
    if (signer === SIGNER.parentOrGuardianOfMinor) return true;
    if (signer === SIGNER.guardianOfPersonWithDisability) return false;
    return _.isBoolean(under18) ? under18 : null;
}

// {signer}, {blocked: messageKey}, or {} while an answer is still needed.
export function signerFor(answers, options) {
    const {under18, disabilityGuardian} = answers || {};
    if (_.isNil(under18)) return {};
    if (under18) return options.minor ? {signer: SIGNER.parentOrGuardianOfMinor} : {blocked: PARENT_OPTION_OFF};
    if (!options.disability) return {signer: SIGNER.self};
    if (_.isNil(disabilityGuardian)) return {};
    return {signer: disabilityGuardian ? SIGNER.guardianOfPersonWithDisability : SIGNER.self};
}

export const reviewFlaggedFor = (basis) => basis === GUARDIANSHIP_BASIS.noFormalOrder;

const blank = (value) => _.isNil(value) || (_.isString(value) && _.isEmpty(value.trim()));
const required = (key, value) => blank(value) ? ValidationResult.failure(key, REQUIRED) : ValidationResult.successful(key);
const notNeeded = (key) => ValidationResult.successful(key);

export function validateSigner(consent) {
    const {signer} = consent || {};
    const results = [required(CONSENT_KEYS.signer, signer)];
    const guardian = !_.isNil(signer) && signer !== SIGNER.self;
    results.push(guardian ? required(CONSENT_KEYS.guardianName, consent.guardianName) : notNeeded(CONSENT_KEYS.guardianName));
    results.push(guardian ? required(CONSENT_KEYS.guardianRelationship, consent.guardianRelationship) : notNeeded(CONSENT_KEYS.guardianRelationship));
    results.push(guardian ? required(CONSENT_KEYS.guardianIdentifiedBy, consent.guardianIdentifiedBy) : notNeeded(CONSENT_KEYS.guardianIdentifiedBy));
    results.push(guardian && consent.guardianIdentifiedBy === IDENTIFIED_BY.other
        ? required(CONSENT_KEYS.guardianIdentifiedByNote, consent.guardianIdentifiedByNote) : notNeeded(CONSENT_KEYS.guardianIdentifiedByNote));
    results.push(signer === SIGNER.guardianOfPersonWithDisability
        ? required(CONSENT_KEYS.guardianshipBasis, consent.guardianshipBasis) : notNeeded(CONSENT_KEYS.guardianshipBasis));
    return results;
}

// notBefore (Capture consent, #2286) is the date of the person's latest consent or withdrawal. A consent dated the same
// day is accepted: ConsentStatus breaks a same-day tie by save time, so the new one becomes current. A day before is not.
export function validateConfirmation(consent, {today = new Date(), notBefore = null} = {}) {
    const {fieldWorkerConfirmed, consentDate} = consent || {};
    const tick = fieldWorkerConfirmed === true
        ? ValidationResult.successful(CONSENT_KEYS.fieldWorkerConfirmed)
        : ValidationResult.failure(CONSENT_KEYS.fieldWorkerConfirmed, "consentFieldWorkerConfirmRequired");
    let date;
    if (_.isNil(consentDate)) date = ValidationResult.failure(CONSENT_KEYS.consentDate, "consentDateRequired");
    else if (moment(consentDate).isAfter(moment(today), "day")) date = ValidationResult.failure(CONSENT_KEYS.consentDate, "consentDateInFuture");
    else if (!_.isNil(notBefore) && moment(consentDate).isBefore(moment(notBefore), "day"))
        date = ValidationResult.failure(CONSENT_KEYS.consentDate, "consentDateBeforeLatestRecord", {date: moment(notBefore).format("DD-MM-YYYY")});
    else date = ValidationResult.successful(CONSENT_KEYS.consentDate);
    return [tick, date];
}

// A person who is under 18 on the consent date cannot consent for themselves. False with no date of birth or no consent.
export function isMinorSelfSigner(person, consentDraft) {
    if (_.isNil(person) || _.isNil(consentDraft) || _.isNil(person.dateOfBirth)) return false;
    if (consentDraft.signer !== SIGNER.self) return false;
    const asOn = moment(_.isNil(consentDraft.consentDate) ? new Date() : consentDraft.consentDate);
    return person.getAgeInYears(asOn) < 18;
}

// The age recheck once a date of birth is known: a child cannot consent for themselves. The message names the
// administrator when the parent option is off, because then no one on the phone can fix it.
export function validateSignerAge(person, consentDraft, options) {
    if (!isMinorSelfSigner(person, consentDraft)) return ValidationResult.successful(CONSENT_KEYS.signerAge);
    return ValidationResult.failure(CONSENT_KEYS.signerAge, options && options.minor ? MINOR_NEEDS_GUARDIAN : PARENT_OPTION_OFF);
}

// Change consent helps only when a parent or guardian may consent; with that option off no change of who consents passes.
export function offersChangeConsent(ageResult) {
    return !_.isNil(ageResult) && !ageResult.success && ageResult.messageKey === MINOR_NEEDS_GUARDIAN;
}
