/**
 * avni-client#2288: when the roster is saved and a member who withdrew consent missed the session, no follow-up visit
 * is created for them. The worker is told why with the withdrawn banner's sentence, and the save carries on as today.
 *
 * Run: npx jest --selectProjects unit --testPathPattern RosterRefusedFollowUpTest
 */
jest.mock("../../../src/utility/Analytics", () => ({logEvent: jest.fn(), logScreenEvent: jest.fn(), screenRenderStart: () => 0, firebaseEvents: {}}));
jest.mock("../../../src/reducer", () => ({__esModule: true, default: {reducerKeys: {attendanceRoster: "attendanceRoster"}}}));
jest.mock("../../../src/utility/CHSNavigator", () => ({__esModule: true, default: {navigateAfterMarkAttendance: jest.fn()}}));
jest.mock("../../../src/service/attendance/SessionShareService", () => ({__esModule: true, default: class {}}));
jest.mock("../../../src/views/common/AppHeader", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/common/CHSContainer", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/common/CHSContent", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/common/ActionSelector", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/attendance/RosterRow", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/attendance/FollowUpConfirmationDialog", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/framework/routing/TypedTransition", () => {
    const goBack = jest.fn();
    return {__esModule: true, default: {from: () => ({goBack}), goBack}};
});

import {ToastAndroid} from "react-native";
import RosterView from "../../../src/views/attendance/RosterView";
import TypedTransition from "../../../src/framework/routing/TypedTransition";

const saved = (lastSaveResult) => {
    const view = new RosterView({groupSubject: {uuid: "g1"}, attendanceType: {uuid: "at1"}, scheduledDate: "2026-12-21"}, {getService: () => ({})});
    view.dispatchAction = jest.fn();
    view.getContextState = () => ({lastSaveResult, pendingAutoShareWorkItem: null});
    view.getService = () => ({});
    view.setState = jest.fn();
    view._onSave();
    return view;
};
const noFollowUps = {createdFollowUps: [], skippedFollowUps: [], voidedFollowUpCount: 0};

beforeEach(() => {
    jest.spyOn(ToastAndroid, "show").mockImplementation(() => {});
    TypedTransition.goBack.mockClear();
});
afterEach(() => ToastAndroid.show.mockRestore());

describe("saving a roster with a withdrawn member who missed the session", () => {
    it("tells the worker no follow-up was created for them, and the save carries on", () => {
        saved({...noFollowUps, refusedFollowUps: [{subjectUUID: "w1", message: "Waheeda withdrew consent"}]});
        expect(ToastAndroid.show).toHaveBeenCalledWith("Waheeda withdrew consent", ToastAndroid.LONG);
        expect(TypedTransition.goBack).toHaveBeenCalled();
    });

    it("names every withdrawn member in one message", () => {
        saved({...noFollowUps, refusedFollowUps: [{subjectUUID: "w1", message: "Waheeda withdrew"}, {subjectUUID: "w2", message: "Ravi withdrew"}]});
        expect(ToastAndroid.show).toHaveBeenCalledTimes(1);
        expect(ToastAndroid.show).toHaveBeenCalledWith("Waheeda withdrew\nRavi withdrew", ToastAndroid.LONG);
    });

    it("says nothing when nobody withdrew", () => {
        saved({...noFollowUps, refusedFollowUps: []});
        expect(ToastAndroid.show).not.toHaveBeenCalled();
        expect(TypedTransition.goBack).toHaveBeenCalled();
    });
});
