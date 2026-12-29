/**
 * avni-client#2285: saving a new person with a consent asks "Save this person and their consent?" first. Yes saves
 * both, No returns to the summary. A save that reaches the register without a consent is refused loudly.
 *
 * Run: npx jest --selectProjects unit --testPathPattern ConsentSaveConfirmTest
 */
jest.mock("../../../src/utility/bugsnag", () => ({__esModule: true, default: {notify: jest.fn()}}));
jest.mock("../../../src/utility/Analytics", () => ({logEvent: jest.fn(), firebaseEvents: {ABORT_FORM: "abort"}}));
jest.mock("../../../src/utility/CHSNavigator", () => ({__esModule: true, default: {performNextWorkItemFromRecommendationsView: jest.fn(), navigateToFirstPage: jest.fn()}}));
jest.mock("../../../src/views/common/IndividualProfile", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/familyfolder/FamilyProfile", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/common/AppHeader", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/individual/PersonRegisterView", () => ({__esModule: true, default: {path: () => "/personRegister"}}));
jest.mock("../../../src/views/individual/PersonRegisterFormView", () => ({__esModule: true, default: {path: () => "/prf"}}));
jest.mock("../../../src/views/subject/SubjectRegisterView", () => ({__esModule: true, default: {path: () => "/srv"}}));
jest.mock("../../../src/views/program/ProgramEncounterView", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/views/program/ProgramEncounterCancelView", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/views/program/ProgramExitView", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/views/program/NewVisitPageView", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/views/program/ProgramEnrolmentView", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/views/individual/IndividualEncounterView", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/views/program/ChecklistItemView", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/views/common/Observations", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/approval/ApprovalDialog", () => ({ApprovalDialog: () => null}));
jest.mock("../../../src/views/approval/DecisionMessage", () => ({DecisionMessage: () => null}));

import {Alert} from "react-native";
import SystemRecommendationView from "../../../src/views/conclusion/SystemRecommendationView";
import {PersonRegisterActions} from "../../../src/action/individual/PersonRegisterActions";
import {SubjectRegisterActions} from "../../../src/action/subject/SubjectRegisterActions";
import IndividualRegistrationState from "../../../src/state/IndividualRegistrationState";
import SubjectRegistrationState from "../../../src/state/SubjectRegistrationState";
import IndividualService from "../../../src/service/IndividualService";
import DraftSubjectService from "../../../src/service/draft/DraftSubjectService";

const fakeView = (props) => {
    const view = Object.create(SystemRecommendationView.prototype);
    view.props = {saveActionName: "IRA.SAVE", validationErrors: [], decisions: {}, checklists: [], nextScheduledVisits: [], ...props};
    view._i18n = {t: (k) => k};
    view.dispatchAction = jest.fn();
    view.setState = jest.fn();
    view.showError = jest.fn();
    return view;
};
const answer = (text) => {
    const [title, message, buttons] = Alert.alert.mock.calls[0];
    expect([title, message]).toEqual(["consentSaveTitle", "consentSaveMessage"]);
    buttons.find((b) => b.text === text).onPress();
};

beforeEach(() => jest.spyOn(Alert, "alert").mockImplementation(() => {}));
afterEach(() => Alert.alert.mockRestore());

describe("saving a person with their consent", () => {
    it("asks first, and saves nothing before the answer", () => {
        const view = fakeView({consentDraft: {signer: "SELF"}});
        view.save(jest.fn());
        expect(Alert.alert).toHaveBeenCalledTimes(1);
        expect(view.dispatchAction).not.toHaveBeenCalled();
    });

    it("Yes saves the person and the consent once", () => {
        const view = fakeView({consentDraft: {signer: "SELF"}});
        const cb = jest.fn();
        view.save(cb);
        answer("yes");
        expect(view.dispatchAction).toHaveBeenCalledTimes(1);
        expect(view.dispatchAction.mock.calls[0][0]).toBe("IRA.SAVE");
        view.dispatchAction.mock.calls[0][1].cb("arg");
        expect(cb).toHaveBeenCalledWith("arg");
    });

    it("No returns to the summary", () => {
        const view = fakeView({consentDraft: {signer: "SELF"}});
        view.save(jest.fn());
        answer("no");
        expect(view.dispatchAction).not.toHaveBeenCalled();
    });

    it("Save and register another asks too", () => {
        const view = fakeView({consentDraft: {signer: "SELF"}, workListState: {peekNextWorkItem: () => ({}), saveAndProceedButtonLabel: () => "next"}});
        view.nextAndMore.func();
        expect(Alert.alert).toHaveBeenCalledTimes(1);
        expect(view.dispatchAction).not.toHaveBeenCalled();
    });

    it("with no consent, saves as today", () => {
        const view = fakeView({});
        view.save(jest.fn());
        expect(Alert.alert).not.toHaveBeenCalled();
        expect(view.dispatchAction).toHaveBeenCalledTimes(1);
    });
});

describe("a save that reaches the register without the consent it needs", () => {
    const failing = (error) => {
        const services = new Map([
            [IndividualService, {register: jest.fn(() => { throw error; }), findByUUID: jest.fn()}],
            [DraftSubjectService, {deleteDraftSubjectByUUID: jest.fn()}],
        ]);
        return {get: (k) => services.get(k)};
    };
    const refused = () => {
        const error = new Error("A new person on a subject type that needs consent cannot be saved without a consent draft");
        error.messageKey = "consentNotTakenOnSave";
        return error;
    };
    const household = {clone() { return this; }, member: null};
    const personState = () => {
        const state = new IndividualRegistrationState();
        Object.assign(state, {individual: {uuid: "p1"}, individualSubjectType: {clone() { return this; }}, household, groupAffiliation: {groupSubjectObservations: []}});
        return state;
    };
    const subjectState = () => {
        const state = new SubjectRegistrationState();
        Object.assign(state, {subject: {uuid: "s1"}, household, groupAffiliation: {groupSubjectObservations: []}});
        return state;
    };
    const cases = [["a person", PersonRegisterActions, personState], ["a subject", SubjectRegisterActions, subjectState]];

    cases.forEach(([who, Actions, stateOf]) => {
        it(`tells the person saving in their language, and goes nowhere, for ${who}`, () => {
            const action = {cb: jest.fn(), error: jest.fn(), nextScheduledVisits: []};
            Actions.onSave(stateOf(), action, failing(refused()));
            expect(action.error).toHaveBeenCalledWith("consentNotTakenOnSave");
            expect(action.cb).not.toHaveBeenCalled();
        });

        it(`names any other failed save in a translated sentence, never the developer's text, for ${who}`, () => {
            const action = {cb: jest.fn(), error: jest.fn(), nextScheduledVisits: []};
            Actions.onSave(stateOf(), action, failing(new Error("SQLITE_CONSTRAINT: NOT NULL failed")));
            expect(action.error).toHaveBeenCalledWith("registrationNotSaved");
        });
    });

    it("the summary shows the message in the user's language", () => {
        const view = fakeView({});
        view._i18n = {t: (k) => `t:${k}`};
        view.dispatchSaveAction(jest.fn());
        view.dispatchAction.mock.calls[0][1].error("consentNotTakenOnSave");
        expect(view.showError).toHaveBeenCalledWith("t:consentNotTakenOnSave");
    });
});

describe("leaving the summary of a new person with a consent", () => {
    const answers = [{concept: {uuid: "c"}}];
    const leaving = ({draft = null} = {}) => {
        const view = fakeView({consentDraft: {signer: "SELF", observations: answers}, individual: {uuid: "p1"}, isSaveDraftOn: false});
        const consentService = {discardUnsavedEvidence: jest.fn()};
        const services = new Map([
            ["consentService", consentService],
            [DraftSubjectService, {findByUUID: () => draft}],
            [IndividualService, {findByUUID: () => null}],
        ]);
        view.context = {getService: (k) => services.get(k)};
        return {view, consentService};
    };

    it("header back's Yes deletes the consent's files when nothing keeps them", () => {
        const {view, consentService} = leaving();
        view.onAppHeaderBack(false);
        expect(consentService.discardUnsavedEvidence).not.toHaveBeenCalled();
        Alert.alert.mock.calls[0][2].find((b) => b.text === "yes").onPress();
        expect(consentService.discardUnsavedEvidence).toHaveBeenCalledWith(answers);
    });

    it("keeps them when a draft holds them", () => {
        const {view, consentService} = leaving({draft: {uuid: "p1"}});
        view.onAppHeaderBack(true);
        expect(consentService.discardUnsavedEvidence).not.toHaveBeenCalled();
    });
});

// The Yes of "Save this person and their consent?" runs outside any batched touch event, so on the phone the next
// screen renders the moment it is pushed. Pushed from inside the save, that screen subscribes to the store while the
// save is still running, and Redux refuses: "You may not call store.subscribe() while the reducer is executing".
// The save's callback, which opens the profile, must run once the save is done.
describe("Yes on the consent question opens the profile after the save, never during it", () => {
    const {createStore} = require("redux");
    const household = {clone() { return this; }, member: null};
    const services = new Map([
        [IndividualService, {register: jest.fn(), findByUUID: jest.fn()}],
        [DraftSubjectService, {deleteDraftSubjectByUUID: jest.fn()}],
    ]);
    const context = {get: (k) => services.get(k)};
    const personState = () => Object.assign(new IndividualRegistrationState(), {individual: {uuid: "p1"}, individualSubjectType: {clone() { return this; }}, household, groupAffiliation: {groupSubjectObservations: []}});
    const subjectState = () => Object.assign(new SubjectRegistrationState(), {subject: {uuid: "s1"}, household, groupAffiliation: {groupSubjectObservations: []}});
    const cases = [["a person", PersonRegisterActions, personState], ["an Individual-type subject", SubjectRegisterActions, subjectState]];

    cases.forEach(([who, Actions, stateOf]) => {
        it(`for ${who}`, () => {
            const store = createStore((state = stateOf(), action) => action.type === "SAVE" ? Actions.onSave(state, action, context) : state);
            const view = fakeView({consentDraft: {signer: "SELF"}, saveActionName: "SAVE"});
            view.dispatchAction = (type, params) => store.dispatch({type, ...params});
            const subscribeErrors = [];
            // What the next screen does as it mounts (AbstractComponent.UNSAFE_componentWillMount).
            const openProfile = jest.fn(() => {
                try { store.subscribe(() => {}); } catch (e) { subscribeErrors.push(e.message); }
            });
            view.save(openProfile);
            answer("yes");
            expect(subscribeErrors).toEqual([]);
            expect(openProfile).toHaveBeenCalledTimes(1);
            expect(view.showError).not.toHaveBeenCalled();
        });
    });

    it("a save that calls back later, from its own promise, still opens the next screen", () => {
        const view = fakeView({});
        const cb = jest.fn();
        view.dispatchSaveAction(cb);
        expect(cb).not.toHaveBeenCalled();
        view.dispatchAction.mock.calls[0][1].cb("later");
        expect(cb).toHaveBeenCalledWith("later");
    });
});
