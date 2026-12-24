import {Concept, EntityApprovalStatus, Individual, MultipleCodedValues, Observation, WorkItem, WorkList, WorkLists} from "openchs-models";
import {PersonRegisterActions} from "../../src/action/individual/PersonRegisterActions";
import {SubjectRegisterActions} from "../../src/action/subject/SubjectRegisterActions";
import SubjectRegistrationState from "../../src/state/SubjectRegistrationState";
import IndividualRegistrationState from "../../src/state/IndividualRegistrationState";
import IndividualService from "../../src/service/IndividualService";
import GroupSubjectService from "../../src/service/GroupSubjectService";
import DraftSubjectService from "../../src/service/draft/DraftSubjectService";
import MessageService from "../../src/service/MessageService";
import {AlertMessage} from "../../src/views/common/AlertMessage";

const member = () => ({uuid: "gs1", groupSubject: {uuid: "village", isHousehold: () => false}, groupRole: {uuid: "role"}});
const addMemberWorkLists = () => new WorkLists(new WorkList("Distribution", [new WorkItem("w1", WorkItem.type.ADD_MEMBER, {member: member()})]));
const registrationWorkLists = () => new WorkLists(new WorkList("Distribution", [new WorkItem("w1", WorkItem.type.REGISTRATION)]));

jest.mock("../../src/views/common/AlertMessage", () => ({AlertMessage: jest.fn()}));

describe("Drafts for a registration started from Add Member", () => {
    const subject = {uuid: "s1", subjectType: {name: "Distribution"}};
    const form = {numberOfPages: 1};

    it("saves drafts for a subject registered from Add Member", () => {
        const state = SubjectRegistrationState.createOnLoadForEmptyForm(subject, form, true, addMemberWorkLists(), [], true, {}, undefined);
        expect(state.saveDrafts).toBe(true);
    });

    it("still saves drafts for a subject registered on its own", () => {
        const state = SubjectRegistrationState.createOnLoadForEmptyForm(subject, form, true, registrationWorkLists(), [], true, {}, undefined);
        expect(state.saveDrafts).toBe(true);
    });

    it("saves drafts for a person, from Add Member or on its own", () => {
        const person = {uuid: "p1", subjectType: {name: "Person"}};
        expect(IndividualRegistrationState.createLoadState(form, [], person, addMemberWorkLists(), [], true, {}, true).saveDrafts).toBe(true);
        expect(IndividualRegistrationState.createLoadState(form, [], person, registrationWorkLists(), [], true, {}, true).saveDrafts).toBe(true);
    });
});

const contextFor = ({addMemberFails, userAlerted = false}) => {
    const log = [];
    let inTransaction = false;
    const individualService = {
        runInTransaction: jest.fn((fn) => {
            inTransaction = true;
            try {
                return fn();
            } catch (e) {
                log.push("rolled back");
                throw e;
            } finally {
                inTransaction = false;
            }
        }),
        register: jest.fn(() => log.push(`register in transaction: ${inTransaction}`)),
        findByUUID: jest.fn((uuid) => ({uuid})),
    };
    const services = new Map([
        [IndividualService, individualService],
        [GroupSubjectService, {addMember: jest.fn(() => {
            log.push(`addMember in transaction: ${inTransaction}`);
            if (addMemberFails) throw Object.assign(new Error("link step failed"), {userAlerted});
        })}],
        [DraftSubjectService, {deleteDraftSubjectByUUID: jest.fn()}],
        [MessageService, {getI18n: () => ({t: (key, params) => params ? `${key}: ${params.reason}` : key})}],
    ]);
    return {log, get: (serviceClass) => services.get(serviceClass)};
};

const formSubject = () => {
    const subject = Individual.createEmptySubjectInstance();
    subject.uuid = "s1";
    subject.observations = [Observation.create(Concept.create("Items", Concept.dataType.Coded), new MultipleCodedValues().push("a1"))];
    return subject;
};

const handlers = [
    {name: "subject registration", handler: SubjectRegisterActions.onSave,
        state: () => ({clone() { return this; }, subject: formSubject(), household: {member: member()}, groupAffiliation: {}})},
    {name: "person registration", handler: PersonRegisterActions.onSave,
        state: () => ({clone() { return this; }, individual: formSubject(), household: {member: member(), headOfHousehold: false, individualRelative: {}}, groupAffiliation: {}})},
];

describe("Saving a member registered from Add Member", () => {
    beforeEach(() => AlertMessage.mockClear());

    handlers.forEach(({name, handler, state}) => {
        describe(name, () => {
            it("saves the subject and the group membership in one transaction", () => {
                const context = contextFor({addMemberFails: false});
                const action = {cb: jest.fn()};
                handler(state(), action, context);
                expect(context.log).toEqual(["register in transaction: true", "addMember in transaction: true"]);
                expect(context.get(IndividualService).runInTransaction).toHaveBeenCalledTimes(1);
                expect(action.cb).toHaveBeenCalledTimes(1);
                expect(AlertMessage).not.toHaveBeenCalled();
                expect(context.get(DraftSubjectService).deleteDraftSubjectByUUID).toHaveBeenCalledWith("s1");
            });

            it("leaves the form as it was after a failed save, so its answers can be changed and saved again", () => {
                const context = contextFor({addMemberFails: true});
                context.get(IndividualService).register.mockImplementation((subject) => {
                    subject.observations.forEach((o) => o.valueJSON = JSON.stringify(o.valueJSON));
                    const rolledBack = EntityApprovalStatus.create("s1", "Subject", null, null, false, "st");
                    subject.approvalStatuses.push(rolledBack);
                    subject.setLatestEntityApprovalStatus(rolledBack);
                });
                const formState = state();
                const subject = formState.subject || formState.individual;
                handler(formState, {cb: jest.fn()}, context);
                expect(subject.observations[0].valueJSON).toBeInstanceOf(MultipleCodedValues);
                expect(subject.approvalStatuses).toHaveLength(0);
                expect(subject.that.latestEntityApprovalStatus).toBeFalsy();
            });

            it("keeps nothing and tells the user why when adding the membership fails", () => {
                const context = contextFor({addMemberFails: true});
                const action = {cb: jest.fn()};
                handler(state(), action, context);
                expect(context.log).toEqual(["register in transaction: true", "addMember in transaction: true", "rolled back"]);
                expect(AlertMessage.mock.calls).toEqual([["notSavedTitle", "registrationSaveFailed: link step failed"]]);
                expect(action.cb).not.toHaveBeenCalled();
                expect(context.get(DraftSubjectService).deleteDraftSubjectByUUID).not.toHaveBeenCalled();
            });

            it("does not cover a reason the user has already been shown", () => {
                const action = {cb: jest.fn()};
                handler(state(), action, contextFor({addMemberFails: true, userAlerted: true}));
                expect(AlertMessage).not.toHaveBeenCalled();
                expect(action.cb).not.toHaveBeenCalled();
            });
        });
    });
});
