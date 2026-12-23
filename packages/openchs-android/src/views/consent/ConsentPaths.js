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
