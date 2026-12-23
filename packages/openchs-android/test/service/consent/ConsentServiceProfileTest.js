/**
 * avni-client#2286: what the profile's Consent section reads about a person: every consent and withdrawal newest
 * first, the date a new consent may not go before, the current withdrawal, and whether a record has synced.
 *
 * Run: npx jest --selectProjects unit --testPathPattern ConsentServiceProfileTest
 */
import {Consent, ConsentStatus, ConsentWithdrawal, Individual, SubjectType} from "openchs-models";
import ConsentService from "../../../src/service/consent/ConsentService";
import PublishedConsentNoticeService from "../../../src/service/consent/PublishedConsentNoticeService";

const subjectType = () => {
    const st = SubjectType.create("Person", false, false, SubjectType.types.Person);
    st.uuid = "st";
    st.settings = JSON.stringify({consentRequired: true});
    return st;
};
const consent = (uuid, date, saved = date) => {
    const c = new Consent();
    c.uuid = uuid;
    c.publishedNoticeUuid = "v1";
    c.consentDate = new Date(date);
    c.savedDateTime = new Date(saved);
    c.voided = false;
    return c;
};
const withdrawal = (uuid, date, saved = date) => {
    const w = new ConsentWithdrawal();
    w.uuid = uuid;
    w.withdrawalDate = new Date(date);
    w.savedDateTime = new Date(saved);
    w.voided = false;
    return w;
};
const person = (consents = [], withdrawals = []) => {
    const p = Individual.createEmptyInstance();
    p.uuid = "p";
    p.subjectType = subjectType();
    p.registrationDate = new Date("2027-01-01");
    consents.forEach((c) => p.consents.push(c));
    withdrawals.forEach((w) => p.consentWithdrawals.push(w));
    return p;
};
const build = (queued = []) => {
    const noticeService = {getLive: () => ({uuid: "v1", reconsentRequired: false})};
    const services = new Map([[PublishedConsentNoticeService, noticeService]]);
    const service = new ConsentService(null, {getService: (k) => services.get(k)});
    const filters = [];
    jest.spyOn(service, "findAll").mockImplementation((schema) => ({
        filtered: (query, value) => {
            filters.push([schema, query, value]);
            return queued.filter((row) => row.entityUUID === value);
        },
    }));
    return {service, filters};
};
const kinds = (history) => history.map(({kind, record}) => `${kind}:${record.uuid}`);

describe("ConsentService.historyFor", () => {
    it("lists every consent and withdrawal newest first, by the date entered and then the save time", () => {
        const p = person(
            [consent("c1", "2027-02-01"), consent("c2", "2027-03-05", "2027-03-05T10:00:00Z")],
            [withdrawal("w1", "2027-03-05", "2027-03-05T09:00:00Z")]
        );
        expect(kinds(build().service.historyFor(p))).toEqual(["consent:c2", "withdrawal:w1", "consent:c1"]);
    });

    it("leaves out voided records", () => {
        const voided = withdrawal("w1", "2027-04-01");
        voided.voided = true;
        expect(kinds(build().service.historyFor(person([consent("c1", "2027-02-01")], [voided])))).toEqual(["consent:c1"]);
    });

    it("gives each entry the date the field worker entered", () => {
        const [entry] = build().service.historyFor(person([], [withdrawal("w1", "2027-04-01")]));
        expect(entry.date).toEqual(new Date("2027-04-01"));
    });

    it("puts first the record the status is worked out from", () => {
        const cases = [
            person([consent("c1", "2027-02-01")], [withdrawal("w1", "2027-02-01", "2027-02-01T12:00:00Z")]),
            person([consent("c1", "2027-02-01", "2027-02-01T12:00:00Z")], [withdrawal("w1", "2027-02-01")]),
            person([consent("c1", "2027-02-01"), consent("c2", "2027-01-01", "2027-05-01")]),
        ];
        const {service} = build();
        cases.forEach((p) => expect(service.historyFor(p)[0].record.uuid).toBe(service.statusFor(p).current.uuid));
    });

    it("is empty with nothing recorded", () => {
        expect(build().service.historyFor(person())).toEqual([]);
    });
});

describe("ConsentService.latestRecordDate", () => {
    it("is null with nothing recorded", () => {
        expect(build().service.latestRecordDate(person())).toBeNull();
    });

    it("is the date of the newest consent or withdrawal, of either kind", () => {
        const {service} = build();
        expect(service.latestRecordDate(person([consent("c1", "2027-02-01")], [withdrawal("w1", "2027-03-01")]))).toEqual(new Date("2027-03-01"));
        expect(service.latestRecordDate(person([consent("c1", "2027-04-01")], [withdrawal("w1", "2027-03-01")]))).toEqual(new Date("2027-04-01"));
    });
});

describe("ConsentService.currentWithdrawal", () => {
    it("is the withdrawal the Withdrawn status comes from", () => {
        const w = withdrawal("w1", "2027-03-01");
        const p = person([consent("c1", "2027-02-01")], [w]);
        const {service} = build();
        expect(service.statusFor(p).status).toBe(ConsentStatus.statuses.Withdrawn);
        expect(service.currentWithdrawal(p).uuid).toBe(w.uuid);
    });

    it("is null when the person is not withdrawn", () => {
        expect(build().service.currentWithdrawal(person([consent("c1", "2027-04-01")], [withdrawal("w1", "2027-03-01")]))).toBeNull();
    });
});

describe("ConsentService.isSynced", () => {
    it("a record still in the upload queue has not synced", () => {
        const {service, filters} = build([{entityUUID: "c1"}]);
        expect(service.isSynced(consent("c1", "2027-02-01"))).toBe(false);
        expect(filters).toEqual([["EntityQueue", "entityUUID = $0", "c1"]]);
    });

    it("a record no longer in the queue has synced", () => {
        expect(build([{entityUUID: "other"}]).service.isSynced(consent("c1", "2027-02-01"))).toBe(true);
    });
});
