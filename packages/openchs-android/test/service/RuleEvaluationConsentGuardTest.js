/**
 * avni-client#2288: every edit of a withdrawn person's records is refused by the edit-form-rule check, before the
 * organisation's edit rule runs and even when the form has none. The seven edit sites and the custom card's edit
 * commands already show this check's message, so none of them needs a check of its own.
 *
 * Run: npx jest --selectProjects unit --testPathPattern RuleEvaluationConsentGuardTest
 */
jest.mock("../../src/framework/bean/Service", () => () => (target) => target);
jest.mock("react-native-share", () => ({open: jest.fn(() => Promise.resolve())}));
jest.mock("react-native-html-to-pdf", () => ({convert: jest.fn(() => Promise.resolve({filePath: "/tmp/x.pdf"}))}));

import {ConsentStatus} from "openchs-models";
import RuleEvaluationService from "../../src/service/RuleEvaluationService";

const MESSAGE = "consentBannerWithdrawn";
const person = {uuid: "p1", nameString: "Asha Devi"};
const enrolment = {uuid: "e1", individual: person};
const records = {
    Individual: person,
    Encounter: {uuid: "en1", individual: person},
    ProgramEnrolment: enrolment,
    ProgramEncounter: {uuid: "pe1", programEnrolment: enrolment},
    ChecklistItem: {uuid: "ci1", checklist: {programEnrolment: enrolment}},
};

const makeService = (status) => {
    const svc = new RuleEvaluationService({}, {beansMap: new Map()});
    svc.saveFailedRules = jest.fn();
    svc.getCommonParams = () => ({});
    const current = {withdrawalDate: new Date("2026-12-20")};
    const services = {
        consentService: {findByUUID: jest.fn(() => person), statusFor: jest.fn(() => ({status, current}))},
        messageService: {getI18n: () => ({t: (key) => key})},
    };
    svc.getService = (name) => services[name];
    return {svc, services};
};
const allowingRule = "({params}) => ({eligible: {value: true}})";
const refusingRule = "({params}) => ({eligible: {value: false, message: 'Not now'}})";

describe("RuleEvaluationService.runEditFormRule for a withdrawn person", () => {
    it("refuses an edit for a withdrawn person even when the form has no edit rule", () => {
        const {svc} = makeService(ConsentStatus.statuses.Withdrawn);
        const response = svc.runEditFormRule({editFormRule: ""}, person, "Individual");
        expect(response.isAllowed()).toBe(false);
        expect(response.getMessage()).toBe(MESSAGE);
    });

    it("refuses before running the organisation's edit rule", () => {
        const {svc} = makeService(ConsentStatus.statuses.Withdrawn);
        const runEvalRule = jest.spyOn(svc, "runEvalRule");
        const response = svc.runEditFormRule({uuid: "f1", editFormRule: allowingRule}, person, "Individual");
        expect(response.isAllowed()).toBe(false);
        expect(runEvalRule).not.toHaveBeenCalled();
    });

    it.each(Object.keys(records))("refuses an edit of a withdrawn person's %s", (entityName) => {
        const {svc, services} = makeService(ConsentStatus.statuses.Withdrawn);
        const response = svc.runEditFormRule({editFormRule: null}, records[entityName], entityName);
        expect(response.isDisallowed()).toBe(true);
        expect(services.consentService.findByUUID).toHaveBeenCalledWith("p1", "Individual");
    });
});

describe("RuleEvaluationService.runEditFormRule for a person whose consent is given", () => {
    it("allows an edit when the form has no edit rule", () => {
        const {svc} = makeService(ConsentStatus.statuses.Given);
        expect(svc.runEditFormRule({editFormRule: ""}, person, "Individual").isAllowed()).toBe(true);
    });

    it("gives the edit rule's own answer", () => {
        const {svc} = makeService(ConsentStatus.statuses.Given);
        const response = svc.runEditFormRule({uuid: "f1", editFormRule: refusingRule}, person, "Individual");
        expect(response.isAllowed()).toBe(false);
        expect(response.getMessage()).toBe("Not now");
    });
});
