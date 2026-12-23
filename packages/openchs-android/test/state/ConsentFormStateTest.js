/**
 * avni-client#2285: the consent being taken lives in its own state, apart from the registration. Clones are
 * whitelists here, so every field is checked through clone().
 *
 * Run: npx jest --selectProjects unit --testPathPattern ConsentFormStateTest
 */
import {Consent, Individual, SubjectType, Concept, Observation, PrimitiveValue} from "openchs-models";
import ConsentFormState from "../../src/state/ConsentFormState";
import ConsentDraft, {CONSENT_DRAFT_FIELDS} from "../../src/service/consent/ConsentDraft";
import {CONSENT_KEYS, SIGNER} from "../../src/service/consent/ConsentRules";

const subjectType = () => {
    const st = SubjectType.create("Person", false, false, SubjectType.types.Person);
    st.uuid = "st-1";
    return st;
};
const document = {notice: {uuid: "n-1", versionLabel: "2026.1"}, language: "hi_IN", completeLanguages: ["en", "hi_IN"], sections: [], withdrawalSections: []};
const textConcept = () => {
    const c = new Concept();
    c.uuid = "c-1";
    c.name = "Witness";
    c.datatype = Concept.dataType.Text;
    return c;
};
const workingConsent = () => {
    const consent = new Consent();
    consent.uuid = "w-1";
    consent.signer = SIGNER.parentOrGuardianOfMinor;
    consent.guardianName = "Asha";
    consent.guardianRelationship = "Mother";
    consent.guardianPhone = null;
    consent.guardianIdentifiedBy = "ID_SEEN";
    consent.guardianIdentifiedByNote = null;
    consent.guardianshipBasis = null;
    consent.reviewFlagged = false;
    consent.fieldWorkerConfirmed = true;
    consent.consentDate = new Date("2026-12-23T00:00:00");
    consent.observations = [Observation.create(textConcept(), new PrimitiveValue("Ravi", Concept.dataType.Text))];
    return consent;
};

const everyField = () => ({
    mode: "registration",
    subjectType: subjectType(),
    individual: {uuid: "p-1"},
    contextIndividual: {uuid: "ctx"},
    document,
    notice: document.notice,
    appLocale: "hi_IN",
    decision: "agree",
    under18: true,
    disabilityGuardian: false,
    options: {minor: true, disability: false},
    askUnder18: true,
    askDisability: false,
    blockedMessageKey: "consentParentOptionOff",
    consent: workingConsent(),
    form: {uuid: "f-1"},
    hasFormPages: true,
    formComplete: true,
    page: "confirm",
    signerComplete: true,
    canContinue: true,
    registerParams: {workLists: {}, message: "m"},
    originalDraft: {publishedNoticeUuid: "n-0"},
    notBefore: new Date("2026-01-01"),
});

describe("ConsentFormState", () => {
    it("keeps every field through clone", () => {
        const state = new ConsentFormState();
        const fields = everyField();
        Object.assign(state, fields);
        const clone = state.clone();
        Object.keys(fields).forEach((key) => expect([key, clone[key]]).toEqual([key, fields[key]]));
        ["subjectType", "individual", "document", "consent", "form", "registerParams", "originalDraft", "contextIndividual", "options"]
            .forEach((key) => expect(clone[key]).toBe(fields[key]));
        expect(clone).toBeInstanceOf(ConsentFormState);
    });

    it("is a Consent entity", () => {
        const state = new ConsentFormState();
        state.consent = workingConsent();
        expect(state.getEntityType()).toBe(Consent.schema.name);
        expect(state.getEntity()).toBe(state.consent);
        // The models hand out a fresh wrapper on each read, so the answers are compared by value.
        expect(state.observationsHolder.observations).toEqual(state.consent.observations);
        expect(state.observationsHolder.observations).toHaveLength(1);
    });

    it("gives rules a person of the subject type in registration mode, and the person itself otherwise", () => {
        const st = subjectType();
        const registration = ConsentFormState.contextIndividualFor("registration", st, null);
        expect(registration.subjectType.uuid).toBe(st.uuid);
        expect(typeof registration.uuid).toBe("string");
        const state = new ConsentFormState();
        state.contextIndividual = registration;
        expect(state.getEntityContext().individual).toBe(registration);

        const person = Individual.createEmptySubjectInstance();
        expect(ConsentFormState.contextIndividualFor("profile", st, person)).toBe(person);
        expect(ConsentFormState.contextIndividualFor("change", st, person)).toBe(person);
    });

    it("turns the working consent into a draft that carries the notice shown, every fixed field and the answers", () => {
        const state = new ConsentFormState();
        state.document = document;
        state.consent = workingConsent();
        const draft = state.toDraft();
        expect(draft.publishedNoticeUuid).toBe("n-1");
        expect(draft.noticeLanguage).toBe("hi_IN");
        expect(draft.versionLabel).toBe("2026.1");
        CONSENT_DRAFT_FIELDS.forEach((field) => expect([field, draft[field]]).toEqual([field, state.consent[field]]));
        expect(draft.consentDate).toEqual(state.consent.consentDate);
        expect(draft.observations).toEqual(state.consent.observations);
        expect(draft.observations).toHaveLength(1);

        const back = ConsentDraft.fromStorable(ConsentDraft.toStorable(draft), () => textConcept());
        ["publishedNoticeUuid", "noticeLanguage", "versionLabel", ...CONSENT_DRAFT_FIELDS].forEach((field) => expect([field, back[field]]).toEqual([field, draft[field]]));
        expect(back.consentDate).toEqual(draft.consentDate);
    });

    it("in change mode, with no notice shown, the draft keeps the notice it was first given on", () => {
        const state = new ConsentFormState();
        state.document = null;
        state.originalDraft = {publishedNoticeUuid: "n-0", noticeLanguage: "en", versionLabel: "2025.2"};
        state.consent = workingConsent();
        expect(state.toDraft()).toMatchObject({publishedNoticeUuid: "n-0", noticeLanguage: "en", versionLabel: "2025.2"});
    });

    it("refills a working consent from a draft, with copies of the answers", () => {
        const draft = {...ConsentDraft.start(document), signer: SIGNER.self, fieldWorkerConfirmed: true, consentDate: new Date("2026-12-20"),
            observations: [Observation.create(textConcept(), new PrimitiveValue("Ravi", Concept.dataType.Text))]};
        const consent = ConsentFormState.consentFromDraft(draft);
        expect(consent).toBeInstanceOf(Consent);
        expect(consent.publishedNoticeUuid).toBe("n-1");
        expect(consent.signer).toBe(SIGNER.self);
        expect(consent.fieldWorkerConfirmed).toBe(true);
        expect(consent.consentDate).toEqual(new Date("2026-12-20"));
        expect(consent.observations).toHaveLength(1);
        expect(consent.observations[0]).not.toBe(draft.observations[0]);
    });

    it("a new working consent starts with no answers", () => {
        expect(ConsentFormState.newConsent().observations).toHaveLength(0);
    });

    it("checks the signer always, and the tick and date only on the last page", () => {
        const state = new ConsentFormState();
        state.consent = new Consent();
        state.consent.observations = [];
        state.consent.signer = SIGNER.self;
        state.page = "signer";
        const keys = () => state.validateEntity().map((r) => r.formIdentifier);
        expect(keys()).toContain(CONSENT_KEYS.guardianName);
        expect(keys()).not.toContain(CONSENT_KEYS.consentDate);
        state.page = "confirm";
        expect(keys()).toEqual(expect.arrayContaining([CONSENT_KEYS.consentDate, CONSENT_KEYS.fieldWorkerConfirmed]));
    });

    it("on the last page, a self signer whose date of birth makes them a child is refused", () => {
        const state = new ConsentFormState();
        state.consent = new Consent();
        state.consent.observations = [];
        state.consent.signer = SIGNER.self;
        state.consent.fieldWorkerConfirmed = true;
        state.consent.consentDate = new Date("2026-12-23");
        state.page = "confirm";
        state.options = {minor: true, disability: false};
        state.individual = {dateOfBirth: new Date("2010-06-01"), getAgeInYears: () => 16};
        const age = state.validateEntity().find((r) => r.formIdentifier === CONSENT_KEYS.signerAge);
        expect(age.success).toBe(false);
        expect(age.messageKey).toBe("consentMinorNeedsGuardian");
    });
});
