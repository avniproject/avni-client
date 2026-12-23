/**
 * avni-client#2288: a custom card's edit and start commands refuse a person who withdrew consent, with the card page's
 * own message, and open nothing. The refusal comes after the view check, so a user who may not see the person never
 * sees their name or withdrawal date.
 *
 * Run: npx jest --selectProjects unit --testPathPattern CustomCardRecordCommandsConsentTest
 */
jest.mock("../../../src/utility/Analytics", () => ({__esModule: true, default: {}, logEvent: jest.fn(), firebaseEvents: {}}));
jest.mock("../../../src/utility/bugsnag", () => ({__esModule: true, default: {notify: jest.fn()}}));
jest.mock("../../../src/utility/CHSNavigator", () => ({
    __esModule: true,
    default: {
        navigateToRegisterView: jest.fn(), navigateToProgramEnrolmentView: jest.fn(), navigateToExitProgram: jest.fn(),
        navigateToEncounterView: jest.fn(), proceedEncounter: jest.fn(), navigateBackAfterDoVisit: jest.fn(),
    },
}));

import {RECORD_COMMANDS} from "../../../src/service/customDashboard/CustomCardRecordCommands";
import {enrolment, fakePage, realEnrolment, realSubject, realVisit, realVisitType, servicesFor, subject, subjectTypeWith, visit} from "./RecordCommandFixture";

const REFUSAL = {message: "consentBannerWithdrawn"};
const NO_PERMISSION = {message: "noPermissionForThisAction"};
const subjectType = subjectTypeWith({name: "Woman"});
const program = {uuid: "p1", name: "Pregnancy"};

// Plain records for the edits, as the edit tests use; model records for a start, which tells a visit from a type by class.
const editWorld = () => ({
    Individual: {s1: subject("s1", {subjectType})},
    ProgramEnrolment: {e1: enrolment("e1", "s1", {program}), ex: enrolment("ex", "s1", {program, programExitDateTime: new Date(2026, 9, 1)})},
    Encounter: {v1: visit("v1", {subjectUuid: "s1", encounterType: {uuid: "gt1"}, encounterDateTime: new Date(2026, 9, 3)})},
});
const startWorld = () => {
    const s1 = realSubject("s1", {subjectType: {uuid: "st1", name: "Woman"}});
    const gt1 = realVisitType("gt1", {name: "Home visit"});
    const pt1 = realVisitType("pt1", {name: "ANC"});
    const e1 = realEnrolment("e1", s1, {program});
    realVisit("pv1", e1, pt1, {earliestVisitDateTime: new Date(2026, 9, 5)});
    return {Individual: {s1}, ProgramEnrolment: {e1}, EncounterType: {gt1, pt1}};
};
const forms = {IndividualProfile: {uuid: "f"}, ProgramEnrolment: {uuid: "f"}, ProgramExit: {uuid: "f"}, Encounter: {uuid: "f"}, ProgramEncounter: {uuid: "f"}};
const activeTypes = {general: {st1: ["gt1"]}, program: {p1: {st1: ["pt1"]}}};

const ARGS = {
    editRegistration: {subjectUUID: "s1"},
    editEnrolment: {enrolmentUUID: "e1"},
    editExit: {enrolmentUUID: "ex"},
    editVisit: {visitUUID: "v1"},
    startVisit: {subjectUUID: "s1", visitTypeUUID: "gt1"},
};

const run = (name, args, extra) => {
    const records = name === "startVisit" ? startWorld() : editWorld();
    const getService = servicesFor({records, allPrivileges: true, forms, activeTypes, withdrawn: ["s1"], ...extra});
    const page = fakePage();
    RECORD_COMMANDS[name]({getService}, args, page);
    return {page, getService};
};

describe("custom card commands for a person who withdrew consent", () => {
    it.each(Object.keys(ARGS))("%s on a withdrawn person shows the refusal and opens nothing", (name) => {
        const {page, getService} = run(name, ARGS[name]);
        expect(page.navigate).not.toHaveBeenCalled();
        expect(page.showMessage).toHaveBeenCalledWith(REFUSAL.message);
        expect(getService.consentService.findByUUID).toHaveBeenCalledWith("s1", "Individual");
    });

    it("a planned visit's Do on a withdrawn person is refused", () => {
        const {page} = run("startVisit", {subjectUUID: "s1", visitTypeUUID: "pt1", enrolmentUUID: "e1"});
        expect(page.navigate).not.toHaveBeenCalled();
        expect(page.showMessage).toHaveBeenCalledWith(REFUSAL.message);
    });

    it.each(Object.keys(ARGS))("%s refuses a user who may not view the person without naming the person", (name) => {
        const {page, getService} = run(name, ARGS[name], {allPrivileges: false, rights: {}});
        expect(page.showMessage).toHaveBeenCalledWith(NO_PERMISSION.message);
        expect(getService.consentService.findByUUID).not.toHaveBeenCalled();
    });

    it.each(Object.keys(ARGS))("%s opens as today for a person who has not withdrawn", (name) => {
        const {page} = run(name, ARGS[name], {withdrawn: []});
        expect(page.showMessage).not.toHaveBeenCalled();
        expect(page.navigate).toHaveBeenCalled();
    });
});
