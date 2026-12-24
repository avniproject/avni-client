import {Individual} from "openchs-models";
import {PersonRegisterActions} from "../../src/action/individual/PersonRegisterActions";
import {SubjectRegisterActions} from "../../src/action/subject/SubjectRegisterActions";
import SubjectRegistrationState from "../../src/state/SubjectRegistrationState";
import QuickFormEditingActions from "../../src/action/common/QuickFormEditingActions";
import DraftSubjectService from "../../src/service/draft/DraftSubjectService";
import FormMappingService from "../../src/service/FormMappingService";
import OrganisationConfigService from "../../src/service/OrganisationConfigService";
import DraftConfigService from "../../src/service/DraftConfigService";
import RuleEvaluationService from "../../src/service/RuleEvaluationService";
import IndividualService from "../../src/service/IndividualService";

jest.mock("../../src/views/common/AlertMessage", () => ({AlertMessage: jest.fn()}));

const chosen = {concept: {uuid: "related-village"}, groupSubject: {groupSubject: {uuid: "village"}, groupRole: {uuid: "role"}, membershipStartDate: new Date()}};
const draftSubject = () => {
    const subject = Individual.createEmptySubjectInstance();
    Object.assign(subject, {uuid: "s1", firstName: "Asha", registrationDate: new Date(), lowestAddressLevel: {uuid: "address"}, observations: []});
    return subject;
};

const contextFor = () => {
    const page = {displayOrder: 1, filterElements: () => [{uuid: "fe"}]};
    const services = new Map([
        [DraftSubjectService, {
            findByUUID: () => ({constructIndividual: draftSubject}),
            getGroupAffiliations: jest.fn(() => ({available: [{concept: chosen.concept, group: {uuid: "village"}, groupRole: {uuid: "role"}, membershipStartDate: new Date()}], unavailableConcepts: []})),
            saveDraftSubject: jest.fn()
        }],
        [FormMappingService, {findRegistrationForm: () => ({numberOfPages: 1, nonVoidedFormElementGroups: () => [page]})}],
        [OrganisationConfigService, {getCustomRegistrationLocationsForSubjectType: () => undefined, isAbhaEnabled: () => false}],
        [DraftConfigService, {isDraftEnabled: () => true, shouldSaveDraft: () => true}],
        [RuleEvaluationService, {getFormElementsStatuses: () => []}],
        [IndividualService, {findByUUID: () => null}],
    ]);
    const noop = {populateIdentifiers: jest.fn(), populateGroups: jest.fn()};
    return {get: (serviceClass) => services.get(serviceClass) || noop};
};

[
    {name: "subject", actions: SubjectRegisterActions, key: "subject", ids: {subjectUUID: "s1"}},
    {name: "person", actions: PersonRegisterActions, key: "individual", ids: {individualUUID: "s1"}}
].forEach(({name, actions, key, ids}) => describe(`Groups chosen in a ${name} registration form`, () => {
    beforeEach(() => {
        jest.spyOn(SubjectRegistrationState, "createOnLoad").mockImplementation((...args) => ({subject: args[0], household: {}, groupAffiliation: args[9]}));
        jest.spyOn(QuickFormEditingActions, "moveToPage").mockImplementation((state) => state);
        jest.spyOn(QuickFormEditingActions, "moveToPageAsync").mockImplementation(() => {});
    });
    afterEach(() => jest.restoreAllMocks());

    const workLists = {getCurrentWorkItem: () => ({parameters: {}}), setFirstWorkListAsCurrent: () => {}};
    const load = (context, isDraftEntity) => actions.onLoad({genders: []}, {...ids, isDraftEntity, workLists}, context);

    it("are restored when a draft is opened", () => {
        const {groupSubjectObservations} = load(contextFor(), true).groupAffiliation;
        expect(groupSubjectObservations.map(({groupSubject}) => groupSubject.groupSubject.uuid)).toEqual(["village"]);
    });

    it("are saved in the draft on Next", async () => {
        const context = contextFor();
        const state = {saveDrafts: true, hasValidationError: false, wizard: {isLastPage: () => false}, [key]: draftSubject(), household: {}, groupAffiliation: {groupSubjectObservations: [chosen]},
            clone() { return this; }, handleNext() { return this; }, handleNextAsync: () => Promise.resolve()};
        await new Promise((onCompletion) => {
            actions.onNext(state, {onCompletion}, context);
            if (key === "subject") onCompletion();
        });
        const [draft] = context.get(DraftSubjectService).saveDraftSubject.mock.calls[0];
        expect(draft.getGroupAffiliations()).toMatchObject([{groupSubjectUUID: "village"}]);
    });

    it("are saved in the draft when the app goes to the background", () => {
        const context = contextFor();
        actions.onAppBackground({saveDrafts: true, wizard: {}, [key]: draftSubject(), household: {}, groupAffiliation: {groupSubjectObservations: [chosen]}}, {}, context);
        const [draft] = context.get(DraftSubjectService).saveDraftSubject.mock.calls[0];
        expect(draft.getGroupAffiliations()).toMatchObject([{groupSubjectUUID: "village"}]);
    });
}));
