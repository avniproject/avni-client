/**
 * avni-client#2285: who consents, which guardian details are required, and when the consent date and tick are done.
 * Pure rules, tested without any screen.
 *
 * Run: npx jest --selectProjects unit --testPathPattern ConsentRulesTest
 */
import {SIGNER, IDENTIFIED_BY, GUARDIANSHIP_BASIS, guardianOptions, signerFor, validateSigner,
    validateConfirmation, isMinorSelfSigner, reviewFlaggedFor, CONSENT_KEYS} from "../../../src/service/consent/ConsentRules";

const stWith = (settings) => ({getSettings: () => settings});

describe("ConsentRules", () => {
    it("names the signer, identified-by and basis values the server stores", () => {
        expect(Object.values(SIGNER)).toEqual(["SELF", "PARENT_OR_GUARDIAN_OF_MINOR", "GUARDIAN_OF_PERSON_WITH_DISABILITY"]);
        expect(Object.values(IDENTIFIED_BY)).toEqual(["ID_SEEN", "KNOWN_TO_FIELD_WORKER", "COURT_OR_AUTHORITY_ORDER", "OTHER"]);
        expect(Object.values(GUARDIANSHIP_BASIS)).toEqual(["COURT_ORDER", "AUTHORITY_ORDER", "NO_FORMAL_ORDER"]);
    });

    it("reads both guardian options, off when absent or unreadable", () => {
        expect(guardianOptions(stWith({minorGuardianAllowed: true}))).toEqual({minor: true, disability: false});
        expect(guardianOptions(stWith({minorGuardianAllowed: true, disabilityGuardianAllowed: true}))).toEqual({minor: true, disability: true});
        expect(guardianOptions({getSettings: () => { throw new Error("bad json"); }})).toEqual({minor: false, disability: false});
        expect(guardianOptions(null)).toEqual({minor: false, disability: false});
    });

    it("under 18 with the parent option on gives a parent or guardian of a minor", () => {
        expect(signerFor({under18: true}, {minor: true, disability: false})).toEqual({signer: SIGNER.parentOrGuardianOfMinor});
    });

    it("under 18 with the parent option off blocks with the administrator message", () => {
        expect(signerFor({under18: true}, {minor: false, disability: true})).toEqual({blocked: "consentParentOptionOff"});
    });

    it("adult with the disability option on and a guardian gives that guardian", () => {
        expect(signerFor({under18: false, disabilityGuardian: true}, {minor: false, disability: true})).toEqual({signer: SIGNER.guardianOfPersonWithDisability});
    });

    it("adult with the disability option on waits for the disability answer", () => {
        expect(signerFor({under18: false}, {minor: false, disability: true})).toEqual({});
    });

    it("adult with the disability option off, or answered no, consents for themselves", () => {
        expect(signerFor({under18: false}, {minor: true, disability: false})).toEqual({signer: SIGNER.self});
        expect(signerFor({under18: false, disabilityGuardian: false}, {minor: false, disability: true})).toEqual({signer: SIGNER.self});
    });

    it("with both options off, under 18 still blocks and only an adult consents for themselves", () => {
        const bothOff = {minor: false, disability: false};
        expect(signerFor({under18: true}, bothOff)).toEqual({blocked: "consentParentOptionOff"});
        expect(signerFor({under18: false}, bothOff)).toEqual({signer: SIGNER.self});
    });

    it("waits for the under-18 answer whichever options are on", () => {
        expect(signerFor({}, {minor: false, disability: false})).toEqual({});
        expect(signerFor({}, {minor: true, disability: false})).toEqual({});
        expect(signerFor({}, {minor: false, disability: true})).toEqual({});
    });

    it("requires guardian name, relationship and how identified when someone else consents; phone is optional", () => {
        const failed = validateSigner({signer: SIGNER.parentOrGuardianOfMinor}).filter((r) => !r.success).map((r) => r.formIdentifier);
        expect(failed).toEqual([CONSENT_KEYS.guardianName, CONSENT_KEYS.guardianRelationship, CONSENT_KEYS.guardianIdentifiedBy]);
    });

    it("asks for a note when identified by Other", () => {
        const r = validateSigner({signer: SIGNER.parentOrGuardianOfMinor, guardianName: "A", guardianRelationship: "Mother", guardianIdentifiedBy: IDENTIFIED_BY.other});
        expect(r.filter((x) => !x.success).map((x) => x.formIdentifier)).toEqual([CONSENT_KEYS.guardianIdentifiedByNote]);
    });

    it("treats a blank name as missing", () => {
        const r = validateSigner({signer: SIGNER.parentOrGuardianOfMinor, guardianName: "  ", guardianRelationship: "Mother", guardianIdentifiedBy: IDENTIFIED_BY.idSeen});
        expect(r.filter((x) => !x.success).map((x) => x.formIdentifier)).toEqual([CONSENT_KEYS.guardianName]);
    });

    it("requires the basis for a disability guardian only", () => {
        const base = {guardianName: "A", guardianRelationship: "Brother", guardianIdentifiedBy: IDENTIFIED_BY.idSeen};
        expect(validateSigner({...base, signer: SIGNER.guardianOfPersonWithDisability}).some((x) => x.formIdentifier === CONSENT_KEYS.guardianshipBasis && !x.success)).toBe(true);
        expect(validateSigner({...base, signer: SIGNER.parentOrGuardianOfMinor}).every((x) => x.success)).toBe(true);
    });

    it("no guardian field is required for a self signer, and a missing signer is refused", () => {
        expect(validateSigner({signer: SIGNER.self}).every((x) => x.success)).toBe(true);
        expect(validateSigner({signer: null}).filter((x) => !x.success).map((x) => x.formIdentifier)).toEqual([CONSENT_KEYS.signer]);
    });

    it("flags a consent for review only on no formal order", () => {
        expect(reviewFlaggedFor(GUARDIANSHIP_BASIS.noFormalOrder)).toBe(true);
        expect(reviewFlaggedFor(GUARDIANSHIP_BASIS.courtOrder)).toBe(false);
        expect(reviewFlaggedFor(null)).toBe(false);
    });

    it("refuses a missing tick, a missing date and a future date", () => {
        const today = new Date("2026-12-23T10:00:00");
        const keys = (c) => validateConfirmation(c, {today}).filter((x) => !x.success).map((x) => x.messageKey);
        expect(keys({fieldWorkerConfirmed: false, consentDate: today})).toEqual(["consentFieldWorkerConfirmRequired"]);
        expect(keys({fieldWorkerConfirmed: true, consentDate: null})).toEqual(["consentDateRequired"]);
        expect(keys({fieldWorkerConfirmed: true, consentDate: new Date("2026-12-24T10:00:00")})).toEqual(["consentDateInFuture"]);
        expect(keys({fieldWorkerConfirmed: true, consentDate: new Date("2026-12-23T23:00:00")})).toEqual([]);
    });

    it("flags a self signer under 18 at the consent date", () => {
        const person = {dateOfBirth: new Date("2010-01-01"), getAgeInYears: (asOn) => (asOn.isBefore("2027-01-01") ? 17 : 18)};
        expect(isMinorSelfSigner(person, {signer: SIGNER.self, consentDate: new Date("2026-12-23")})).toBe(true);
        expect(isMinorSelfSigner(person, {signer: SIGNER.self, consentDate: new Date("2027-02-01")})).toBe(false);
        expect(isMinorSelfSigner(person, {signer: SIGNER.parentOrGuardianOfMinor, consentDate: new Date("2026-12-23")})).toBe(false);
        expect(isMinorSelfSigner(person, null)).toBe(false);
        expect(isMinorSelfSigner({dateOfBirth: null, getAgeInYears: () => 0}, {signer: SIGNER.self, consentDate: new Date()})).toBe(false);
    });
});

describe("Change consent after the age recheck", () => {
    const {offersChangeConsent, validateSignerAge} = require("../../../src/service/consent/ConsentRules");
    const child = {dateOfBirth: new Date("2015-01-01"), getAgeInYears: () => 11};
    const selfSigned = {signer: SIGNER.self, consentDate: new Date("2026-12-23")};

    it("is offered when a parent or guardian may consent", () => {
        expect(offersChangeConsent(validateSignerAge(child, selfSigned, {minor: true}))).toBe(true);
    });

    it("is hidden when the parent option is off, since no change of who consents can pass", () => {
        expect(offersChangeConsent(validateSignerAge(child, selfSigned, {minor: false}))).toBe(false);
    });

    it("the registration page shows the button only when it is offered", () => {
        const source = require("fs").readFileSync(require("path").join(__dirname, "../../../src/views/individual/PersonRegisterView.js"), "utf8");
        expect(source).toMatch(/\{offersChangeConsent\(result\) &&\s*<Button[\s\S]*?onPress=\{\(\) => this\.onChangeConsent\(\)\}/);
    });
});
