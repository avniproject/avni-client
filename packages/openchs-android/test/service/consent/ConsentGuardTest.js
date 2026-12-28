/**
 * avni-client#2288: one check that refuses new forms and edits for a person whose consent is withdrawn, with the
 * profile banner's own sentence, filled in. The person is always read again, so a stale copy cannot slip through.
 *
 * Run: npx jest --selectProjects unit --testPathPattern ConsentGuardTest
 */
import fs from "fs";
import path from "path";
import I18n from "i18n-js";
import {ToastAndroid} from "react-native";
import {Consent, ConsentStatus, ConsentWithdrawal, Individual, SubjectType} from "openchs-models";
import ConsentService from "../../../src/service/consent/ConsentService";
import PublishedConsentNoticeService from "../../../src/service/consent/PublishedConsentNoticeService";
import {allowsDataEntry, dataEntryRefusal, refuseIfWithdrawn, subjectOf} from "../../../src/service/consent/ConsentGuard";

const english = JSON.parse(fs.readFileSync(path.join(__dirname, "../../../translations/en.json"), "utf8")).translations;
I18n.translations = {en: english};
I18n.locale = "en";
I18n.defaultSeparator = "::::";

const MESSAGE = "Consent withdrawn on 20 Dec 2026. New forms and edits can't be recorded for Asha Devi. Information already recorded is kept until the organisation's deletion process.";

const subjectType = (consentRequired = true) => {
    const st = SubjectType.create("Person", false, false, SubjectType.types.Person);
    st.uuid = "st";
    st.settings = JSON.stringify({consentRequired});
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
const person = ({consents = [], withdrawals = [], consentRequired = true} = {}) => {
    const p = Individual.createEmptyInstance();
    p.uuid = "p1";
    p.firstName = "Asha";
    p.lastName = "Devi";
    p.subjectType = subjectType(consentRequired);
    p.registrationDate = new Date("2026-01-01");
    consents.forEach((c) => p.consents.push(c));
    withdrawals.forEach((w) => p.consentWithdrawals.push(w));
    return p;
};

// A real ConsentService over a stored person, as the guard reads it.
const servicesFor = (stored) => {
    const noticeService = {getLive: () => ({uuid: "v1", reconsentRequired: false}), allFor: () => [{uuid: "v1", reconsentRequired: false}]};
    const services = new Map([[PublishedConsentNoticeService, noticeService], ["messageService", {getI18n: () => I18n}]]);
    const consentService = new ConsentService(null, {getService: (k) => services.get(k)});
    jest.spyOn(consentService, "findByUUID").mockImplementation((uuid, schema) => (schema === "Individual" && stored && stored.uuid === uuid ? stored : null));
    services.set("consentService", consentService);
    return {getService: (k) => services.get(k), consentService};
};

// A stub status, for the statuses that need no records to reach.
const stubbed = (status) => {
    const stored = person();
    const services = new Map([
        ["consentService", {findByUUID: () => stored, statusFor: () => ({status, current: null})}],
        ["messageService", {getI18n: () => I18n}],
    ]);
    return {getService: (k) => services.get(k), stored};
};

const withdrawn = () => person({consents: [consent("c1", "2026-06-01")], withdrawals: [withdrawal("w1", "2026-12-20")]});

describe("ConsentGuard.allowsDataEntry", () => {
    ["Given", "Outdated", "RegisteredBeforeConsent", "Missing", "NotApplicable"].forEach((status) => {
        it(`opens for ${status}`, () => {
            const {getService, stored} = stubbed(ConsentStatus.statuses[status]);
            expect(ConsentStatus.statuses[status]).toBeDefined();
            expect(allowsDataEntry(stored, getService)).toEqual({allowed: true});
        });
    });

    it("refuses a withdrawn person with the dated, named message", () => {
        const stored = withdrawn();
        const {getService} = servicesFor(stored);
        expect(allowsDataEntry(stored, getService)).toEqual({allowed: false, message: MESSAGE});
        expect(dataEntryRefusal(stored, getService)).toBe(MESSAGE);
    });

    it("reads the person again, so a stale copy is still refused", () => {
        const stale = person({consents: [consent("c1", "2026-06-01")]});
        const {getService, consentService} = servicesFor(withdrawn());
        expect(allowsDataEntry(stale, getService).allowed).toBe(false);
        expect(consentService.findByUUID).toHaveBeenCalledWith("p1", "Individual");
    });

    it("opens again after consent is captured on the same day as the withdrawal", () => {
        const stored = person({
            consents: [consent("c1", "2026-06-01"), consent("c2", "2026-12-20", "2026-12-20T11:00:00Z")],
            withdrawals: [withdrawal("w1", "2026-12-20", "2026-12-20T10:00:00Z")],
        });
        const {getService} = servicesFor(stored);
        expect(allowsDataEntry(stored, getService)).toEqual({allowed: true});
    });

    it("a person on a subject type with consent off is never refused", () => {
        const stored = person({consentRequired: false, withdrawals: [withdrawal("w1", "2026-12-20")]});
        const {getService} = servicesFor(stored);
        expect(allowsDataEntry(stored, getService)).toEqual({allowed: true});
    });

    it("with consent off, allows at once without re-reading the person or looking up the live notice", () => {
        const stored = person({consentRequired: false, withdrawals: [withdrawal("w1", "2026-12-20")]});
        const {getService, consentService} = servicesFor(stored);
        const getLive = jest.fn();
        getService(PublishedConsentNoticeService).getLive = getLive;
        expect(allowsDataEntry(stored, getService)).toEqual({allowed: true});
        expect(consentService.findByUUID).not.toHaveBeenCalled();
        expect(getLive).not.toHaveBeenCalled();
    });

    it("a person not yet saved on the phone is allowed", () => {
        const {getService} = servicesFor(null);
        expect(allowsDataEntry(withdrawn(), getService)).toEqual({allowed: true});
    });

    it("nothing to check is allowed", () => {
        const {getService} = servicesFor(withdrawn());
        expect(allowsDataEntry(null, getService)).toEqual({allowed: true});
    });
});

describe("ConsentGuard.subjectOf", () => {
    it("finds the person behind each kind of record, by its fields rather than its class", () => {
        const p = {uuid: "p1", subjectType: {}};
        const enrolment = {uuid: "e1", individual: p};
        expect(subjectOf(p)).toBe(p);
        expect(subjectOf({uuid: "en1", individual: p})).toBe(p);
        expect(subjectOf(enrolment)).toBe(p);
        expect(subjectOf({uuid: "pe1", programEnrolment: enrolment})).toBe(p);
        expect(subjectOf({uuid: "ci1", checklist: {programEnrolment: enrolment}})).toBe(p);
        expect(subjectOf(null)).toBeNull();
    });
});

describe("ConsentGuard.refuseIfWithdrawn", () => {
    beforeEach(() => jest.spyOn(ToastAndroid, "show").mockImplementation(() => {}));
    afterEach(() => ToastAndroid.show.mockRestore());

    it("shows the message as a long toast and reports the refusal", () => {
        const stored = withdrawn();
        const {getService} = servicesFor(stored);
        expect(refuseIfWithdrawn({uuid: "en1", individual: stored}, getService)).toBe(true);
        expect(ToastAndroid.show).toHaveBeenCalledWith(MESSAGE, ToastAndroid.LONG);
    });

    it("shows nothing and lets the action go on for a person whose consent is given", () => {
        const stored = person({consents: [consent("c1", "2026-06-01")]});
        const {getService} = servicesFor(stored);
        expect(refuseIfWithdrawn(stored, getService)).toBe(false);
        expect(ToastAndroid.show).not.toHaveBeenCalled();
    });
});
