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

describe("the registration opens with the consent just taken (#2285)", () => {
    const {InteractionManager} = require("react-native");
    const {SubjectType, WorkItem, WorkList, WorkLists, Individual} = require("openchs-models");
    const FormMappingService = require("../../../src/service/FormMappingService").default;
    const IdentifierAssignmentService = require("../../../src/service/IdentifierAssignmentService").default;
    const GroupSubjectService = require("../../../src/service/GroupSubjectService").default;
    const OrganisationConfigService = require("../../../src/service/OrganisationConfigService").default;
    const DraftConfigService = require("../../../src/service/DraftConfigService").default;
    const EntityService = require("../../../src/service/EntityService").default;
    const ConsentService = require("../../../src/service/consent/ConsentService").default;

    const handed = {publishedNoticeUuid: "n-1", noticeLanguage: "en", signer: "SELF", observations: []};
    const resumed = {publishedNoticeUuid: "n-0", noticeLanguage: "en", signer: "SELF", observations: []};
    const st = () => {
        const subjectType = SubjectType.create("Person", false, false, SubjectType.types.Person);
        subjectType.uuid = "st-1";
        return subjectType;
    };
    const form = {numberOfPages: 1, nonVoidedFormElementGroups: () => [], getFormElementGroups: () => []};
    const loadContext = ({resumes = resumed} = {}) => {
        const draftSubject = {constructIndividual: () => { const p = Individual.createEmptySubjectInstance(); p.subjectType = st(); return p; }, totalMembers: 1};
        const consentService = {consentDraftForResume: jest.fn(() => resumes)};
        const services = new Map([
            [IndividualService, {findByUUID: jest.fn()}],
            [DraftSubjectService, {findByUUID: jest.fn(() => draftSubject)}],
            [FormMappingService, {findRegistrationForm: () => form}],
            [IdentifierAssignmentService, {populateIdentifiers: jest.fn()}],
            [GroupSubjectService, {populateGroups: jest.fn()}],
            [OrganisationConfigService, {getCustomRegistrationLocationsForSubjectType: () => null}],
            [DraftConfigService, {shouldSaveDraft: () => true, isDraftEnabled: () => true}],
            [EntityService, {findByKey: () => st(), getAll: () => []}],
            [ConsentService, consentService],
        ]);
        return {consentService, get: (k) => services.get(k)};
    };
    const workLists = () => new WorkLists(new WorkList("w", [new WorkItem("1", WorkItem.type.REGISTRATION, {subjectTypeName: "Person"})]));
    const loadPerson = (action, context) => PersonRegisterActions.onLoad(PersonRegisterActions.getInitialState(context), {workLists: workLists(), ...action}, context);
    const loadSubject = (action, context) => SubjectRegisterActions.onLoad(SubjectRegisterActions.getInitialState(context), {workLists: workLists(), ...action}, context);

    beforeEach(() => jest.spyOn(InteractionManager, "runAfterInteractions").mockImplementation(() => {}));
    afterEach(() => InteractionManager.runAfterInteractions.mockRestore());

    it("a new person's and a new subject's registration load the consent they were handed", () => {
        expect(loadPerson({consentDraft: handed}, loadContext()).consentDraft).toBe(handed);
        expect(loadSubject({consentDraft: handed}, loadContext()).consentDraft).toBe(handed);
    });

    it("a consent handed over wins over the null a resumed draft gives when its consent cannot be resumed", () => {
        const person = loadContext({resumes: null});
        expect(loadPerson({isDraftEntity: true, individualUUID: "d-1", consentDraft: handed}, person).consentDraft).toBe(handed);
        const subject = loadContext({resumes: null});
        expect(loadSubject({isDraftEntity: true, subjectUUID: "d-1", consentDraft: handed}, subject).consentDraft).toBe(handed);
    });

    it("a resumed draft with no consent handed over keeps its own", () => {
        expect(loadPerson({isDraftEntity: true, individualUUID: "d-1"}, loadContext()).consentDraft).toBe(resumed);
        expect(loadSubject({isDraftEntity: true, subjectUUID: "d-1"}, loadContext()).consentDraft).toBe(resumed);
    });

    it("a new registration with nothing handed over has no consent", () => {
        expect(loadPerson({}, loadContext()).consentDraft).toBeNull();
        expect(loadSubject({}, loadContext()).consentDraft).toBeNull();
    });

    it("both register views pass the consent from their route to the load", () => {
        const read = (file) => fs.readFileSync(path.join(__dirname, "../../../src/views", file), "utf8");
        expect(read("individual/PersonRegisterView.js")).toMatch(/consentDraft: params\.consentDraft/);
        expect(read("subject/SubjectRegisterView.js")).toMatch(/consentDraft: params\.consentDraft/);
    });
});
