/**
 * avni-client#2278: the consent taken on the registration screen reaches the save, and survives every state copy
 * on the way. Saves that are not a registration (void, rules) pass no consent.
 *
 * Run: npx jest --selectProjects unit --testPathPattern RegisterActionsConsentTest
 */
import fs from "fs";
import path from "path";
import {PersonRegisterActions} from "../../../src/action/individual/PersonRegisterActions";
import {SubjectRegisterActions} from "../../../src/action/subject/SubjectRegisterActions";
import IndividualRegistrationState from "../../../src/state/IndividualRegistrationState";
import SubjectRegistrationState from "../../../src/state/SubjectRegistrationState";
import IndividualService from "../../../src/service/IndividualService";
import DraftSubjectService from "../../../src/service/draft/DraftSubjectService";

const consentDraft = {publishedNoticeUuid: "v1", noticeLanguage: "en", observations: []};
const household = {clone() { return this; }, member: null};
const contextWith = () => {
    const services = new Map([
        [IndividualService, {register: jest.fn(), findByUUID: jest.fn()}],
        [DraftSubjectService, {deleteDraftSubjectByUUID: jest.fn()}],
    ]);
    return {get: (k) => services.get(k)};
};
const personState = () => {
    const state = new IndividualRegistrationState();
    state.individual = {uuid: "p1"};
    state.individualSubjectType = {clone() { return this; }};
    state.household = household;
    state.groupAffiliation = {groupSubjectObservations: []};
    state.consentDraft = consentDraft;
    return state;
};
const subjectState = () => {
    const state = new SubjectRegistrationState();
    state.subject = {uuid: "s1"};
    state.household = household;
    state.groupAffiliation = {groupSubjectObservations: []};
    state.consentDraft = consentDraft;
    return state;
};

describe("the registration screens hand the consent to the save", () => {
    it("a person's save passes the consent taken", () => {
        const context = contextWith();
        PersonRegisterActions.onSave(personState(), {cb: jest.fn(), nextScheduledVisits: []}, context);
        expect(context.get(IndividualService).register.mock.calls[0][4]).toBe(consentDraft);
    });

    it("a subject's save passes the consent taken", () => {
        const context = contextWith();
        SubjectRegisterActions.onSave(subjectState(), {cb: jest.fn(), nextScheduledVisits: []}, context);
        expect(context.get(IndividualService).register.mock.calls[0][4]).toBe(consentDraft);
    });

    it("both registration states keep the consent when copied", () => {
        expect(personState().clone().consentDraft).toBe(consentDraft);
        expect(subjectState().clone().consentDraft).toBe(consentDraft);
    });

    it("a new registration state starts with no consent", () => {
        expect(new IndividualRegistrationState().consentDraft).toBeNull();
        expect(new SubjectRegistrationState().consentDraft).toBeNull();
    });

    it("voiding a person and a rule's save pass no consent", () => {
        const read = (file) => fs.readFileSync(path.join(__dirname, "../../../src/service", file), "utf8");
        const registerCalls = (source) => source.match(/\.register\(([^)]*)\)/g);
        expect(registerCalls(read("IndividualService.js"))).toEqual([".register(individualClone, [], undefined, groupSubjectObservations)"]);
        expect(registerCalls(read("RuleEvaluationService.js"))).toEqual([".register(individual, nextScheduledVisits)"]);
    });
});
