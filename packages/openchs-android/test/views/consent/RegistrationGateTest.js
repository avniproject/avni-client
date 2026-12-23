/**
 * avni-client#2278: every way into a new registration on a subject type with consent on asks for a sync until
 * the live notice is on the phone. Edits never ask. With consent off, registration opens as today.
 *
 * Run: npx jest --selectProjects unit --testPathPattern RegistrationGateTest
 */
jest.mock("../../../src/utility/bugsnag", () => ({__esModule: true, default: {notify: jest.fn()}}));
jest.mock("../../../src/utility/Analytics", () => ({logEvent: jest.fn(), firebaseEvents: {}}));
jest.mock("../../../src/utility/SubjectDashboardRoute", () => ({__esModule: true, default: {}}));
jest.mock("react-native-background-timer", () => ({__esModule: true, default: {}}));
jest.mock("@react-native-clipboard/clipboard", () => ({__esModule: true, default: {setString: jest.fn()}}));
jest.mock("react-native-zip-archive", () => ({zip: jest.fn(), unzip: jest.fn(), subscribe: jest.fn(() => ({remove: jest.fn()}))}));
jest.mock("react-native-randombytes", () => ({randomBytes: (n, cb) => { const b = new Uint8Array(n || 16); if (cb) cb(null, b); return b; }}));
jest.mock("react-native-keychain", () => ({getGenericPassword: jest.fn(async () => false), setGenericPassword: jest.fn(async () => {}), resetGenericPassword: jest.fn(async () => {})}));
jest.mock("react-native-file-viewer", () => ({__esModule: true, default: {open: jest.fn()}}));
jest.mock("../../../src/views/form/formElement/SingleSelectMediaFormElement", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/form/formElement/MediaFormElement", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/service/FormShareService", () => ({__esModule: true, default: class {}}));
jest.mock("../../../src/reducer", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/views/program/ProgramEnrolmentView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/program/ProgramExitView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/program/ProgramEncounterView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/individual/IndividualEncounterView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/conclusion/SystemRecommendationView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/program/ChecklistView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/program/NewVisitPageView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/LoginView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/LandingView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/MenuView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/ForgotPasswordView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/SetPasswordView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/ResetForgottenPasswordView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/ChangePasswordView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/program/ProgramEncounterCancelView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/individual/IndividualAddRelativeView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/familyfolder/FamilyDashboardView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/program/ChecklistItemView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/videos/VideoPlayerView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/individual/PersonRegisterFormView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/filter/FiltersView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/BeneficiaryIdentificationPage", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/program/GenericDashboardView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/groupSubject/AddNewMemberView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/common/PhoneNumberVerificationView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/approval/ApprovalDetailsView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/groupSubject/RemoveMemberView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/program/ManualProgramEligibilityView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/subject/SubjectRegisterFormView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/attendance/AttendanceSheetView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/attendance/RosterView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/attendance/DidntHappenPickerView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/common/AppHeader", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/common/IndividualProfile", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/form/FormElementGroup", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/form/formElement/GeolocationFormElement", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/SyncComponent", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/common/IndividualDetailsCard", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/common/SubjectTypeIcon", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/common/CHSContainer", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/common/CHSContent", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/framework/routing/TypedTransition", () => {
    const transitions = [];
    let lastWith = null;
    const chain = {
        with: (params) => { lastWith = params; return chain; },
        to: (view, isTyped) => { transitions.push({to: view, params: lastWith, isTyped}); lastWith = null; return chain; },
        resetStack: (popped, routes) => { transitions.push({resetStack: routes || []}); return chain; },
    };
    return {__esModule: true, default: {from: () => chain, createRoute: (view, params, isTyped) => ({view, params, queryParams: params, isTyped}), transitions}};
});

import {SubjectType, WorkItem, WorkList, WorkLists} from "avni-models";
import TypedTransition from "../../../src/framework/routing/TypedTransition";
import CHSNavigator from "../../../src/utility/CHSNavigator";
import SubjectRegisterView from "../../../src/views/subject/SubjectRegisterView";
import PersonRegisterView from "../../../src/views/individual/PersonRegisterView";
import RegisterView from "../../../src/views/RegisterView";
import WorkListState from "../../../src/state/WorkListState";
import EntityService from "../../../src/service/EntityService";
import FormMappingService from "../../../src/service/FormMappingService";
import IdentifierAssignmentService from "../../../src/service/IdentifierAssignmentService";
import {allowsNewRegistration, CONSENT_NOTICE_NOT_SYNCED} from "../../../src/service/consent/RegistrationGate";
import en from "../../../translations/en.json";
import DraftSubjectService from "../../../src/service/draft/DraftSubjectService";

const subjectType = (type = SubjectType.types.Person) => {
    const st = SubjectType.create(type === SubjectType.types.Person ? "Person" : "Household", false, false, type);
    st.uuid = "st";
    return st;
};

const fakeView = ({allowed, st = subjectType(), required = false, resumes = null}) => {
    const consentService = {
        canRegister: jest.fn(() => (allowed ? {allowed: true} : {allowed: false, reason: "needsSync"})),
        isConsentRequired: jest.fn(() => required),
        consentDraftForResume: jest.fn(() => resumes),
        discardDraftEvidence: jest.fn(() => Promise.resolve()),
        // An edit asks whether the person withdrew consent (#2288); no one here is on the phone.
        findByUUID: jest.fn(() => null),
    };
    const draftSubjectService = {findByUUID: jest.fn((uuid) => ({uuid, getConsentDraft: () => null}))};
    const identifierAssignmentService = {haveEnoughIdentifiers: jest.fn(() => true)};
    const services = new Map([
        ["consentService", consentService],
        [EntityService, {findByKey: () => st}],
        [FormMappingService, {findRegistrationForm: () => ({})}],
        [IdentifierAssignmentService, identifierAssignmentService],
        [DraftSubjectService, draftSubjectService],
    ]);
    const context = {getService: (k) => services.get(k)};
    return {context, consentService, identifierAssignmentService, handleError: jest.fn(), I18n: {t: (k) => k}};
};
const refusedWithSync = (view) => expect(view.handleError).toHaveBeenCalledWith({syncRequiredError: "consentNoticeNotSynced"});

beforeEach(() => TypedTransition.transitions.splice(0));

describe("the registration gate", () => {
    it("lets a registration through when consent allows it, and refuses with the sync message otherwise", () => {
        const open = fakeView({allowed: true});
        expect(allowsNewRegistration(subjectType(), open.context, open)).toBe(true);
        expect(open.handleError).not.toHaveBeenCalled();
        const closed = fakeView({allowed: false});
        expect(allowsNewRegistration(subjectType(), closed.context, closed)).toBe(false);
        refusedWithSync(closed);
    });
});

describe("the sync message", () => {
    it("has English text telling the user to sync", () => {
        expect(en.translations[CONSENT_NOTICE_NOT_SYNCED]).toMatch(/Sync/);
    });
});

describe("every way into a new registration reaches the gate", () => {
    it("the Register tab and add-member start (subject)", () => {
        const view = fakeView({allowed: false});
        expect(SubjectRegisterView.canLoad({subjectTypeName: "Person"}, view)).toBe(false);
        refusedWithSync(view);
        expect(view.identifierAssignmentService.haveEnoughIdentifiers).not.toHaveBeenCalled();
    });

    it("the Register tab and add-member start (person)", () => {
        const view = fakeView({allowed: false});
        expect(PersonRegisterView.canLoad({subjectTypeName: "Person"}, view)).toBe(false);
        refusedWithSync(view);
    });

    it("opening a draft registration", () => {
        const view = fakeView({allowed: false});
        RegisterView.prototype.openDraft.call(view, {uuid: "d1", subjectType: subjectType()});
        refusedWithSync(view);
        expect(TypedTransition.transitions).toEqual([]);
    });

    it("a registration queued after a save (register another, or by a rule)", () => {
        const view = fakeView({allowed: false});
        const workLists = new WorkLists(new WorkList("w", [
            new WorkItem("1", WorkItem.type.REGISTRATION, {subjectTypeName: "Person"}),
            new WorkItem("2", WorkItem.type.REGISTRATION, {subjectTypeName: "Person"}),
        ]));
        CHSNavigator.performNextWorkItemFromRecommendationsView(view, new WorkListState(workLists, () => ({})), view.context);
        refusedWithSync(view);
        expect(TypedTransition.transitions).toEqual([{resetStack: []}]);
    });
});

describe("the gate stays out of the way", () => {
    it("editing a saved person never asks (profile, dashboard card, approval, add-member last page)", () => {
        const view = fakeView({allowed: false});
        expect(SubjectRegisterView.canLoad({uuid: "p1", subjectTypeName: "Person"}, view)).toBe(true);
        expect(view.consentService.canRegister).not.toHaveBeenCalled();
    });

    it("with consent off, registration opens as today and the identifier check still runs", () => {
        const view = fakeView({allowed: true});
        expect(SubjectRegisterView.canLoad({subjectTypeName: "Person"}, view)).toBe(true);
        expect(view.identifierAssignmentService.haveEnoughIdentifiers).toHaveBeenCalled();
    });

    it("once the notice has synced, every way in proceeds", () => {
        const view = fakeView({allowed: true});
        expect(PersonRegisterView.canLoad({subjectTypeName: "Person"}, view)).toBe(true);
        RegisterView.prototype.openDraft.call(view, {uuid: "d1", subjectType: subjectType()});
        expect(TypedTransition.transitions.map((t) => t.to)).toEqual([PersonRegisterView]);
        TypedTransition.transitions.splice(0);
        const workLists = new WorkLists(new WorkList("w", [
            new WorkItem("1", WorkItem.type.REGISTRATION, {subjectTypeName: "Person"}),
            new WorkItem("2", WorkItem.type.REGISTRATION, {subjectTypeName: "Person"}),
        ]));
        CHSNavigator.performNextWorkItemFromRecommendationsView(view, new WorkListState(workLists, () => ({})), view.context);
        expect(TypedTransition.transitions[0].resetStack[0].view).toBe(PersonRegisterView);
        expect(view.handleError).not.toHaveBeenCalled();
    });
});

describe("on a subject type with consent on, every new registration opens the notice first (#2285)", () => {
    const CONSENT_NOTICE = "/consentNotice";
    const pushedNotice = () => {
        const t = TypedTransition.transitions.find((x) => x.to && x.to.path() === CONSENT_NOTICE);
        expect(t).toBeDefined();
        expect(t.isTyped).toBe(true);
        return t.params;
    };
    const registration = (params = {subjectTypeName: "Person"}) => new WorkLists(new WorkList("w", [new WorkItem("1", WorkItem.type.REGISTRATION, params)]));
    const noRegisterViewOpened = () => expect(TypedTransition.transitions.map((t) => t.to)).not.toEqual(expect.arrayContaining([PersonRegisterView]));

    it("from the Register tab", () => {
        const view = fakeView({allowed: true, required: true});
        const workLists = registration();
        CHSNavigator.navigateToRegisterView(view, {workLists, taskUuid: "t-1"});
        const params = pushedNotice();
        expect(params).toMatchObject({mode: "registration", subjectTypeUUID: "st"});
        expect(params.registerParams).toMatchObject({editing: false, workLists, taskUuid: "t-1"});
        noRegisterViewOpened();
    });

    it("from a household's add member, keeping the household", () => {
        const view = fakeView({allowed: true, required: true});
        const workLists = new WorkLists(new WorkList("w", [new WorkItem("1", WorkItem.type.ADD_MEMBER, {subjectTypeName: "Person", groupSubjectUUID: "h-1"})]));
        CHSNavigator.navigateToRegisterView(view, {workLists, groupSubjectUUID: "h-1"});
        expect(pushedNotice().registerParams).toMatchObject({groupSubjectUUID: "h-1", workLists});
    });

    it("from register-and-enrol, with the same work list carried", () => {
        const view = fakeView({allowed: true, required: true});
        const workLists = new WorkLists(new WorkList("Enrolment").withRegistration("Person").withEnrolment("Mother"));
        CHSNavigator.navigateToRegisterView(view, {workLists});
        expect(pushedNotice().registerParams.workLists).toBe(workLists);
    });

    it("a registration a rule queues, or register another, keeps its saved message", () => {
        const view = fakeView({allowed: true, required: true});
        const workLists = new WorkLists(new WorkList("w", [
            new WorkItem("1", WorkItem.type.REGISTRATION, {subjectTypeName: "Person"}),
            new WorkItem("2", WorkItem.type.REGISTRATION, {subjectTypeName: "Person"}),
        ]));
        CHSNavigator.performNextWorkItemFromRecommendationsView(view, new WorkListState(workLists, () => ({})), view.context);
        const [route] = TypedTransition.transitions[0].resetStack;
        expect(route.view.path()).toBe(CONSENT_NOTICE);
        expect(route.isTyped).toBe(true);
        expect(route.params.registerParams).toMatchObject({editing: false, workLists, message: "registrationSavedMsg"});
    });

    it("with consent off, the registration opens as today", () => {
        const view = fakeView({allowed: true, required: false});
        CHSNavigator.navigateToRegisterView(view, {workLists: registration()});
        expect(TypedTransition.transitions.map((t) => t.to)).toEqual([PersonRegisterView]);
    });

    it("a household type, which cannot have consent on, opens as today", () => {
        const view = fakeView({allowed: true, required: false, st: subjectType(SubjectType.types.Household)});
        CHSNavigator.navigateToRegisterView(view, {workLists: registration({subjectTypeName: "Household"})});
        expect(TypedTransition.transitions.map((t) => t.to)).toEqual([SubjectRegisterView]);
    });

    it("an edit never opens the notice", () => {
        const view = fakeView({allowed: true, required: true});
        CHSNavigator.navigateToRegisterView(view, {workLists: registration({subjectTypeName: "Person", uuid: "p-1"})});
        expect(TypedTransition.transitions.map((t) => t.to)).toEqual([PersonRegisterView]);
        expect(view.consentService.isConsentRequired).not.toHaveBeenCalled();
    });

    it("a draft whose consent can be resumed opens the registration", () => {
        const view = fakeView({allowed: true, required: true, resumes: {publishedNoticeUuid: "n-1"}});
        RegisterView.prototype.openDraft.call(view, {uuid: "d1", subjectType: subjectType()});
        expect(TypedTransition.transitions.map((t) => t.to)).toEqual([PersonRegisterView]);
    });

    it("a draft whose consent cannot be resumed opens the notice, carrying the draft", () => {
        const view = fakeView({allowed: true, required: true, resumes: null});
        RegisterView.prototype.openDraft.call(view, {uuid: "d1", subjectType: subjectType()});
        expect(pushedNotice().registerParams).toMatchObject({isDraftEntity: true, subjectUUID: "d1", individualUUID: "d1"});
        noRegisterViewOpened();
    });

    it("a draft whose consent is taken again loses the old consent's files", () => {
        const view = fakeView({allowed: true, required: true, resumes: null});
        RegisterView.prototype.openDraft.call(view, {uuid: "d1", subjectType: subjectType()});
        expect(view.consentService.discardDraftEvidence).toHaveBeenCalledWith(expect.objectContaining({uuid: "d1"}));
    });

    it("a draft whose consent is resumed keeps its files", () => {
        const view = fakeView({allowed: true, required: true, resumes: {publishedNoticeUuid: "n-1"}});
        RegisterView.prototype.openDraft.call(view, {uuid: "d1", subjectType: subjectType()});
        expect(view.consentService.discardDraftEvidence).not.toHaveBeenCalled();
    });

    it("the sync gate still comes first", () => {
        const view = fakeView({allowed: false, required: true});
        CHSNavigator.navigateToRegisterView(view, {workLists: registration()});
        refusedWithSync(view);
        expect(TypedTransition.transitions).toEqual([]);
    });
});

describe("Change consent from the registration (#2285)", () => {
    it("opens who consents in change mode, with the consent and the person being registered", () => {
        const individual = {uuid: "p-1", subjectType: subjectType()};
        const consentDraft = {signer: "SELF"};
        PersonRegisterView.prototype.onChangeConsent.call({state: {individual, consentDraft}});
        const [t] = TypedTransition.transitions;
        expect(t.to.path()).toBe("/consentSigner");
        expect(t.isTyped).toBe(true);
        expect(t.params).toEqual({mode: "change", subjectType: individual.subjectType, individual, consentDraft});
    });
});
