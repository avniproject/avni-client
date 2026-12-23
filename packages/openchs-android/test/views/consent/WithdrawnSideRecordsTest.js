/**
 * avni-client#2288: the routes that save a person's data without a form of their own. Location, comments, the
 * eligibility check, manual eligibility, marking attendance for a group and a task's form are refused for a person
 * who withdrew consent, and work as today for anyone else. A group's eligibility check skips its withdrawn members.
 * A task's status can still be changed, and a relative can still be deleted.
 *
 * Run: npx jest --selectProjects unit --testPathPattern WithdrawnSideRecordsTest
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
jest.mock("../../../src/reducer", () => ({__esModule: true, default: {reducerKeys: {}}}));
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
jest.mock("../../../src/views/attendance/RosterView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/attendance/DidntHappenPickerView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/common/AppHeader", () => ({__esModule: true, default: () => null}));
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


jest.mock("../../../src/utility/DeviceLocation", () => ({__esModule: true, default: {getPosition: jest.fn()}}));

import {Alert, ToastAndroid} from "react-native";
import {Comment, ConsentStatus} from "avni-models";
import TypedTransition from "../../../src/framework/routing/TypedTransition";
import {CommentActionNames, CommentActionMap} from "../../../src/action/comment/CommentActions";
import CommentService from "../../../src/service/comment/CommentService";
import {IndividualRegistrationDetailsActions} from "../../../src/action/individual/IndividualRegistrationDetailsActions";
import IndividualProfile from "../../../src/views/common/IndividualProfile";
import SubjectProgramEligibilityWidget from "../../../src/views/individual/SubjectProgramEligibilityWidget";
import SubjectDashboardProfileTab from "../../../src/views/individual/SubjectDashboardProfileTab";
import AttendanceSheetView from "../../../src/views/attendance/AttendanceSheetView";
import TaskStatusPicker from "../../../src/views/task/TaskStatusPicker";
import DeviceLocation from "../../../src/utility/DeviceLocation";

const MESSAGE = "consentBannerWithdrawn";
const WITHDRAWN = ConsentStatus.statuses.Withdrawn;
const GIVEN = ConsentStatus.statuses.Given;
const person = {uuid: "p1", nameString: "Asha Devi"};
const member = {uuid: "m1", nameString: "Ravi Devi"};
const people = {[person.uuid]: person, [member.uuid]: member};

// The services, by name, for people with the given statuses (uuid → status); anyone else is not on the phone.
const servicesFor = (statuses, extra = {}) => {
    const consentService = {
        findByUUID: jest.fn((uuid) => (uuid in statuses ? people[uuid] : null)),
        statusFor: jest.fn((p) => ({status: statuses[p.uuid], current: {withdrawalDate: new Date("2026-12-20")}})),
    };
    const services = new Map([["consentService", consentService], ["messageService", {getI18n: () => ({t: (key) => key})}], ...Object.entries(extra)]);
    return {getService: (k) => services.get(k), get: (k) => services.get(k), consentService};
};
// An instance of a screen with only the context the handler reads.
const screen = (ViewClass, statuses, props = {}, fields = {}) => {
    const context = servicesFor(statuses);
    const view = Object.create(ViewClass.prototype);
    Object.defineProperty(view, "context", {value: context, writable: true});
    Object.defineProperty(view, "props", {value: props, writable: true});
    Object.defineProperty(view, "I18n", {value: {t: (k) => k}});
    view.dispatchAction = jest.fn();
    return Object.assign(view, fields);
};
const toastShown = () => expect(ToastAndroid.show).toHaveBeenCalledWith(MESSAGE, ToastAndroid.LONG);

beforeEach(() => {
    TypedTransition.transitions.splice(0);
    jest.spyOn(ToastAndroid, "show").mockImplementation(() => {});
    jest.spyOn(Alert, "alert").mockImplementation(() => {});
    DeviceLocation.getPosition.mockClear();
});
afterEach(() => {
    ToastAndroid.show.mockRestore();
    Alert.alert.mockRestore();
});

describe("saving a person's location", () => {
    const profile = (status) => {
        const view = new IndividualProfile({individual: person, displayOnly: true}, servicesFor({[person.uuid]: status}));
        view.dispatchAction = jest.fn();
        return view;
    };

    it("is refused for a withdrawn person before the location is read", () => {
        const view = profile(WITHDRAWN);
        view.captureLocation();
        toastShown();
        expect(view.dispatchAction).not.toHaveBeenCalled();
    });

    it("starts as today for a person whose consent is given", () => {
        const view = profile(GIVEN);
        view.captureLocation();
        expect(view.dispatchAction).toHaveBeenCalled();
        expect(ToastAndroid.show).not.toHaveBeenCalled();
    });
});

describe("adding a comment", () => {
    const onSend = CommentActionMap.get(CommentActionNames.ON_SEND);
    const state = () => {
        const comment = Comment.createEmptyInstance();
        comment.text = "Visited";
        return {subject: person, comment, userInfo: {getDisplayUsername: () => "fw", username: "fw"}};
    };

    it("saves nothing for a withdrawn person and keeps what was typed", () => {
        const commentService = {saveOrUpdate: jest.fn()};
        const context = servicesFor({[person.uuid]: WITHDRAWN}, {[CommentService]: commentService});
        const before = state();
        const after = onSend(before, {}, {get: (k) => (k === CommentService ? commentService : context.get(k))});
        toastShown();
        expect(commentService.saveOrUpdate).not.toHaveBeenCalled();
        expect(after.comment.text).toBe("Visited");
    });
});

describe("the eligibility check", () => {
    it("is refused for a withdrawn person, and no rule runs", async () => {
        const onPress = jest.fn();
        const view = screen(SubjectProgramEligibilityWidget, {[person.uuid]: WITHDRAWN}, {subject: person, onSubjectProgramEligibilityPress: onPress, onDisplayIndicatorToggle: jest.fn()});
        await view.onSubjectProgramEligibility();
        toastShown();
        expect(onPress).not.toHaveBeenCalled();
    });

    it("manual eligibility is refused for a withdrawn person", () => {
        const view = screen(SubjectProgramEligibilityWidget, {[person.uuid]: WITHDRAWN}, {subject: person});
        view.onManualEligibilityCheck(person, {uuid: "prog"});
        toastShown();
        expect(TypedTransition.transitions).toEqual([]);
    });

    it("manual eligibility opens as today for a person whose consent is given", () => {
        const view = screen(SubjectProgramEligibilityWidget, {[person.uuid]: GIVEN}, {subject: person});
        view.onManualEligibilityCheck(person, {uuid: "prog"});
        expect(TypedTransition.transitions.length).toBe(1);
    });

    it("a group's check saves nothing for a withdrawn member and saves the others", () => {
        const saved = [];
        const context = servicesFor({[person.uuid]: GIVEN, [member.uuid]: WITHDRAWN});
        const save = jest.spyOn(IndividualRegistrationDetailsActions, "saveSubjectProgramEligibility").mockImplementation((status) => saved.push(status.subjectUUID));
        const load = jest.spyOn(IndividualRegistrationDetailsActions, "getSubjectProgramEligibilityStatuses").mockImplementation(() => []);
        IndividualRegistrationDetailsActions.onSubjectProgramEligibilityCheck({individual: person},
            {subjectProgramEligibilityStatuses: [{subjectUUID: person.uuid, programUUID: "a"}, {subjectUUID: member.uuid, programUUID: "a"}]}, context);
        expect(saved).toEqual([person.uuid]);
        save.mockRestore();
        load.mockRestore();
    });
});

describe("deleting a relative", () => {
    it("asks as today for a withdrawn person, since removing a link records nothing new", () => {
        const view = screen(SubjectDashboardProfileTab, {[person.uuid]: WITHDRAWN});
        Object.defineProperty(view, "state", {value: {individual: person}});
        view.onRelativeDeletePress({individual: person, relative: member});
        expect(ToastAndroid.show).not.toHaveBeenCalled();
        expect(Alert.alert).toHaveBeenCalled();
    });
});

describe("marking attendance for a group", () => {
    const sheet = (status) => {
        const view = new AttendanceSheetView({groupSubject: person}, servicesFor({[person.uuid]: status}));
        Object.defineProperty(view, "state", {value: {selectedDate: null, statusByDate: new Map()}, writable: true});
        return view;
    };

    it("is refused for a withdrawn group, though the sheet still shows what was recorded", () => {
        sheet(WITHDRAWN)._onMark({uuid: "at1"});
        toastShown();
        expect(TypedTransition.transitions).toEqual([]);
    });

    it("opens the roster as today for a group whose consent is given", () => {
        sheet(GIVEN)._onMark({uuid: "at1"});
        expect(TypedTransition.transitions.length).toBe(1);
    });
});

describe("changing a task's status", () => {
    const picker = (status, subject = person) => screen(TaskStatusPicker, {[person.uuid]: status}, {task: {uuid: "t1", subject, taskStatus: {uuid: "s0"}}});
    const statusChange = (view) => view.dispatchAction.mock.calls.find(([name]) => /STATUS_CHANGE$/.test(name));

    it("changes as today for a task about a withdrawn person, so it can be closed or cancelled", () => {
        const view = picker(WITHDRAWN);
        view.onStatusSelect("s1");
        expect(statusChange(view)).toBeDefined();
        expect(ToastAndroid.show).not.toHaveBeenCalled();
    });

    it("changes as today for a task with no person", () => {
        const view = picker(WITHDRAWN, null);
        view.onStatusSelect("s1");
        expect(statusChange(view)).toBeDefined();
    });

    it("refuses opening the task form for a withdrawn person, and opens nothing", () => {
        const view = picker(WITHDRAWN);
        view.onStatusSelect("s1");
        statusChange(view)[1].moveToDetailsPage("t1", "s1");
        toastShown();
        expect(TypedTransition.transitions).toEqual([]);
    });

    it("opens the task form as today for a person whose consent is given", () => {
        const view = picker(GIVEN);
        view.onStatusSelect("s1");
        statusChange(view)[1].moveToDetailsPage("t1", "s1");
        expect(TypedTransition.transitions.length).toBe(1);
        expect(ToastAndroid.show).not.toHaveBeenCalled();
    });
});
