/**
 * avni-client#2278: the consent taken on the registration screen, kept in memory and in a draft, and turned
 * into the record saved with the person.
 *
 * Run: npx jest --selectProjects unit --testPathPattern ConsentDraftTest
 */
import {Concept, Individual, Observation, SingleCodedValue} from "openchs-models";
import ConsentDraft from "../../../src/service/consent/ConsentDraft";
import ConsentService from "../../../src/service/consent/ConsentService";

const concept = (uuid, datatype) => {
    const c = Concept.create(uuid, datatype);
    c.uuid = uuid;
    return c;
};
const document = (uuid, language, versionLabel = uuid) => ({notice: {uuid, versionLabel}, language, sections: [], withdrawalSections: [], completeLanguages: ["en"]});
const service = () => new ConsentService(null, {getService: (k) => (k === "userInfoService" ? {getUserInfo: () => ({userUUID: "u1", name: "worker"})} : undefined)});
const person = () => {
    const p = Individual.createEmptyInstance();
    p.uuid = "p1";
    return p;
};

describe("ConsentDraft", () => {
    it("starts from the notice and the language shown", () => {
        const draft = ConsentDraft.start(document("v1", "hi_IN", "2026.1.0"));
        expect(draft).toMatchObject({publishedNoticeUuid: "v1", noticeLanguage: "hi_IN", versionLabel: "2026.1.0", consentDate: null, signer: null, observations: []});
    });

    it("the consent names the notice shown when the step opened, even after a newer one arrives", () => {
        const draft = ConsentDraft.start(document("v1", "en"));
        // v2 reaches the phone while the step is open; the draft is not re-read from it.
        const consent = service().buildConsent(person(), draft);
        expect(consent.publishedNoticeUuid).toBe("v1");
        expect(consent.noticeLanguage).toBe("en");
    });

    it("survives being stored in a draft and read back, with its answers", () => {
        const coded = concept("c-coded", Concept.dataType.Coded);
        const text = concept("c-text", Concept.dataType.Text);
        const draft = ConsentDraft.start(document("v1", "en"));
        draft.signer = "Guardian";
        draft.guardianName = "Sita";
        draft.reviewFlagged = true;
        draft.consentDate = new Date("2027-06-01T00:00:00.000Z");
        draft.observations = [Observation.create(coded, new SingleCodedValue("a1")), Observation.create(text, text.getValueWrapperFor("said yes"))];

        const stored = JSON.parse(JSON.stringify(ConsentDraft.toStorable(draft)));
        const lookup = (uuid) => ({"c-coded": coded, "c-text": text}[uuid]);
        const back = ConsentDraft.fromStorable(stored, lookup);

        expect(back).toMatchObject({publishedNoticeUuid: "v1", noticeLanguage: "en", signer: "Guardian", guardianName: "Sita", reviewFlagged: true});
        expect(back.consentDate.toISOString()).toBe("2027-06-01T00:00:00.000Z");
        expect(back.observations.map(o => o.concept.uuid)).toEqual(["c-coded", "c-text"]);
        expect(back.observations[0].getValueWrapper().getConceptUUID()).toBe("a1");
        expect(back.observations[1].getValueWrapper().getValue()).toBe("said yes");
    });

    it("drops an answer whose question is no longer on the phone", () => {
        const stored = {...ConsentDraft.toStorable(ConsentDraft.start(document("v1", "en"))), observations: [{conceptUUID: "gone", valueJSON: "{\"value\":\"x\"}"}]};
        expect(ConsentDraft.fromStorable(stored, () => undefined).observations).toEqual([]);
    });

    it("stores nothing for no draft", () => {
        expect(ConsentDraft.toStorable(null)).toBeNull();
        expect(ConsentDraft.fromStorable(null, () => undefined)).toBeNull();
    });
});

describe("ConsentService.buildConsent", () => {
    it("records the save time, the app as source and the person, on a new record", () => {
        const draft = ConsentDraft.start(document("v1", "en"));
        draft.signer = "Self";
        const now = new Date("2027-06-02T10:30:00.000Z");
        const consent = service().buildConsent(person(), draft, now);
        expect(consent.uuid).toEqual(expect.any(String));
        expect(consent.individual.uuid).toBe("p1");
        expect(consent.savedDateTime).toEqual(now);
        expect(consent.consentDate).toEqual(now);
        expect(consent.source).toBe("app");
        expect(consent.signer).toBe("Self");
        expect(consent.voided).toBe(false);
        expect(consent.createdByUUID).toBe("u1");
        expect(consent.lastModifiedBy).toBe("worker");
    });

    it("keeps the consent date the field worker entered", () => {
        const draft = ConsentDraft.start(document("v1", "en"));
        draft.consentDate = new Date("2027-05-30T00:00:00.000Z");
        expect(service().buildConsent(person(), draft, new Date("2027-06-02T10:30:00.000Z")).consentDate).toEqual(new Date("2027-05-30T00:00:00.000Z"));
    });

    it("gives two consents two different uuids", () => {
        const draft = ConsentDraft.start(document("v1", "en"));
        expect(service().buildConsent(person(), draft).uuid).not.toBe(service().buildConsent(person(), draft).uuid);
    });
});
