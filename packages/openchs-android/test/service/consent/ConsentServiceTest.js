/**
 * avni-client#2278: whether a new registration may start, and what a person's profile may offer.
 * The status rule itself is avni-models ConsentStatus; this pins how the phone feeds it and adds the privilege.
 *
 * Run: npx jest --selectProjects unit --testPathPattern ConsentServiceTest
 */
import {Consent, ConsentStatus, ConsentWithdrawal, Individual, SubjectType} from "openchs-models";
import ConsentService from "../../../src/service/consent/ConsentService";
import PublishedConsentNoticeService from "../../../src/service/consent/PublishedConsentNoticeService";
import PrivilegeService from "../../../src/service/PrivilegeService";

const subjectType = (settings) => {
    const st = SubjectType.create("Person", false, false, SubjectType.types.Person);
    st.uuid = "st";
    st.settings = JSON.stringify(settings);
    return st;
};
const CONSENT_ON = {consentRequired: true, consentSwitchedOnDateTime: "2027-01-01T00:00:00.000Z"};
const notice = (uuid, fields = {}) => ({uuid, subjectTypeUuid: "st", reconsentRequired: false, voided: false, ...fields});
const consent = (uuid, noticeUuid, date) => {
    const c = new Consent();
    c.uuid = uuid;
    c.publishedNoticeUuid = noticeUuid;
    c.consentDate = new Date(date);
    c.savedDateTime = new Date(date);
    c.voided = false;
    return c;
};
const withdrawal = (uuid, consentUuid, date) => {
    const w = new ConsentWithdrawal();
    w.uuid = uuid;
    w.consentUuid = consentUuid;
    w.withdrawalDate = new Date(date);
    w.savedDateTime = new Date(date);
    w.voided = false;
    return w;
};
const person = (st, registrationDate, consents = [], withdrawals = []) => {
    const p = Individual.createEmptyInstance();
    p.uuid = "p";
    p.subjectType = st;
    p.registrationDate = new Date(registrationDate);
    consents.forEach((c) => p.consents.push(c));
    withdrawals.forEach((w) => p.consentWithdrawals.push(w));
    return p;
};

const build = ({live = null, notices = [live].filter(Boolean), document = {language: "en"}, allPrivileges = false, allowedSubjectTypes = ["st"]} = {}) => {
    const criteriaSeen = [];
    const noticeService = {getLive: jest.fn(() => live), allFor: jest.fn(() => notices), documentFor: jest.fn((n) => (n ? document : null))};
    const privilegeService = {
        hasAllPrivileges: () => allPrivileges,
        allowedEntityTypeUUIDListForCriteria: (criteria, param) => { criteriaSeen.push([criteria, param]); return allowedSubjectTypes; },
    };
    const services = new Map([[PublishedConsentNoticeService, noticeService], [PrivilegeService, privilegeService], ["userInfoService", {getUserInfo: () => ({})}]]);
    const service = new ConsentService(null, {getService: (k) => services.get(k)});
    return {service, noticeService, criteriaSeen};
};

describe("ConsentService.canRegister", () => {
    it("blocks registration until the live notice has synced", () => {
        expect(build({live: null}).service.canRegister(subjectType(CONSENT_ON))).toEqual({allowed: false, reason: "needsSync"});
        expect(build({live: notice("v1")}).service.canRegister(subjectType(CONSENT_ON))).toEqual({allowed: true});
    });

    it("opens registration as today when consent is off, with or without a notice", () => {
        expect(build({live: null}).service.canRegister(subjectType({consentRequired: false}))).toEqual({allowed: true});
        expect(build({live: null}).service.canRegister(subjectType({}))).toEqual({allowed: true});
    });

    it("blocks registration when the live notice has no text to show", () => {
        const {service, noticeService} = build({live: notice("v1"), document: null});
        expect(service.canRegister(subjectType(CONSENT_ON))).toEqual({allowed: false, reason: "needsSync"});
        expect(noticeService.documentFor).toHaveBeenCalledWith(notice("v1"), "en");
    });

    it("asks for a sync first when the subject type's settings cannot be read, even with a notice on the phone", () => {
        const st = subjectType({});
        st.settings = "{broken";
        expect(build().service.canRegister(st)).toEqual({allowed: false, reason: "needsSync"});
        expect(build({live: notice("v1")}).service.canRegister(st)).toEqual({allowed: false, reason: "needsSync"});
    });
});

describe("ConsentService profile offers", () => {
    const st = subjectType(CONSENT_ON);
    const offers = (service, p) => ({capture: service.canCaptureConsent(p), withdraw: service.canWithdraw(p)});

    it("a person who has given consent on the live notice is offered withdrawal only", () => {
        const {service} = build({live: notice("v1")});
        const p = person(st, "2027-06-01", [consent("c1", "v1", "2027-06-01")]);
        expect(service.statusFor(p).status).toBe("Given");
        expect(offers(service, p)).toEqual({capture: false, withdraw: true});
    });

    it("a person who has withdrawn is offered capture only", () => {
        const {service} = build({live: notice("v1")});
        const p = person(st, "2027-06-01", [consent("c1", "v1", "2027-06-01")], [withdrawal("w1", "c1", "2027-06-02")]);
        expect(service.statusFor(p).status).toBe("Withdrawn");
        expect(offers(service, p)).toEqual({capture: true, withdraw: false});
    });

    it("a person whose consent is on a notice that needs it again is offered both", () => {
        const {service} = build({live: notice("v2", {reconsentRequired: true})});
        const p = person(st, "2027-06-01", [consent("c1", "v1", "2027-06-01")]);
        expect(service.statusFor(p).status).toBe("Outdated");
        expect(offers(service, p)).toEqual({capture: true, withdraw: true});
    });

    it("hides withdrawal from a person registered on or after the start date with nothing recorded", () => {
        const {service} = build({live: notice("v1")});
        const p = person(st, "2027-05-13");
        expect(offers(service, p)).toEqual({capture: true, withdraw: false});
    });

    it("offers a direct withdrawal once to a person registered before the start date", () => {
        const {service} = build({live: notice("v1")});
        const p = person(st, "2027-05-12");
        expect(offers(service, p)).toEqual({capture: true, withdraw: true});
    });

    it("after the one direct withdrawal only capture is offered", () => {
        const {service} = build({live: notice("v1")});
        const p = person(st, "2027-05-12", [], [withdrawal("w1", null, "2027-06-01")]);
        expect(offers(service, p)).toEqual({capture: true, withdraw: false});
    });

    it("offers neither without Register subject or Edit subject on the subject type", () => {
        const {service, criteriaSeen} = build({live: notice("v1"), allowedSubjectTypes: ["other"]});
        const withdrawn = person(st, "2027-06-01", [consent("c1", "v1", "2027-06-01")], [withdrawal("w1", "c1", "2027-06-02")]);
        const given = person(st, "2027-06-01", [consent("c1", "v1", "2027-06-01")]);
        expect(offers(service, withdrawn)).toEqual({capture: false, withdraw: false});
        expect(offers(service, given)).toEqual({capture: false, withdraw: false});
        expect(criteriaSeen[0]).toEqual(["(privilege.name = 'Register subject' OR privilege.name = 'Edit subject') AND privilege.entityType = 'Subject'", "subjectTypeUuid"]);
    });

    it("a user with every privilege gets the rule's answers", () => {
        const {service} = build({live: notice("v1"), allPrivileges: true, allowedSubjectTypes: []});
        const given = person(st, "2027-06-01", [consent("c1", "v1", "2027-06-01")]);
        expect(offers(service, given)).toEqual({capture: false, withdraw: true});
    });

    it("with consent off, the status is not applicable and capture is not offered", () => {
        const {service} = build({live: notice("v1")});
        const p = person(subjectType({consentRequired: false}), "2027-06-01");
        expect(service.statusFor(p).status).toBe("NotApplicable");
        expect(service.canCaptureConsent(p)).toBe(false);
    });

    it("ignores voided records", () => {
        const {service} = build({live: notice("v1")});
        const voided = withdrawal("w1", "c1", "2027-06-02");
        voided.voided = true;
        const p = person(st, "2027-06-01", [consent("c1", "v1", "2027-06-01")], [voided]);
        expect(service.statusFor(p).status).toBe("Given");
    });
});

// openchs-models decides from these which notices came after the consent, so one that asked for a fresh consent is not
// forgotten once a later notice replaces it.
describe("ConsentService.statusFor", () => {
    it("gives the status rule every notice of the subject type, superseded ones included, not only the live one", () => {
        const st = subjectType(CONSENT_ON);
        const notices = [notice("v1", {versionOrder: 1}), notice("v2", {versionOrder: 2, reconsentRequired: true}), notice("v3", {versionOrder: 3})];
        const {service, noticeService} = build({live: notices[2], notices});
        const of = jest.spyOn(ConsentStatus, "of");
        service.statusFor(person(st, "2027-06-01", [consent("c1", "v1", "2027-06-01")]));
        expect(noticeService.allFor).toHaveBeenCalledWith(st);
        expect(of).toHaveBeenCalledWith(expect.objectContaining({liveNotice: notices[2], notices}));
        of.mockRestore();
    });
});

describe("ConsentService.buildWithdrawal", () => {
    const st = subjectType(CONSENT_ON);
    const shown = {notice: {uuid: "v2"}, language: "en", withdrawalSections: [], completeLanguages: ["en"]};

    it("a direct withdrawal sends a null consent, never an empty one", () => {
        const w = build().service.buildWithdrawal(person(st, "2027-05-01"), {requestedBy: "Self"}, shown);
        expect(w.consentUuid).toBeNull();
        expect(w.toResource.consentUuid).toBeNull();
        expect(w.toResource.individualUUID).toBe("p");
    });

    it("names the notice and language shown", () => {
        const w = build().service.buildWithdrawal(person(st, "2027-05-01"), {consentUuid: "c1"}, shown);
        expect(w.publishedNoticeUuid).toBe("v2");
        expect(w.noticeLanguage).toBe("en");
        expect(w.consentUuid).toBe("c1");
    });

    it("names no notice or language when the phone had none to show", () => {
        const w = build().service.buildWithdrawal(person(st, "2027-05-01"), {}, null);
        expect(w.publishedNoticeUuid).toBeNull();
        expect(w.noticeLanguage).toBeNull();
        expect(w.toResource.publishedNoticeUuid).toBeNull();
    });

    it("records the save time, today's date unless one was entered, and the app as source", () => {
        const now = new Date("2027-06-02T10:30:00.000Z");
        const w = build().service.buildWithdrawal(person(st, "2027-05-01"), {method: "Verbal", reason: "Moved"}, shown, now);
        expect(w.savedDateTime).toEqual(now);
        expect(w.withdrawalDate).toEqual(require("moment")(now).startOf("day").toDate());
        expect(w.source).toBe("app");
        expect(w.voided).toBe(false);
        expect(w.method).toBe("Verbal");
        expect(w.reason).toBe("Moved");
        const entered = build().service.buildWithdrawal(person(st, "2027-05-01"), {withdrawalDate: new Date(2027, 4, 30)}, shown, now);
        expect(entered.withdrawalDate).toEqual(new Date(2027, 4, 30));
    });
});

describe("ConsentService.withdrawalFieldsFor (#2287)", () => {
    const st = subjectType(CONSENT_ON);
    const signed = (uuid, date, signer) => {
        const c = consent(uuid, "v1", date);
        c.signer = signer;
        return c;
    };
    const fieldsFor = (p, now) => build().service.withdrawalFieldsFor(p, now);

    it("a consent the person gave themself is withdrawn at the person's request", () => {
        const fields = fieldsFor(person(st, "2027-01-10", [signed("c1", "2027-02-01", "SELF")]));
        expect(fields.requestedBy).toBe("PERSON");
        expect(fields.consentUuid).toBe("c1");
    });

    it("a parent's consent for a minor is withdrawn at the parent or guardian's request", () => {
        expect(fieldsFor(person(st, "2027-01-10", [signed("c1", "2027-02-01", "PARENT_OR_GUARDIAN_OF_MINOR")])).requestedBy).toBe("PARENT_OR_GUARDIAN");
    });

    it("a disability guardian's consent is withdrawn at the parent or guardian's request", () => {
        expect(fieldsFor(person(st, "2027-01-10", [signed("c1", "2027-02-01", "GUARDIAN_OF_PERSON_WITH_DISABILITY")])).requestedBy).toBe("PARENT_OR_GUARDIAN");
    });

    it("a consent with no signer recorded counts as the person's own", () => {
        const fields = fieldsFor(person(st, "2027-01-10", [signed("c1", "2027-02-01", null)]));
        expect(fields.requestedBy).toBe("PERSON");
        expect(fields.consentUuid).toBe("c1");
    });

    it("a direct withdrawal names no consent and is the person's own", () => {
        const fields = fieldsFor(person(st, "2026-01-10"));
        expect(fields.consentUuid).toBeNull();
        expect(fields.requestedBy).toBe("PERSON");
    });

    it("names the newest consent by entered date", () => {
        const fields = fieldsFor(person(st, "2026-01-10", [signed("c-jan", "2027-01-01", "SELF"), signed("c-mar", "2027-03-01", "PARENT_OR_GUARDIAN_OF_MINOR")]));
        expect(fields.consentUuid).toBe("c-mar");
        expect(fields.requestedBy).toBe("PARENT_OR_GUARDIAN");
    });

    it("names no consent when the latest record is already a withdrawal", () => {
        const fields = fieldsFor(person(st, "2026-01-10", [signed("c1", "2027-01-01", "PARENT_OR_GUARDIAN_OF_MINOR")], [withdrawal("w1", "c1", "2027-02-01")]));
        expect(fields.consentUuid).toBeNull();
        expect(fields.requestedBy).toBe("PERSON");
    });

    it("still names the guardian's consent and signer when consent is switched off for the subject type", () => {
        const off = subjectType({consentRequired: false});
        const fields = fieldsFor(person(off, "2026-01-10", [signed("c1", "2027-02-01", "PARENT_OR_GUARDIAN_OF_MINOR")]));
        expect(fields.consentUuid).toBe("c1");
        expect(fields.requestedBy).toBe("PARENT_OR_GUARDIAN");
    });

    it("is made in person to the field worker and dated now", () => {
        const now = new Date(2026, 11, 23, 10);
        const fields = fieldsFor(person(st, "2026-01-10"), now);
        expect(fields.method).toBe("FIELD_WORKER");
        expect(fields.withdrawalDate).toBe(now);
    });
});

describe("ConsentService.buildWithdrawal date (#2287)", () => {
    const st = subjectType(CONSENT_ON);
    const midnight = new Date(2026, 11, 23);

    it("stores the withdrawal date at the start of the day, as consent dates are, and keeps the full save time", () => {
        const now = new Date(2026, 11, 23, 15, 42, 7);
        const {service} = build();
        const p = person(st, "2026-01-10");
        const fromFields = service.buildWithdrawal(p, service.withdrawalFieldsFor(p, now), null, now);
        expect(fromFields.withdrawalDate).toEqual(midnight);
        expect(fromFields.savedDateTime).toBe(now);
        expect(service.buildWithdrawal(p, {}, null, now).withdrawalDate).toEqual(midnight);
    });
});

describe("ConsentService.discardUnsavedEvidence (#2285)", () => {
    const fs = require("react-native-fs");
    const {Concept, Observation, PrimitiveValue} = require("openchs-models");
    const MediaQueueService = require("../../../src/service/MediaQueueService").default;
    const FileSystem = require("../../../src/model/FileSystem").default;
    const General = require("../../../src/utility/General").default;
    const mediaObservation = (datatype, fileName) => {
        const concept = Concept.create(`q-${fileName}`, datatype);
        concept.uuid = `c-${fileName}`;
        return Observation.create(concept, new PrimitiveValue(fileName, datatype));
    };
    const withMedia = () => {
        const mediaQueueService = Object.create(MediaQueueService.prototype);
        const services = new Map([["mediaQueueService", mediaQueueService]]);
        return new ConsentService(null, {getService: (k) => services.get(k)});
    };

    beforeEach(() => { fs.unlink = jest.fn(() => Promise.resolve()); });

    it("deletes each photo and audio file of the answers", async () => {
        await withMedia().discardUnsavedEvidence([mediaObservation(Concept.dataType.Image, "a.jpg"), mediaObservation(Concept.dataType.Audio, "b.mp3")]);
        expect(fs.unlink.mock.calls.map((c) => c[0])).toEqual([`${FileSystem.getImagesDir()}/a.jpg`, `${FileSystem.getAudioDir()}/b.mp3`]);
    });

    it("keeps the files a draft still points at", async () => {
        const kept = mediaObservation(Concept.dataType.Image, "a.jpg");
        await withMedia().discardUnsavedEvidence([kept, mediaObservation(Concept.dataType.Image, "c.jpg")], [kept]);
        expect(fs.unlink.mock.calls.map((c) => c[0])).toEqual([`${FileSystem.getImagesDir()}/c.jpg`]);
    });

    it("never throws on a missing file, and logs it", async () => {
        fs.unlink = jest.fn(() => Promise.reject(new Error("no such file")));
        const warn = jest.spyOn(General, "logWarn").mockImplementation(() => {});
        await expect(withMedia().discardUnsavedEvidence([mediaObservation(Concept.dataType.Image, "a.jpg")])).resolves.toBeDefined();
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
    });

    it("does nothing with no answers", async () => {
        await withMedia().discardUnsavedEvidence(null);
        expect(fs.unlink).not.toHaveBeenCalled();
    });

    describe("of the consent a draft registration stored", () => {
        const ConsentDraft = require("../../../src/service/consent/ConsentDraft").default;
        const photo = mediaObservation(Concept.dataType.Image, "a.jpg");
        const draftWith = (stored) => ({uuid: "d1", getConsentDraft: () => stored});
        const serviceFor = () => {
            const service = withMedia();
            service.findByUUID = jest.fn((uuid) => (uuid === photo.concept.uuid ? photo.concept : null));
            return service;
        };

        it("deletes its photos and recordings", async () => {
            await serviceFor().discardDraftEvidence(draftWith(ConsentDraft.toStorable({signer: "SELF", observations: [photo]})));
            expect(fs.unlink.mock.calls.map((c) => c[0])).toEqual([`${FileSystem.getImagesDir()}/a.jpg`]);
        });

        it("does nothing for a draft with no consent, and never throws on one that cannot be read", async () => {
            await serviceFor().discardDraftEvidence(draftWith(null));
            const warn = jest.spyOn(General, "logWarn").mockImplementation(() => {});
            await serviceFor().discardDraftEvidence({uuid: "d2", getConsentDraft: () => { throw new SyntaxError("bad JSON"); }});
            expect(fs.unlink).not.toHaveBeenCalled();
            expect(warn).toHaveBeenCalled();
            warn.mockRestore();
        });
    });
});
