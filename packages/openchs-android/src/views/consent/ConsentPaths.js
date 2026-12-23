// The consent step's screens by path (#2285). No imports, so a screen's @Path never reads it half-loaded through
// the import cycle between the navigator, the register views and the consent screens.
export const CONSENT_PATHS = Object.freeze({
    notice: "/consentNotice",
    signer: "/consentSigner",
    form: "/consentForm",
    confirm: "/consentConfirm",
});
const screen = (path) => ({path: () => path});
export const CONSENT_SCREENS = Object.values(CONSENT_PATHS).map(screen);
export const consentScreen = (page) => screen(CONSENT_PATHS[page]);

// The withdrawal screen (#2287), opened from the profile's Consent section.
export const WITHDRAWAL_PATH = "/consentWithdrawal";
export const WITHDRAWAL_SCREEN = screen(WITHDRAWAL_PATH);

// The subject dashboard, by path for the same reason: the dashboard's header imports the consent navigation (#2286).
export const SUBJECT_DASHBOARD = screen("/GenericDashboardView");

// The registration's action that takes a changed consent (Change consent, #2285).
export const SET_REGISTRATION_CONSENT_DRAFT = "REGISTRATION_SET_CONSENT_DRAFT";
