/**
 * avni-client#2287: the withdrawal screen's logic. Which notice it shows, and one confirmation before one save.
 *
 * Run: npx jest --selectProjects unit --testPathPattern WithdrawalScreenTest
 */
jest.mock("../../../src/utility/Analytics", () => ({logEvent: jest.fn(), firebaseEvents: {ABORT_FORM: "abort"}}));

import {Alert} from "react-native";
import {Consent, Individual, SubjectType} from "openchs-models";
import ConsentService from "../../../src/service/consent/ConsentService";
import PublishedConsentNoticeService from "../../../src/service/consent/PublishedConsentNoticeService";
import PrivilegeService from "../../../src/service/PrivilegeService";
import UserInfoService from "../../../src/service/UserInfoService";
import FormMappingService from "../../../src/service/FormMappingService";
import {AvniAlert} from "../../../src/views/common/AvniAlert";
import {logEvent} from "../../../src/utility/Analytics";
import {confirmWithdrawal, WITHDRAWAL_KEYS, withdrawalDocument} from "../../../src/views/consent/WithdrawalScreen";

const I18n = {t: (key, params) => (params ? `${key}${JSON.stringify(params)}` : key)};
const subjectType = () => {
    const st = SubjectType.create("Person", false, false, SubjectType.types.Person);
    st.uuid = "st";
    st.settings = JSON.stringify({consentRequired: true, consentSwitchedOnDateTime: "2027-01-01T00:00:00.000Z"});
    return st;
};
const guardianConsent = () => {
    const c = new Consent();
    c.uuid = "c1";
    c.consentDate = new Date("2027-02-01");
    c.savedDateTime = new Date("2027-02-01");
    c.signer = "PARENT_OR_GUARDIAN_OF_MINOR";
    c.voided = false;
    return c;
};
const person = () => {
    const p = Individual.createEmptyInstance();
    p.uuid = "p1";
    p.firstName = "Asha";
    p.subjectType = subjectType();
    p.registrationDate = new Date("2027-01-10");
    p.consents.push(guardianConsent());
    return p;
};
const shown = {notice: {uuid: "v2"}, language: "en", completeLanguages: ["en"], sections: [], withdrawalSections: []};

const setup = ({appLocale = "hi_IN", noticeService, saveThrows = false, stored = person()} = {}) => {
    const services = new Map();
    const getService = jest.fn((key) => {
        if (key === FormMappingService) throw new Error("the withdrawal screen must not read the organisation's forms");
        return services.get(key);
    });
    services.set(UserInfoService, {getUserSettings: () => ({locale: appLocale})});
    services.set(PrivilegeService, {hasAllPrivileges: () => true});
    services.set("userInfoService", {getUserInfo: () => ({userUUID: "u1", name: "worker"})});
    const notices = noticeService || {getLive: () => null, allFor: () => [], withdrawalDocumentFor: jest.fn(() => shown)};
    services.set(PublishedConsentNoticeService, notices);
    services.set("publishedConsentNoticeService", notices);
    const consentService = new ConsentService(null, {getService});
    consentService.findByUUID = jest.fn(() => stored);
    consentService.saveWithdrawal = jest.fn((individual, withdrawal) => {
        if (saveThrows) throw new Error("disk full");
        return withdrawal;
    });
    jest.spyOn(consentService, "buildWithdrawal");
    jest.spyOn(consentService, "canRegister");
    services.set(ConsentService, consentService);
    services.set("consentService", consentService);
    return {getService, consentService, notices};
};

const ask = (getService, overrides = {}) => {
    const alert = jest.fn();
    const guard = {};
    const onSaved = jest.fn();
    const onFailed = jest.fn();
    const now = new Date(2027, 5, 2, 10);
    const opened = confirmWithdrawal({individual: person(), document: shown, getService, I18n, alert, guard, onSaved, onFailed, now: () => now, ...overrides});
    const [title, message, onYes, i18n, skipEvent, onNo] = alert.mock.calls.length ? alert.mock.calls[0] : [];
    return {alert, guard, onSaved, onFailed, now, opened, title, message, onYes, i18n, skipEvent, onNo};
};

describe("which notice the withdrawal screen shows", () => {
    it("shows the newest notice in the app language when it is complete", () => {
        const {getService, notices} = setup({appLocale: "hi_IN"});
        expect(withdrawalDocument(getService, person())).toBe(shown);
        expect(notices.withdrawalDocumentFor).toHaveBeenCalledWith(expect.objectContaining({uuid: "st"}), "hi_IN", null);
    });

    it("re-reads the document in the language picked", () => {
        const {getService, notices} = setup();
        withdrawalDocument(getService, person(), "en");
        expect(notices.withdrawalDocumentFor).toHaveBeenCalledWith(expect.anything(), "hi_IN", "en");
    });

    it("falls back to English on a phone in Kannada when the notice is incomplete in Kannada", () => {
        const real = new PublishedConsentNoticeService(null, {getService: () => null});
        real.getNewest = () => ({
            uuid: "v2", completeLanguages: ["en"],
            documents: JSON.stringify({en: {sections: [], withdrawalSections: [{heading: "Withdrawing"}]}, ka_IN: {sections: [], withdrawalSections: []}}),
        });
        const {getService} = setup({appLocale: "ka_IN", noticeService: real});
        const document = withdrawalDocument(getService, person());
        expect(document.language).toBe("en");
        expect(document.withdrawalSections).toEqual([{heading: "Withdrawing"}]);
    });

    it("gives no document when the phone has no notice, or the notice text cannot be read", () => {
        const real = new PublishedConsentNoticeService(null, {getService: () => null});
        real.getNewest = () => null;
        expect(withdrawalDocument(setup({noticeService: real}).getService, person())).toBeNull();
        real.getNewest = () => ({uuid: "v2", completeLanguages: ["en"], documents: "{broken"});
        expect(withdrawalDocument(setup({noticeService: real}).getService, person())).toBeNull();
        const throwing = {withdrawalDocumentFor: () => { throw new Error("boom"); }};
        expect(withdrawalDocument(setup({noticeService: throwing}).getService, person())).toBeNull();
    });
});

describe("confirming and saving a withdrawal", () => {
    it("asks once, stating the effect for the person, without a false form-abort event", () => {
        const {getService, consentService} = setup();
        const {alert, title, message, skipEvent} = ask(getService);
        expect(alert).toHaveBeenCalledTimes(1);
        expect(title).toBe(WITHDRAWAL_KEYS.confirmTitle);
        expect(message).toBe(`${WITHDRAWAL_KEYS.confirmMessage}${JSON.stringify({name: "Asha"})}`);
        expect(skipEvent).toBe(true);
        expect(consentService.saveWithdrawal).not.toHaveBeenCalled();
    });

    it("No saves nothing, and Withdraw can be pressed again", () => {
        const {getService, consentService} = setup();
        const first = ask(getService);
        first.onNo();
        expect(consentService.saveWithdrawal).not.toHaveBeenCalled();
        expect(first.guard.asking).toBe(false);
        const alert = jest.fn();
        expect(confirmWithdrawal({individual: person(), document: shown, getService, I18n, alert, guard: first.guard, onSaved: jest.fn(), onFailed: jest.fn()})).toBe(true);
        expect(alert).toHaveBeenCalledTimes(1);
    });

    it("a second tap on Withdraw while asking opens no second question", () => {
        const {getService} = setup();
        const first = ask(getService);
        const alert = jest.fn();
        expect(confirmWithdrawal({individual: person(), document: shown, getService, I18n, alert, guard: first.guard, onSaved: jest.fn(), onFailed: jest.fn()})).toBe(false);
        expect(alert).not.toHaveBeenCalled();
    });

    it("Yes saves one withdrawal with the screen's fields and the document shown, then hands it over", () => {
        const {getService, consentService} = setup();
        const {onYes, onSaved, now} = ask(getService);
        onYes();
        expect(consentService.buildWithdrawal).toHaveBeenCalledTimes(1);
        const [individual, fields, document, when] = consentService.buildWithdrawal.mock.calls[0];
        expect(individual.uuid).toBe("p1");
        expect(fields).toEqual({consentUuid: "c1", withdrawalDate: now, requestedBy: "PARENT_OR_GUARDIAN", method: "FIELD_WORKER"});
        expect(document).toBe(shown);
        expect(when).toBe(now);
        expect(consentService.saveWithdrawal).toHaveBeenCalledTimes(1);
        const saved = consentService.saveWithdrawal.mock.calls[0][1];
        expect(saved.publishedNoticeUuid).toBe("v2");
        expect(saved.noticeLanguage).toBe("en");
        expect(onSaved).toHaveBeenCalledWith(saved);
    });

    it("saves with no notice when the screen showed none", () => {
        const {getService, consentService} = setup();
        ask(getService, {document: null}).onYes();
        const saved = consentService.saveWithdrawal.mock.calls[0][1];
        expect(saved.publishedNoticeUuid).toBeNull();
        expect(saved.noticeLanguage).toBeNull();
    });

    it("a second Yes while saving saves nothing more", () => {
        const {getService, consentService} = setup();
        const {onYes} = ask(getService);
        onYes();
        onYes();
        expect(consentService.saveWithdrawal).toHaveBeenCalledTimes(1);
    });

    it("a failed save tells the worker and lets them try again", () => {
        const {getService, consentService} = setup({saveThrows: true});
        const {onYes, onSaved, onFailed, guard} = ask(getService);
        onYes();
        expect(onSaved).not.toHaveBeenCalled();
        expect(onFailed).toHaveBeenCalledWith(WITHDRAWAL_KEYS.saveFailed);
        expect(guard).toEqual({asking: false, saving: false});
        consentService.saveWithdrawal.mockImplementation((i, w) => w);
        const again = ask(getService, {guard});
        again.onYes();
        expect(again.onSaved).toHaveBeenCalledTimes(1);
    });

    it("saves nothing when the person was withdrawn meanwhile, as after a sync, and says so", () => {
        const withdrawn = person();
        const {ConsentWithdrawal} = require("openchs-models");
        const w = new ConsentWithdrawal();
        w.uuid = "w0";
        w.withdrawalDate = new Date("2027-03-01");
        w.savedDateTime = new Date("2027-03-01");
        w.voided = false;
        withdrawn.consentWithdrawals.push(w);
        const {getService, consentService} = setup({stored: withdrawn});
        const {onYes, onSaved, onFailed} = ask(getService);
        onYes();
        expect(consentService.saveWithdrawal).not.toHaveBeenCalled();
        expect(onSaved).not.toHaveBeenCalled();
        expect(onFailed).toHaveBeenCalledWith(WITHDRAWAL_KEYS.changed);
    });

    it("saves nothing when consent was switched off meanwhile, as by a sync, and says so", () => {
        const switchedOff = person();
        switchedOff.subjectType.settings = JSON.stringify({consentRequired: false});
        const {getService, consentService} = setup({stored: switchedOff});
        const {onYes, onSaved, onFailed} = ask(getService);
        onYes();
        expect(consentService.saveWithdrawal).not.toHaveBeenCalled();
        expect(onSaved).not.toHaveBeenCalled();
        expect(onFailed).toHaveBeenCalledWith(WITHDRAWAL_KEYS.changed);
    });

    it("saves nothing when the subject type settings cannot be read, and says so", () => {
        const unreadable = person();
        unreadable.subjectType.settings = "{broken";
        const {getService, consentService} = setup({stored: unreadable});
        const {onYes, onFailed} = ask(getService);
        onYes();
        expect(consentService.saveWithdrawal).not.toHaveBeenCalled();
        expect(onFailed).toHaveBeenCalledWith(WITHDRAWAL_KEYS.changed);
    });

    it("frees the button when handing over the saved withdrawal throws", () => {
        const {getService} = setup();
        const onSaved = jest.fn(() => { throw new Error("navigation broke"); });
        const {onYes, guard} = ask(getService, {onSaved});
        expect(() => onYes()).not.toThrow();
        expect(guard).toEqual({asking: false, saving: false});
    });

    it("never asks for a sync and never reads the organisation's withdrawal form", () => {
        const {getService, consentService} = setup();
        withdrawalDocument(getService, person());
        ask(getService).onYes();
        expect(consentService.canRegister).not.toHaveBeenCalled();
        expect(getService).not.toHaveBeenCalledWith(FormMappingService);
        expect(consentService.saveWithdrawal).toHaveBeenCalledTimes(1);
    });
});

describe("AvniAlert", () => {
    beforeEach(() => jest.spyOn(Alert, "alert").mockImplementation(() => {}));
    afterEach(() => Alert.alert.mockRestore());

    it("tells the caller when No is pressed, and still logs nothing when asked not to", () => {
        const onYes = jest.fn();
        const onNo = jest.fn();
        AvniAlert("t", "m", onYes, I18n, true, onNo);
        const buttons = Alert.alert.mock.calls[0][2];
        buttons.find((b) => b.text === "no").onPress();
        expect(onNo).toHaveBeenCalledTimes(1);
        buttons.find((b) => b.text === "yes").onPress();
        expect(onYes).toHaveBeenCalledTimes(1);
        expect(logEvent).not.toHaveBeenCalled();
    });

    it("No does nothing when the caller gives no handler", () => {
        AvniAlert("t", "m", jest.fn(), I18n, true);
        expect(() => Alert.alert.mock.calls[0][2].find((b) => b.text === "no").onPress()).not.toThrow();
    });
});
