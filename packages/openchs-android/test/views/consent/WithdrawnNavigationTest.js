/**
 * avni-client#2288: every screen that adds or changes a withdrawn person's data refuses on open, with the withdrawn
 * banner's sentence as a toast, and opens nothing. A person whose consent is given gets today's screens.
 *
 * Run: npx jest --selectProjects unit --testPathPattern WithdrawnNavigationTest
 */
jest.mock("react-native-share", () => ({__esModule: true, default: {open: jest.fn()}}));
jest.mock("react-native-html-to-pdf", () => ({__esModule: true, default: {convert: jest.fn()}}));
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
jest.mock("../../../src/views/program/ProgramEnrolmentView", () => { const View = () => null; View.canLoad = () => true; return {__esModule: true, default: View}; });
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
        bookmark: () => chain,
        to: (view, isTyped) => { transitions.push({to: view, params: lastWith, isTyped}); lastWith = null; return chain; },
        resetStack: (popped, routes) => { transitions.push({resetStack: routes || []}); return chain; },
    };
    return {__esModule: true, default: {from: () => chain, createRoute: (view, params, isTyped) => ({view, params, queryParams: params, isTyped}), transitions}};
});


import {Alert, ToastAndroid} from "react-native";
import {ConsentStatus, Individual, SubjectType, WorkItem, WorkList, WorkLists} from "avni-models";
import TypedTransition from "../../../src/framework/routing/TypedTransition";
import CHSNavigator from "../../../src/utility/CHSNavigator";
import EntityService from "../../../src/service/EntityService";
import FormMappingService from "../../../src/service/FormMappingService";
import IdentifierAssignmentService from "../../../src/service/IdentifierAssignmentService";
import ProgramEnrolmentService from "../../../src/service/ProgramEnrolmentService";
import CalendarService from "../../../src/service/CalendarService";
import SubjectDashboardProfileTab from "../../../src/views/individual/SubjectDashboardProfileTab";
import SubjectDashboardProgramsTab from "../../../src/views/program/SubjectDashboardProgramsTab";
import IndividualService from "../../../src/service/IndividualService";
import ProgramService from "../../../src/service/program/ProgramService";
import EncounterService from "../../../src/service/EncounterService";
import ProgramEncounterService from "../../../src/service/program/ProgramEncounterService";
import FormShareService from "../../../src/service/FormShareService";

const MESSAGE = "consentBannerWithdrawn";
const WITHDRAWN = ConsentStatus.statuses.Withdrawn;
const GIVEN = ConsentStatus.statuses.Given;

const personType = () => {
    const st = SubjectType.create("Person", false, false, SubjectType.types.Person);
    st.uuid = "st";
    return st;
};
const person = {uuid: "p1", nameString: "Asha Devi", subjectType: personType()};
const group = {uuid: "g1", nameString: "Devi household", subjectType: personType()};
const enrolment = {uuid: "e1", individual: person, program: {name: "Mother"}};

// A view whose context answers for the people in `statuses` (uuid → status); anyone else is not on the phone.
const fakeView = (statuses) => {
    const people = {[person.uuid]: person, [group.uuid]: group};
    const consentService = {
        findByUUID: jest.fn((uuid) => (uuid in statuses ? people[uuid] : null)),
        statusFor: jest.fn((p) => ({status: statuses[p.uuid], current: {withdrawalDate: new Date("2026-12-20")}})),
        canRegister: () => ({allowed: true}),
        isConsentRequired: () => false,
    };
    const services = new Map([
        ["consentService", consentService],
        ["messageService", {getI18n: () => ({t: (key) => key})}],
        [EntityService, {findByKey: () => personType()}],
        [FormMappingService, {findRegistrationForm: () => ({})}],
        [IdentifierAssignmentService, {haveEnoughIdentifiers: () => true}],
        [ProgramEnrolmentService, {findByUUID: jest.fn(() => enrolment), existsByUuid: () => true}],
        [CalendarService, {dayStatusFor: () => null}],
    ]);
    return {context: {getService: (k) => services.get(k)}, consentService, handleError: jest.fn(), I18n: {t: (k) => k}};
};
const withdrawnView = () => fakeView({[person.uuid]: WITHDRAWN, [group.uuid]: WITHDRAWN});
const givenView = () => fakeView({[person.uuid]: GIVEN, [group.uuid]: GIVEN});

const editRegistrationWorkLists = () => new WorkLists(new WorkList("Person",
    [new WorkItem("w1", WorkItem.type.REGISTRATION, {uuid: person.uuid, subjectTypeName: "Person"})]));
const programEncounter = () => ({uuid: "pe1", programEnrolment: enrolment, isCancelled: () => false});
const encounter = () => ({uuid: "en1", individual: person, isCancelled: () => false});
const checklistItem = () => ({uuid: "ci1", checklist: {programEnrolment: enrolment}});

// Every leaf that opens a screen to add or change a person's data.
const LEAVES = {
    navigateToProgramEnrolmentView: (view) => CHSNavigator.navigateToProgramEnrolmentView(view, enrolment, null),
    navigateToExitProgram: (view) => CHSNavigator.navigateToExitProgram(view, enrolment, null),
    navigateToStartEncounterPage: (view) => CHSNavigator.navigateToStartEncounterPage(view, enrolment.uuid, []),
    navigateToProgramEncounterView: (view) => CHSNavigator.navigateToProgramEncounterView(view, programEncounter()),
    navigateToChecklistItemView: (view) => CHSNavigator.navigateToChecklistItemView(view, checklistItem()),
    navigateToProgramEncounterCancelView: (view) => CHSNavigator.navigateToProgramEncounterCancelView(view, programEncounter()),
    navigateToRegisterView: (view) => CHSNavigator.navigateToRegisterView(view, {workLists: editRegistrationWorkLists()}),
    navigateToIndividualEncounterLandingView: (view) => CHSNavigator.navigateToIndividualEncounterLandingView(view, person.uuid, encounter()),
    navigateToAddRelativeView: (view) => CHSNavigator.navigateToAddRelativeView(view, person),
    navigateToAddMemberView: (view) => CHSNavigator.navigateToAddMemberView(view, group),
    navigateToMarkAttendance: (view) => CHSNavigator.navigateToMarkAttendance(view, group, {uuid: "at1"}, new Date()),
};

beforeEach(() => {
    TypedTransition.transitions.splice(0);
    jest.spyOn(ToastAndroid, "show").mockImplementation(() => {});
});
afterEach(() => ToastAndroid.show.mockRestore());

const refused = () => {
    expect(TypedTransition.transitions).toEqual([]);
    expect(ToastAndroid.show).toHaveBeenCalledWith(MESSAGE, ToastAndroid.LONG);
};
const opened = () => {
    expect(TypedTransition.transitions.length).toBeGreaterThan(0);
    expect(ToastAndroid.show).not.toHaveBeenCalled();
};

describe("screens that add or change a person's data", () => {
    Object.entries(LEAVES).forEach(([leaf, open]) => {
        it(`${leaf} refuses a withdrawn person and opens nothing`, () => {
            open(withdrawnView());
            refused();
        });

        it(`${leaf} opens as today for a person whose consent is given`, () => {
            open(givenView());
            opened();
        });
    });

    it("a new registration is not checked", () => {
        const view = withdrawnView();
        CHSNavigator.navigateToRegisterView(view, {workLists: new WorkLists(new WorkList("Person").withRegistration("Person"))});
        expect(view.consentService.findByUUID).not.toHaveBeenCalled();
        opened();
    });

    it("proceedEncounter on a planned visit of a withdrawn person opens nothing", () => {
        const planned = {...programEncounter(), cloneForEdit() { return {...this}; }};
        CHSNavigator.proceedEncounter(planned, enrolment, null, withdrawnView());
        refused();
    });

    it("the attendance sheet still opens for a withdrawn group, to see what was recorded", () => {
        CHSNavigator.navigateToMarkAttendance(withdrawnView(), group, null, new Date());
        opened();
    });

    it("the checklist itself still opens for a withdrawn person, to be viewed", () => {
        CHSNavigator.navigateToChecklistView(withdrawnView(), enrolment.uuid);
        opened();
    });
});

describe("editing or removing a household member", () => {
    const membership = {uuid: "gs1", groupSubject: group, memberSubject: person};
    const tab = (statuses) => {
        const {context} = fakeView(statuses);
        return Object.assign(Object.create(SubjectDashboardProfileTab.prototype), {context});
    };

    ["onMemberEdit", "onMemberRemove"].forEach((handler) => {
        it(`${handler} refuses when the group withdrew`, () => {
            SubjectDashboardProfileTab.prototype[handler].call(tab({[group.uuid]: WITHDRAWN, [person.uuid]: GIVEN}), membership);
            refused();
        });

        it(`${handler} refuses when the member withdrew`, () => {
            SubjectDashboardProfileTab.prototype[handler].call(tab({[group.uuid]: GIVEN, [person.uuid]: WITHDRAWN}), membership);
            refused();
        });

        it(`${handler} opens when both have consent`, () => {
            SubjectDashboardProfileTab.prototype[handler].call(tab({[group.uuid]: GIVEN, [person.uuid]: GIVEN}), membership);
            opened();
        });
    });
});

describe("a chain of forms after a save (#2288)", () => {
    const servicesWith = (view) => {
        const extra = new Map([
            [IndividualService, {findByUUID: (uuid) => (uuid === person.uuid ? Object.assign(Individual.createEmptyInstance(), {uuid}) : null)}],
            [ProgramService, {allPrograms: () => [{uuid: "prog", name: "Mother"}]}],
            [ProgramEnrolmentService, {findByUUID: () => enrolment, existsByUuid: () => true}],
            [EncounterService, {findDueEncounter: () => null}],
            [ProgramEncounterService, {findDueEncounter: () => null}],
            [FormShareService, {shareSubjectForm: jest.fn()}],
        ]);
        const base = view.context.getService;
        view.context = {getService: (k) => (extra.has(k) ? extra.get(k) : base(k))};
        return view;
    };
    const chainOf = (type, parameters) => {
        const next = new WorkItem("next", type, parameters);
        return {
            currentWorkItem: new WorkItem("now", WorkItem.type.REGISTRATION, {subjectTypeName: "Person"}),
            workLists: {},
            moveToNextWorkItem: () => next,
            peekNextWorkItem: () => null,
        };
    };
    const runChain = (view, state) => CHSNavigator.performNextWorkItemFromRecommendationsView(view, state, view.context);
    const stoppedAndPoppedBack = () => {
        expect(TypedTransition.transitions).toEqual([{resetStack: []}]);
        expect(ToastAndroid.show).toHaveBeenCalledWith(MESSAGE, ToastAndroid.LONG);
    };

    it("a chain's next enrolment for a withdrawn person stops and pops back", () => {
        runChain(servicesWith(withdrawnView()), chainOf(WorkItem.type.PROGRAM_ENROLMENT, {subjectUUID: person.uuid, programName: "Mother"}));
        stoppedAndPoppedBack();
    });

    it("a chain's next enrolment for a person whose consent is given opens the enrolment", () => {
        runChain(servicesWith(givenView()), chainOf(WorkItem.type.PROGRAM_ENROLMENT, {subjectUUID: person.uuid, programName: "Mother"}));
        expect(TypedTransition.transitions[0].resetStack.length).toBe(2);
        expect(ToastAndroid.show).not.toHaveBeenCalled();
    });

    it("a chain's next visit for a withdrawn household member stops", () => {
        runChain(servicesWith(withdrawnView()), chainOf(WorkItem.type.ENCOUNTER, {subjectUUID: person.uuid, encounterType: "Home visit"}));
        stoppedAndPoppedBack();
    });

    it("a programme visit a rule queued with no person named is refused through its enrolment", () => {
        runChain(servicesWith(withdrawnView()), chainOf(WorkItem.type.PROGRAM_ENCOUNTER, {programEnrolmentUUID: enrolment.uuid, encounterType: "ANC"}));
        stoppedAndPoppedBack();
    });

    it("a chain's edit of a withdrawn person's registration stops", () => {
        runChain(servicesWith(withdrawnView()), chainOf(WorkItem.type.REGISTRATION, {uuid: person.uuid, subjectTypeName: "Person"}));
        stoppedAndPoppedBack();
    });

    it("a SHARE item still runs", () => {
        const view = servicesWith(withdrawnView());
        runChain(view, chainOf(WorkItem.type.SHARE, {subjectUUID: person.uuid, format: "pdf"}));
        expect(TypedTransition.transitions).toEqual([{resetStack: []}]);
        expect(ToastAndroid.show).not.toHaveBeenCalled();
        expect(view.consentService.findByUUID).not.toHaveBeenCalled();
    });
});

describe("undo exit (#2288)", () => {
    const tab = (statuses) => {
        const {context} = fakeView(statuses);
        const base = context.getService;
        context.getService = (k) => (k === ProgramEnrolmentService ? {getAllNonExitedEnrolmentsForSubject: () => []} : base(k));
        const view = Object.assign(Object.create(SubjectDashboardProgramsTab.prototype), {context, dispatchAction: jest.fn()});
        Object.defineProperty(view, "state", {value: {enrolment: {...enrolment, program: {uuid: "prog", displayName: "Mother", allowMultipleEnrolments: false}}}});
        Object.defineProperty(view, "I18n", {value: {t: (k) => k}});
        return view;
    };
    beforeEach(() => jest.spyOn(Alert, "alert").mockImplementation(() => {}));
    afterEach(() => Alert.alert.mockRestore());

    it("undo exit on a withdrawn person shows the refusal and saves nothing", () => {
        const view = tab({[person.uuid]: WITHDRAWN});
        SubjectDashboardProgramsTab.prototype.joinProgram.call(view);
        expect(ToastAndroid.show).toHaveBeenCalledWith(MESSAGE, ToastAndroid.LONG);
        expect(Alert.alert).not.toHaveBeenCalled();
        expect(view.dispatchAction).not.toHaveBeenCalled();
    });

    it("undo exit asks as today for a person whose consent is given", () => {
        SubjectDashboardProgramsTab.prototype.joinProgram.call(tab({[person.uuid]: GIVEN}));
        expect(Alert.alert).toHaveBeenCalled();
        expect(ToastAndroid.show).not.toHaveBeenCalled();
    });
});
