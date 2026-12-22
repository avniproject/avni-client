// The one check every way into a new registration makes (#2278): on a subject type with consent on, a registration
// waits until the live notice is on the phone, and the user is asked to sync. Edits never come here.
export const CONSENT_NOTICE_NOT_SYNCED = "consentNoticeNotSynced";

export function allowsNewRegistration(subjectType, context, view) {
    const {allowed} = context.getService("consentService").canRegister(subjectType);
    if (allowed) return true;
    view.handleError({syncRequiredError: CONSENT_NOTICE_NOT_SYNCED});
    return false;
}
