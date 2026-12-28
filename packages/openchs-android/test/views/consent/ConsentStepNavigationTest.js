/**
 * avni-client#2285: every way out of the consent step deletes its files and saves nothing; Continue replaces the
 * consent screens with the registration, carrying the consent.
 *
 * Run: npx jest --selectProjects unit --testPathPattern ConsentStepNavigationTest
 */
jest.mock("../../../src/framework/routing/TypedTransition", () => {
    const calls = [];
    const chain = {
        with: (params) => { calls.push({with: params}); return chain; },
        to: (view, isTyped) => { calls.push({to: view.path(), isTyped}); return chain; },
        resetStack: (popped, pushed) => { calls.push({resetStack: popped.map((v) => v.path()), pushed: pushed || []}); return chain; },
        goBack: () => { calls.push({goBack: true}); return chain; },
        toBeginning: () => { calls.push({toBeginning: true}); return chain; },
    };
    return {__esModule: true, default: {from: () => chain, createRoute: (view, queryParams = {}, isTyped = false) => ({path: view.path(), queryParams, isTyped}), calls}};
});
jest.mock("../../../src/views/individual/PersonRegisterView", () => ({__esModule: true, default: {path: () => "/personRegister"}}));
jest.mock("../../../src/views/subject/SubjectRegisterView", () => ({__esModule: true, default: {path: () => "/SubjectRegisterView"}}));
jest.mock("../../../src/reducer", () => ({__esModule: true, default: {reducerKeys: {consentForm: "ConsentForm"}}}));
jest.mock("../../../src/views/common/AppHeader", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/form/FormElementGroup", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/primitives/DatePicker", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/primitives/SelectableItemGroup", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/utility/Analytics", () => ({logEvent: jest.fn(), firebaseEvents: {}}));

import {Alert} from "react-native";
import {SubjectType} from "openchs-models";
import TypedTransition from "../../../src/framework/routing/TypedTransition";
import {CONSENT_PATHS, consentStepRoute, handOffToRegistration, finishConsentChange, changeConsentRoute, openWithdrawal} from "../../../src/views/consent/ConsentStepNavigation";
import ConsentNoticeView from "../../../src/views/consent/ConsentNoticeView";
import ConsentSignerView from "../../../src/views/consent/ConsentSignerView";
import ConsentFormView from "../../../src/views/consent/ConsentFormView";
import ConsentConfirmView from "../../../src/views/consent/ConsentConfirmView";
import DraftSubjectService from "../../../src/service/draft/DraftSubjectService";
import IndividualService from "../../../src/service/IndividualService";

const ALL_CONSENT_PATHS = ["/consentNotice", "/consentSigner", "/consentForm", "/consentConfirm"];
const subjectType = (type = SubjectType.types.Person) => {
    const st = SubjectType.create("Person", false, false, type);
    st.uuid = "st-1";
    return st;
};
const answers = [{concept: {uuid: "c"}}];
const fakeView = (state = {}) => {
    const consentService = {discardUnsavedEvidence: jest.fn(() => Promise.resolve()), isConsentRequired: jest.fn(() => true)};
    return {
        consentService,
        context: {getService: (k) => (k === "consentService" ? consentService : undefined)},
        state: {mode: "registration", consent: {observations: answers}, ...state},
        props: {},
        I18n: {t: (k) => k},
        dispatchAction: jest.fn(),
    };
};
const pressYes = () => {
    const buttons = Alert.alert.mock.calls[Alert.alert.mock.calls.length - 1][2];
    buttons.find((b) => b.text === "yes").onPress();
};
const leftTheStep = (view, keep = []) => {
    expect(view.consentService.discardUnsavedEvidence).toHaveBeenCalledWith(answers, keep);
    expect(TypedTransition.calls).toContainEqual({resetStack: ALL_CONSENT_PATHS, pushed: []});
};

beforeEach(() => {
    TypedTransition.calls.splice(0);
    jest.spyOn(Alert, "alert").mockImplementation(() => {});
});
afterEach(() => Alert.alert.mockRestore());

describe("the screens", () => {
    it("sit at the paths the navigation names", () => {
        expect([ConsentNoticeView, ConsentSignerView, ConsentFormView, ConsentConfirmView].map((v) => v.path())).toEqual(ALL_CONSENT_PATHS);
        expect(Object.values(CONSENT_PATHS)).toEqual(ALL_CONSENT_PATHS);
    });
});

describe("Does not agree", () => {
    it("asks 'Exit data capture?', and Yes leaves the step with nothing saved and its files deleted", () => {
        const view = fakeView();
        ConsentNoticeView.prototype.onDoesNotAgree.call(view);
        expect(Alert.alert.mock.calls[0][0]).toBe("consentExitTitle");
        expect(view.consentService.discardUnsavedEvidence).not.toHaveBeenCalled();
        pressYes();
        leftTheStep(view);
        expect(view.dispatchAction).not.toHaveBeenCalled();
    });

    it("No stays on the notice", () => {
        const view = fakeView();
        ConsentNoticeView.prototype.onDoesNotAgree.call(view);
        Alert.alert.mock.calls[0][2].find((b) => b.text === "no").onPress();
        expect(TypedTransition.calls).toEqual([]);
        expect(view.consentService.discardUnsavedEvidence).not.toHaveBeenCalled();
    });
});

describe("leaving from each page", () => {
    [ConsentNoticeView, ConsentSignerView, ConsentFormView, ConsentConfirmView].forEach((View) => {
        it(`${View.path()}: hardware back asks, then deletes the files and closes the step`, () => {
            const view = fakeView();
            expect(View.prototype.onHardwareBackPress.call(view)).toBe(true);
            expect(TypedTransition.calls).toEqual([]);
            pressYes();
            leftTheStep(view);
        });

        it(`${View.path()}: header back asks, then deletes the files and closes the step`, () => {
            const view = fakeView();
            View.prototype.onHeaderBack.call(view);
            pressYes();
            leftTheStep(view);
        });

        it(`${View.path()}: home asks, then deletes the files and goes home`, () => {
            const view = fakeView();
            View.prototype.onHome.call(view);
            pressYes();
            leftTheStep(view);
            expect(TypedTransition.calls).toContainEqual({toBeginning: true});
        });
    });
});

describe("Agrees", () => {
    it("always opens who consents next, whichever guardian options are on", () => {
        [{options: {minor: false, disability: false}}, {options: {minor: true, disability: true}}].forEach((state) => {
            const view = {openPage: jest.fn(), dispatchAction: (name, {cb}) => cb({...state, hasFormPages: true})};
            ConsentNoticeView.prototype.onAgree.call(view);
            expect(view.openPage).toHaveBeenCalledWith("signer");
        });
    });

    it("the question is drawn without any condition on the options", () => {
        const view = Object.create(ConsentSignerView.prototype);
        Object.assign(view, {props: {}, scrollRef: {current: null}, state: {consent: {signer: null}, under18: null, validationResults: []}});
        view.context = {getService: () => ({getUserSettings: () => ({locale: "en"})})};
        Object.defineProperty(view, "I18n", {value: {t: (k) => k}});
        view.renderHeader = () => null;
        view.renderQuestion = jest.fn(() => null);
        view.render();
        expect(view.renderQuestion.mock.calls.map(([key]) => key)).toEqual(["consentUnder18Question"]);
    });
});

describe("a blocked minor", () => {
    it("leaves without saving anything, deleting the step's files", () => {
        const view = fakeView({blockedMessageKey: "consentParentOptionOff"});
        ConsentSignerView.prototype.onBlockedExit.call(view);
        leftTheStep(view);
    });

    it("offers a way out named as an action, not a question", () => {
        const view = fakeView({blockedMessageKey: "consentParentOptionOff"});
        const button = ConsentSignerView.prototype.renderBlocked.call(view).props.children[1];
        expect(button.props.children).toBe("consentExitButton");
    });
});

describe("changing the consent from the registration", () => {
    it("leaving keeps the files the registration's draft still points at, and returns to the registration", () => {
        const kept = [{concept: {uuid: "k"}}];
        const view = fakeView({mode: "change", originalDraft: {observations: kept}});
        ConsentSignerView.prototype.onHardwareBackPress.call(view);
        pressYes();
        leftTheStep(view, kept);
        expect(TypedTransition.calls.find((c) => c.resetStack).pushed).toEqual([]);
    });

    it("asking before leaving says the registration and its consent are kept", () => {
        const view = fakeView({mode: "change", originalDraft: {observations: []}});
        [ConsentSignerView, ConsentFormView, ConsentConfirmView].forEach((View) => {
            Alert.alert.mockClear();
            View.prototype.onHeaderBack.call(view);
            expect(Alert.alert.mock.calls[0].slice(0, 2)).toEqual(["consentChangeExitTitle", "consentChangeExitMessage"]);
            View.prototype.onHardwareBackPress.call(view);
            expect(Alert.alert.mock.calls[1].slice(0, 2)).toEqual(["consentChangeExitTitle", "consentChangeExitMessage"]);
        });
    });

    it("Home ends the registration too, so the files the registration held go when nothing else keeps them", () => {
        const kept = [{concept: {uuid: "k"}}];
        const view = fakeView({mode: "change", originalDraft: {observations: kept}, individual: {uuid: "p-1"}});
        const services = new Map([
            ["consentService", view.consentService],
            [DraftSubjectService, {findByUUID: () => null}],
            [IndividualService, {findByUUID: () => null}],
        ]);
        view.context = {getService: (k) => services.get(k)};
        ConsentSignerView.prototype.onHome.call(view);
        pressYes();
        expect(view.consentService.discardUnsavedEvidence).toHaveBeenCalledWith(answers, kept);
        expect(view.consentService.discardUnsavedEvidence).toHaveBeenCalledWith(kept);
        expect(TypedTransition.calls).toContainEqual({toBeginning: true});
    });

    it("Home keeps the registration's files when its draft is saved", () => {
        const kept = [{concept: {uuid: "k"}}];
        const view = fakeView({mode: "change", originalDraft: {observations: kept}, individual: {uuid: "p-1"}});
        const services = new Map([
            ["consentService", view.consentService],
            [DraftSubjectService, {findByUUID: () => ({uuid: "p-1"})}],
            [IndividualService, {findByUUID: () => null}],
        ]);
        view.context = {getService: (k) => services.get(k)};
        ConsentSignerView.prototype.onHome.call(view);
        pressYes();
        expect(view.consentService.discardUnsavedEvidence).toHaveBeenCalledTimes(1);
    });

    it("finishing hands the new draft to the registration and closes only the consent screens", () => {
        const original = [{concept: {uuid: "old"}}];
        const view = fakeView({mode: "change", originalDraft: {observations: original}});
        const draft = {signer: "PARENT_OR_GUARDIAN_OF_MINOR", observations: answers};
        finishConsentChange(view, draft);
        expect(view.dispatchAction).toHaveBeenCalledWith("REGISTRATION_SET_CONSENT_DRAFT", {consentDraft: draft});
        expect(view.consentService.discardUnsavedEvidence).toHaveBeenCalledWith(original, answers);
        expect(TypedTransition.calls).toEqual([{resetStack: ALL_CONSENT_PATHS, pushed: []}]);
    });

    it("deletes the old consent's files only after the registration, and its draft, hold the new consent", () => {
        const view = fakeView({mode: "change", originalDraft: {observations: [{concept: {uuid: "old"}}]}});
        finishConsentChange(view, {signer: "SELF", observations: answers});
        expect(view.dispatchAction.mock.invocationCallOrder[0]).toBeLessThan(view.consentService.discardUnsavedEvidence.mock.invocationCallOrder[0]);
    });

    it("the Confirm page finishes a change instead of opening a registration", () => {
        const view = fakeView({mode: "change", originalDraft: {observations: []}});
        ConsentConfirmView.prototype.onConfirmed.call(view, {observations: []}, {mode: "change"});
        expect(view.dispatchAction).toHaveBeenCalledWith("REGISTRATION_SET_CONSENT_DRAFT", expect.anything());
    });

    it("opens the questions page in change mode with the draft", () => {
        const draft = {signer: "SELF"};
        const person = {uuid: "p-1"};
        expect(changeConsentRoute(subjectType(), person, draft)).toEqual({path: "/consentSigner", isTyped: true,
            queryParams: {mode: "change", subjectType: expect.anything(), individual: person, consentDraft: draft}});
    });
});

describe("Continue to register", () => {
    it("replaces the consent screens with the person's registration, carrying its params and the consent", () => {
        const view = fakeView();
        const registerParams = {workLists: {w: 1}, groupSubjectUUID: "g-1", editing: false};
        const consentDraft = {publishedNoticeUuid: "n-1"};
        ConsentConfirmView.prototype.onConfirmed.call(view, consentDraft, {mode: "registration", subjectType: subjectType(), registerParams});
        expect(TypedTransition.calls).toEqual([{resetStack: ALL_CONSENT_PATHS,
            pushed: [{path: "/personRegister", isTyped: false, queryParams: {...registerParams, consentDraft}}]}]);
    });

    it("opens the subject registration for a non-person type", () => {
        const view = fakeView();
        handOffToRegistration(view, {subjectType: subjectType(SubjectType.types.Individual), registerParams: {}, consentDraft: {}});
        expect(TypedTransition.calls[0].pushed[0].path).toBe("/SubjectRegisterView");
    });

    it("never opens on an unknown mode", () => {
        expect(() => ConsentConfirmView.prototype.onConfirmed.call(fakeView(), {}, {mode: "unknown"})).toThrow();
    });
});

describe("the route into the step", () => {
    it("opens the notice for a subject type with consent on, and is null with consent off", () => {
        const view = fakeView();
        const params = {workLists: {}};
        expect(consentStepRoute(view.context, subjectType(), params)).toEqual({path: "/consentNotice", isTyped: true,
            queryParams: {mode: "registration", subjectTypeUUID: "st-1", registerParams: params}});
        view.consentService.isConsentRequired.mockReturnValue(false);
        expect(consentStepRoute(view.context, subjectType(), params)).toBeNull();
    });
});

describe("Withdraw consent from the profile (#2287)", () => {
    it("opens the withdrawal screen for the person, by its path", () => {
        openWithdrawal({}, {uuid: "p1"});
        expect(TypedTransition.calls).toEqual([{with: {individualUUID: "p1"}}, {to: "/consentWithdrawal", isTyped: true}]);
    });
});

// Continue on the Confirm page hands the consent over from inside the confirm action (ConsentFormActions.onConfirm).
// A change of consent hands it to the registration with a dispatch of its own, and Redux refuses a dispatch made
// while another is running. So the hand-over runs once the confirm has returned.
describe("Continue on the Confirm page hands the consent over after the confirm, never during it", () => {
    const {createStore} = require("redux");
    const {ConsentFormActionNames} = require("../../../src/action/consent/ConsentFormActions");

    it("for a change of consent from the registration summary", () => {
        const handedOver = [];
        const store = createStore((state = {}, action) => {
            if (action.type === ConsentFormActionNames.ON_CONFIRM) action.onConfirmed({signer: "SELF", observations: answers}, {mode: "change"});
            if (action.type === "REGISTRATION_SET_CONSENT_DRAFT") handedOver.push(action.consentDraft);
            return state;
        });
        const view = fakeView({mode: "change", originalDraft: {observations: []}});
        view.onConfirmed = ConsentConfirmView.prototype.onConfirmed;
        view.dispatchAction = (type, params) => store.dispatch({type, ...params});
        expect(() => ConsentConfirmView.prototype.onContinue.call(view)).not.toThrow();
        expect(handedOver).toEqual([{signer: "SELF", observations: answers}]);
        expect(TypedTransition.calls).toEqual([{resetStack: ALL_CONSENT_PATHS, pushed: []}]);
    });
});
