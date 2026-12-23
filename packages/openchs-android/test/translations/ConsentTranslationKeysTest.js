/**
 * avni-client#2285, #2286, #2287: every word the consent step and the profile's consent show is in English, Hindi, Kannada,
 * Gujarati, Marathi and Tamil.
 *
 * Run: npx jest --selectProjects unit --testPathPattern ConsentTranslationKeysTest
 */
import fs from "fs";
import path from "path";
import {GUARDIANSHIP_BASIS, IDENTIFIED_BY, SIGNER} from "../../src/service/consent/ConsentRules";

const LANGUAGES = ["en", "hi_IN", "ka_IN", "gu_IN", "mr_IN", "ta_IN"];
const read = (language) => JSON.parse(fs.readFileSync(path.join(__dirname, `../../translations/${language}.json`), "utf8")).translations;

export const CONSENT_STEP_KEYS = [
    "consentNoticeTitle", "consentAgrees", "consentDoesNotAgree", "consentExitTitle", "consentExitMessage",
    "consentUnder18Question", "consentDisabilityQuestion", "consentParentOptionOff",
    "consentGuardianSection", "consentGuardianName", "consentGuardianRelationship", "consentGuardianPhone",
    "consentGuardianIdentifiedBy", "consentGuardianIdentifiedByNote", "consentGuardianshipBasis",
    ...Object.values(IDENTIFIED_BY).map((v) => `consentIdentifiedBy_${v}`),
    ...Object.values(GUARDIANSHIP_BASIS).map((v) => `consentBasis_${v}`),
    ...Object.values(SIGNER).map((v) => `consentSigner_${v}`),
    "consentSigner", "consentNeedsReview", "consentFieldWorkerConfirm", "consentDate", "consentContinueToRegister",
    "consentFieldWorkerConfirmRequired", "consentDateRequired", "consentDateInFuture", "consentMinorNeedsGuardian",
    "consentChange", "consentGivenSummary", "consentSaveTitle", "consentSaveMessage",
    // The profile (#2286).
    "consentGiven", "consentPending", "consentWithdrawn", "consentSectionTitle", "consentCapture", "consentSaveConsent",
    "consentSaveConsentTitle", "consentSaveConsentMessage", "consentSavedMsg", "consentVersion", "consentUnknownVersion",
    "consentGivenBy", "consentNoticeLanguage", "consentRecordedBy", "consentEvidence", "consentSyncState", "consentSynced",
    "consentNotSyncedYet", "consentWithdrawalDate", "consentWithdrawalRequestedBy", "consentWithdrawalMethod",
    "consentRequestedBy_PERSON", "consentRequestedBy_PARENT_OR_GUARDIAN", "consentMethod_FIELD_WORKER",
    "consentHistory", "consentHistoryEntry", "consentBannerOutdated", "consentBannerRegisteredBefore", "consentBannerMissing",
    "consentBannerWithdrawn", "consentDateBeforeLatestRecord",
    // A save refused for want of a consent.
    "consentNotTakenOnSave",
    // Capture consent ending unsaved.
    "consentSaveFailed", "consentChangedDuringCapture",
    // Leaving a change of consent, and the blocked page's way out.
    "consentChangeExitTitle", "consentChangeExitMessage", "consentExitButton",
    // The sync message before a registration on a subject type whose notice is not on the phone (#2278).
    "consentNoticeNotSynced",
    // Withdraw consent (#2287).
    "consentWithdraw", "consentWithdrawalWillBeRecorded", "consentWithdrawConfirmTitle", "consentWithdrawConfirmMessage",
    "consentWithdrawButton", "consentWithdrawnSavedMsg", "consentWithdrawSaveFailed", "consentChangedDuringWithdrawal",
];

// The values each filled-in message needs, in every language.
const PLACEHOLDERS = {
    consentHistoryEntry: ["kind", "date", "by"],
    consentBannerOutdated: ["name", "date", "version"],
    consentBannerRegisteredBefore: ["name"],
    consentBannerMissing: ["name"],
    consentBannerWithdrawn: ["date", "name"],
    consentDateBeforeLatestRecord: ["date"],
    consentWithdrawConfirmMessage: ["name"],
};

const sourceFiles = () => {
    const root = path.join(__dirname, "../../src");
    const files = [...fs.readdirSync(path.join(root, "views/consent")).map((f) => `views/consent/${f}`),
        "service/consent/ConsentRules.js", "views/individual/PersonRegisterView.js", "views/individual/SubjectDashboardProfileTab.js", "views/conclusion/SystemRecommendationView.js"];
    return files.map((f) => fs.readFileSync(path.join(root, f), "utf8"));
};

describe("the consent step's words", () => {
    LANGUAGES.forEach((language) => {
        it(`are all in ${language}`, () => {
            const translations = read(language);
            const missing = CONSENT_STEP_KEYS.filter((key) => !(typeof translations[key] === "string" && translations[key].trim().length > 0));
            expect(missing).toEqual([]);
        });
    });

    it("include the sentence for a registration that could not be saved, in every language", () => {
        LANGUAGES.forEach((language) => expect([language, typeof read(language).registrationNotSaved]).toEqual([language, "string"]));
    });

    it("keep the version label in the folded summary in every language", () => {
        LANGUAGES.forEach((language) => expect([language, read(language).consentGivenSummary]).toEqual([language, expect.stringContaining("{{versionLabel}}")]));
    });

    it("keep every value a filled-in message needs, in every language", () => {
        LANGUAGES.forEach((language) => Object.entries(PLACEHOLDERS).forEach(([key, names]) =>
            names.forEach((name) => expect([language, key, read(language)[key]]).toEqual([language, key, expect.stringContaining(`{{${name}}}`)]))));
    });

    it("cover every consent key the screens and rules name", () => {
        const named = new Set();
        sourceFiles().forEach((source) => (source.match(/["'`](consent[A-Z][A-Za-z0-9]*)["'`]/g) || []).forEach((m) => named.add(m.slice(1, -1))));
        const notListed = [...named].filter((key) => !CONSENT_STEP_KEYS.includes(key) && key !== "consentService" && key !== "consentDraft");
        expect(notListed).toEqual([]);
    });

    it("are in English before the first sync, as the English file has them, so a phone never shows a key", () => {
        const beforeSync = JSON.parse(fs.readFileSync(path.join(__dirname, "../../config/beforeSyncMessages.en.json"), "utf8"));
        const english = read("en");
        const keys = [...CONSENT_STEP_KEYS, "registrationNotSaved"];
        expect(keys.filter((key) => beforeSync[key] !== english[key])).toEqual([]);
    });

    it("the withdrawal-changed message does not name a sync as the cause, in any language", () => {
        const syncWords = /sync|सिंक|ಸಿಂಕ್|ஒத்திசைவு|સમન્વય|समक्रमण/i;
        LANGUAGES.forEach((language) => expect([language, syncWords.test(read(language).consentChangedDuringWithdrawal)]).toEqual([language, false]));
        const beforeSync = JSON.parse(fs.readFileSync(path.join(__dirname, "../../config/beforeSyncMessages.en.json"), "utf8"));
        expect(syncWords.test(beforeSync.consentChangedDuringWithdrawal)).toBe(false);
    });
});
