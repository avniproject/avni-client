// The one check every way into a new registration makes (#2278): on a subject type with consent on, a registration
// waits until the live notice is on the phone, and the user is asked to sync. Edits never come here.
export const CONSENT_NOTICE_NOT_SYNCED = "consentNoticeNotSynced";

// A save refused because a new person has no consent (#2285) names this sentence; any other failed registration save
// names the generic one. The developer's text stays in the log only.
export const CONSENT_NOT_TAKEN_ON_SAVE = "consentNotTakenOnSave";
export const REGISTRATION_NOT_SAVED = "registrationNotSaved";

export function consentNotTakenError() {
    const error = new Error("A new person on a subject type that needs consent cannot be saved without a consent draft");
    error.messageKey = CONSENT_NOT_TAKEN_ON_SAVE;
    return error;
}

export function saveFailureMessageKey(error) {
    return (error && error.messageKey) || REGISTRATION_NOT_SAVED;
}

export function allowsNewRegistration(subjectType, context, view) {
    const {allowed} = context.getService("consentService").canRegister(subjectType);
    if (allowed) return true;
    view.handleError({syncRequiredError: CONSENT_NOTICE_NOT_SYNCED});
    return false;
}
