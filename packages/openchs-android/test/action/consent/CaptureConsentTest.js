/**
 * avni-client#2286: Capture consent from a person's profile runs the registration's consent pages on the live
 * notice, refuses a date before the person's latest consent or withdrawal, asks "Save this consent?", saves at once,
 * and reopens the person's dashboard fresh. Does not agree saves nothing.
 *
 * Run: npx jest --selectProjects unit --testPathPattern CaptureConsentTest
 */
jest.mock("../../../src/framework/routing/TypedTransition", () => {
    const calls = [];
    const chain = {
        with: (params) => { calls.push({with: params}); return chain; },
        to: (view, isTyped) => { calls.push({to: view.path(), isTyped}); return chain; },
        resetStack: (popped, pushed) => { calls.push({resetStack: popped.map((v) => v.path()), pushed: pushed || []}); return chain; },
        goBack: () => { calls.push({goBack: true}); return chain; },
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
import moment from "moment";
import {Individual, SubjectType} from "openchs-models";
import TypedTransition from "../../../src/framework/routing/TypedTransition";
import {ConsentFormActions as A} from "../../../src/action/consent/ConsentFormActions";
import ConsentConfirmView from "../../../src/views/consent/ConsentConfirmView";
import {leaveConsentStep, returnToProfile} from "../../../src/views/consent/ConsentStepNavigation";
import EntityService from "../../../src/service/EntityService";
import IndividualService from "../../../src/service/IndividualService";
import UserInfoService from "../../../src/service/UserInfoService";
import FormMappingService from "../../../src/service/FormMappingService";
import RuleEvaluationService from "../../../src/service/RuleEvaluationService";
import ConsentService from "../../../src/service/consent/ConsentService";
import PublishedConsentNoticeService from "../../../src/service/consent/PublishedConsentNoticeService";
import {CONSENT_KEYS, SIGNER, validateConfirmation} from "../../../src/service/consent/ConsentRules";

const subjectType = (options = {minorGuardianAllowed: true, disabilityGuardianAllowed: false}) => {
    const st = SubjectType.create("Person", false, false, SubjectType.types.Person);
    st.uuid = "st-1";
    st.settings = JSON.stringify({consentRequired: true, ...options});
    return st;
};
const live = {uuid: "n-2", versionLabel: "2027.1", completeLanguages: ["en"], documents: JSON.stringify({en: {sections: [], withdrawalSections: []}})};
const personWith = ({dateOfBirth = new Date("1990-01-01")} = {}) => {
    const p = Individual.createEmptyInstance();
    p.uuid = "p1";
    p.subjectType = subjectType();
    p.dateOfBirth = dateOfBirth;
    return p;
};
const contextFor = (person, latest = new Date("2026-12-20")) => {
    const noticeService = Object.create(PublishedConsentNoticeService.prototype);
    noticeService.getLive = jest.fn(() => live);
    const services = new Map([
        [EntityService, {findByUUID: jest.fn()}],
        [IndividualService, {findByUUID: jest.fn(() => person)}],
        [ConsentService, {latestRecordDate: jest.fn(() => latest)}],
        [UserInfoService, {getUserSettings: () => ({locale: "en"})}],
        [PublishedConsentNoticeService, noticeService],
        [FormMappingService, {findConsentForm: () => null}],
        [RuleEvaluationService, {getFormElementsStatuses: () => []}],
    ]);
    return {get: (k) => services.get(k), services};
};
const load = (context) => A.onLoad(A.getInitialState(), {mode: "profile", individualUUID: "p1"}, context);
const readyToConfirm = (context, date = new Date("2026-12-21")) => {
    let state = A.onAgree(load(context), {}, context);
    state = A.onUnder18(state, {value: false}, context);
    state = A.onConfirmTick(state, {value: true}, context);
    return A.onConsentDate(state, {value: date}, context);
};

beforeEach(() => {
    TypedTransition.calls.splice(0);
    jest.spyOn(Alert, "alert").mockImplementation(() => {});
});
afterEach(() => Alert.alert.mockRestore());

describe("opening Capture consent", () => {
    it("runs the same pages as registration, on the live notice, for the person read afresh", () => {
        const person = personWith();
        const context = contextFor(person);
        const state = load(context);
        expect(context.get(IndividualService).findByUUID).toHaveBeenCalledWith("p1");
        expect(state.mode).toBe("profile");
        expect(state.page).toBe("notice");
        expect(state.notice).toBe(live);
        expect(state.document.language).toBe("en");
        expect(state.individual).toBe(person);
        expect(state.contextIndividual).toBe(person);
        expect(state.subjectType.uuid).toBe("st-1");
        expect(state.options).toEqual({minor: true, disability: false});
        expect(state.registerParams).toBeNull();
    });

    it("may not be dated before the person's latest consent or withdrawal", () => {
        const context = contextFor(personWith());
        expect(load(context).notBefore).toEqual(new Date("2026-12-20"));
        expect(context.get(ConsentService).latestRecordDate).toHaveBeenCalled();
        expect(load(contextFor(personWith(), null)).notBefore).toBeNull();
    });
});

describe("the date lower bound", () => {
    const notBefore = new Date("2026-12-20");
    const today = new Date("2026-12-23");
    const dateResult = (consentDate) => validateConfirmation({fieldWorkerConfirmed: true, consentDate}, {today, notBefore})
        .find((r) => r.formIdentifier === CONSENT_KEYS.consentDate);

    it("refuses a day before the latest record, with the date filled in as numbers, so no English month shows in another language", () => {
        const result = dateResult(new Date("2026-12-19"));
        expect(result.success).toBe(false);
        expect(result.messageKey).toBe("consentDateBeforeLatestRecord");
        expect(result.extra).toEqual({date: "20-12-2026"});
    });

    it("accepts the same day, and any later day", () => {
        expect(dateResult(new Date("2026-12-20T15:00:00")).success).toBe(true);
        expect(dateResult(new Date("2026-12-21")).success).toBe(true);
    });

    it("has no lower bound when nothing is recorded", () => {
        expect(validateConfirmation({fieldWorkerConfirmed: true, consentDate: new Date("2020-01-01")}, {today}).every((r) => r.success)).toBe(true);
    });

    it("keeps Save consent disabled while the date is before the latest record", () => {
        const context = contextFor(personWith(), moment().subtract(2, "days").startOf("day").toDate());
        const before = readyToConfirm(context, moment().subtract(3, "days").toDate());
        expect(before.canContinue).toBe(false);
        expect(before.validationResults.find((r) => r.formIdentifier === CONSENT_KEYS.consentDate).messageKey).toBe("consentDateBeforeLatestRecord");
        expect(readyToConfirm(context, moment().subtract(2, "days").toDate()).canContinue).toBe(true);
        const onConfirmed = jest.fn();
        A.onConfirm(before, {onConfirmed}, context);
        expect(onConfirmed).not.toHaveBeenCalled();
    });
});

describe("a person of a subject type with no date of birth", () => {
    it("is asked whether they are under 18 with both guardian options off, and Yes stops the capture", () => {
        const person = personWith({dateOfBirth: null});
        person.subjectType = subjectType({});
        const context = contextFor(person, null);
        const asked = A.onAgree(load(context), {}, context);
        expect(asked.consent.signer).toBeNull();
        expect(asked.signerComplete).toBe(false);
        expect(A.onUnder18(asked, {value: true}, context).blockedMessageKey).toBe("consentParentOptionOff");
        expect(A.onUnder18(asked, {value: false}, context).consent.signer).toBe(SIGNER.self);
    });
});

describe("a child consenting for themselves", () => {
    it("is refused on the profile as at registration", () => {
        const context = contextFor(personWith({dateOfBirth: moment().subtract(10, "years").toDate()}), null);
        const state = readyToConfirm(context, new Date());
        expect(state.consent.signer).toBe(SIGNER.self);
        const onConfirmed = jest.fn();
        const confirmed = A.onConfirm(state, {onConfirmed}, context);
        expect(onConfirmed).not.toHaveBeenCalled();
        expect(confirmed.validationResults.find((r) => r.formIdentifier === CONSENT_KEYS.signerAge).messageKey).toBe("consentMinorNeedsGuardian");
    });
});

const fakeConfirmView = (routes) => {
    const consentService = {saveConsent: jest.fn(), discardUnsavedEvidence: jest.fn(() => Promise.resolve()), captureStillAllowed: jest.fn(() => true)};
    const navigator = {getCurrentRoutes: () => routes, immediatelyResetRouteStack: jest.fn()};
    const view = Object.create(ConsentConfirmView.prototype);
    view.context = {getService: (k) => (k === "consentService" ? consentService : undefined), navigator: () => navigator};
    view._i18n = {t: (k) => k};
    view.dispatchAction = jest.fn();
    return {view, consentService, navigator};
};
const route = (path, queryParams = {}) => ({path, queryParams});
const answer = (text) => {
    const [title, , buttons] = Alert.alert.mock.calls[0];
    expect(title).toBe("consentSaveConsentTitle");
    buttons.find((b) => b.text === text).onPress();
};
const CONSENT_ROUTES = [route("/consentNotice"), route("/consentSigner"), route("/consentConfirm")];

describe("saving a captured consent", () => {
    const person = {uuid: "p1"};
    const draft = {signer: SIGNER.self, observations: []};

    it("asks 'Save this consent?' first and saves nothing before the answer", () => {
        const {view, consentService} = fakeConfirmView([]);
        view.onConfirmed(draft, {mode: "profile", individual: person});
        expect(Alert.alert).toHaveBeenCalledTimes(1);
        expect(consentService.saveConsent).not.toHaveBeenCalled();
    });

    it("Yes saves the consent once, for the person, with the draft", () => {
        const {view, consentService} = fakeConfirmView([route("/GenericDashboardView", {individualUUID: "p1"}), ...CONSENT_ROUTES]);
        view.onConfirmed(draft, {mode: "profile", individual: person});
        answer("yes");
        expect(consentService.saveConsent).toHaveBeenCalledTimes(1);
        expect(consentService.saveConsent).toHaveBeenCalledWith(person, draft);
    });

    it("No saves nothing and stays on the page", () => {
        const {view, consentService, navigator} = fakeConfirmView([]);
        view.onConfirmed(draft, {mode: "profile", individual: person});
        answer("no");
        expect(consentService.saveConsent).not.toHaveBeenCalled();
        expect(navigator.immediatelyResetRouteStack).not.toHaveBeenCalled();
    });

    it("then opens the person's dashboard afresh on the Consent section, keeping a household dashboard underneath", () => {
        const household = route("/GenericDashboardView", {individualUUID: "household"});
        const landing = route("/landing");
        const {view, navigator} = fakeConfirmView([landing, household, route("/GenericDashboardView", {individualUUID: "p1"}), ...CONSENT_ROUTES]);
        view.onConfirmed(draft, {mode: "profile", individual: person});
        answer("yes");
        const [stack] = navigator.immediatelyResetRouteStack.mock.calls[0];
        expect(stack.slice(0, 2)).toEqual([landing, household]);
        expect(stack).toHaveLength(3);
        expect(stack[2]).toEqual({path: "/GenericDashboardView", isTyped: true,
            queryParams: {individualUUID: "p1", tab: 1, message: "consentSavedMsg", openConsent: true}});
    });

    it("keeps the replaced dashboard's back action and enrolment, so back still goes where it went before", () => {
        const backFunction = jest.fn();
        const {view, navigator} = fakeConfirmView([route("/GenericDashboardView", {individualUUID: "p1", backFunction, enrolmentUUID: "e1"}), ...CONSENT_ROUTES]);
        view.onConfirmed(draft, {mode: "profile", individual: person});
        answer("yes");
        const [stack] = navigator.immediatelyResetRouteStack.mock.calls[0];
        expect(stack).toHaveLength(1);
        expect(stack[0].queryParams).toEqual({individualUUID: "p1", backFunction, enrolmentUUID: "e1", tab: 1, message: "consentSavedMsg", openConsent: true});
    });

    it("when the save fails, says so in the user's language, deletes the step's files and leaves without opening the profile as saved", () => {
        const answers = [{concept: {uuid: "photo"}}];
        const {view, consentService, navigator} = fakeConfirmView([route("/GenericDashboardView", {individualUUID: "p1"}), ...CONSENT_ROUTES]);
        consentService.saveConsent.mockImplementation(() => { throw new Error("disk full"); });
        view.showError = jest.fn();
        view.state = {mode: "profile", consent: {observations: answers}};
        view.onConfirmed({...draft, observations: answers}, {mode: "profile", individual: person});
        expect(() => answer("yes")).not.toThrow();
        expect(view.showError).toHaveBeenCalledWith("consentSaveFailed");
        expect(consentService.discardUnsavedEvidence).toHaveBeenCalledWith(answers, []);
        expect(navigator.immediatelyResetRouteStack).not.toHaveBeenCalled();
        expect(TypedTransition.calls).toEqual([{resetStack: ["/consentNotice", "/consentSigner", "/consentForm", "/consentConfirm"], pushed: []}]);
    });

    it("checks again, on the answer, that a sync has not changed the person's consent or the user's rights during the step", () => {
        const {view, consentService} = fakeConfirmView([route("/GenericDashboardView", {individualUUID: "p1"}), ...CONSENT_ROUTES]);
        view.onConfirmed(draft, {mode: "profile", individual: person});
        expect(consentService.captureStillAllowed).not.toHaveBeenCalled();
        answer("yes");
        expect(consentService.captureStillAllowed).toHaveBeenCalledWith(person, draft);
    });

    it("refuses with a sentence, saves nothing and deletes the step's files when a sync changed them during the step", () => {
        const answers = [{concept: {uuid: "photo"}}];
        const {view, consentService, navigator} = fakeConfirmView([route("/GenericDashboardView", {individualUUID: "p1"}), ...CONSENT_ROUTES]);
        consentService.captureStillAllowed.mockImplementation(() => false);
        view.showError = jest.fn();
        view.state = {mode: "profile", consent: {observations: answers}};
        view.onConfirmed({...draft, observations: answers}, {mode: "profile", individual: person});
        answer("yes");
        expect(consentService.saveConsent).not.toHaveBeenCalled();
        expect(view.showError).toHaveBeenCalledWith("consentChangedDuringCapture");
        expect(consentService.discardUnsavedEvidence).toHaveBeenCalledWith(answers, []);
        expect(navigator.immediatelyResetRouteStack).not.toHaveBeenCalled();
        expect(TypedTransition.calls).toEqual([{resetStack: ["/consentNotice", "/consentSigner", "/consentForm", "/consentConfirm"], pushed: []}]);
    });

    it("labels the last button Save consent on the profile", () => {
        expect(ConsentConfirmView.continueLabelKey("profile")).toBe("consentSaveConsent");
        expect(ConsentConfirmView.continueLabelKey("registration")).toBe("consentContinueToRegister");
        expect(ConsentConfirmView.continueLabelKey("change")).toBe("next");
    });
});

describe("Does not agree on the profile", () => {
    it("leaves with nothing saved and the step's files deleted", () => {
        const answers = [{concept: {uuid: "photo"}}];
        const {view, consentService} = fakeConfirmView([]);
        view.state = {mode: "profile", consent: {observations: answers}};
        leaveConsentStep(view);
        expect(consentService.discardUnsavedEvidence).toHaveBeenCalledWith(answers, []);
        expect(consentService.saveConsent).not.toHaveBeenCalled();
        expect(TypedTransition.calls).toEqual([{resetStack: ["/consentNotice", "/consentSigner", "/consentForm", "/consentConfirm"], pushed: []}]);
    });
});

describe("after a withdrawal is saved (#2287)", () => {
    it("closes the withdrawal screen and the old dashboard, so back never lands on a profile that still offers Withdraw", () => {
        const backFunction = jest.fn();
        const household = route("/GenericDashboardView", {individualUUID: "household"});
        const {view, navigator} = fakeConfirmView([household, route("/GenericDashboardView", {individualUUID: "p1", backFunction}), route("/consentWithdrawal", {individualUUID: "p1"})]);
        returnToProfile(view, "p1", "consentWithdrawnSavedMsg");
        const [stack] = navigator.immediatelyResetRouteStack.mock.calls[0];
        expect(stack).toHaveLength(2);
        expect(stack[0]).toBe(household);
        expect(stack[1]).toEqual({path: "/GenericDashboardView", isTyped: true,
            queryParams: {individualUUID: "p1", backFunction, tab: 1, message: "consentWithdrawnSavedMsg", openConsent: true}});
    });
});
