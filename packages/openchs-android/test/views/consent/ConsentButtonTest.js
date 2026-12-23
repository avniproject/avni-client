/**
 * avni-client#2286: the Consent button on the profile header. It shows the status by label, icon and colour, is
 * absent when consent is off and on the beneficiary dashboard, and a tap opens Capture consent only for a pending
 * person and a user who may record it; everyone else gets the Consent section.
 *
 * Run: npx jest --selectProjects unit --testPathPattern ConsentButtonTest
 */
jest.mock("../../../src/framework/routing/TypedTransition", () => {
    const calls = [];
    const chain = {
        with: (params) => { calls.push({with: params}); return chain; },
        to: (view, isTyped) => { calls.push({to: view.path(), isTyped}); return chain; },
        resetStack: (popped, pushed) => { calls.push({resetStack: popped.map((v) => v.path()), pushed: pushed || []}); return chain; },
    };
    return {__esModule: true, default: {from: () => chain, createRoute: (view, queryParams = {}, isTyped = false) => ({path: view.path(), queryParams, isTyped}), calls}};
});
jest.mock("../../../src/views/individual/PersonRegisterView", () => ({__esModule: true, default: {path: () => "/personRegister"}}));
jest.mock("../../../src/views/subject/SubjectRegisterView", () => ({__esModule: true, default: {path: () => "/SubjectRegisterView"}}));
jest.doMock("native-base", () => {
    const RN = require("react-native");
    return {__esModule: true, View: RN.View, Text: RN.Text};
});

import React from "react";
import {Text} from "react-native";
import TestRenderer from "react-test-renderer";
import MCIcon from "react-native-vector-icons/MaterialCommunityIcons";
import {ConsentStatus} from "openchs-models";
import TypedTransition from "../../../src/framework/routing/TypedTransition";
import Colors from "../../../src/views/primitives/Colors";
import ConsentStatusButton from "../../../src/views/consent/ConsentStatusButton";
import {onConsentStatusPress} from "../../../src/views/consent/ConsentStepNavigation";
import {Names as DashboardActions} from "../../../src/action/program/SubjectDashboardViewActions";

const {statuses} = ConsentStatus;
const I18n = {t: (key) => key};
const person = {uuid: "p1", subjectType: {uuid: "st"}};
const fakeView = ({canCapture = true, document = {language: "en"}} = {}) => {
    const consentService = {canCaptureConsent: jest.fn(() => canCapture)};
    const noticeService = {getLive: jest.fn(() => ({uuid: "v1"})), documentFor: jest.fn(() => document)};
    const services = {consentService, publishedConsentNoticeService: noticeService};
    return {
        consentService,
        context: {getService: (k) => services[k]},
        dispatchAction: jest.fn(),
        handleError: jest.fn(),
    };
};
const openedCapture = () => TypedTransition.calls.some((c) => c.to === "/consentNotice");

beforeEach(() => TypedTransition.calls.splice(0));

describe("ConsentStatusButton", () => {
    const render = (status) => TestRenderer.create(<ConsentStatusButton status={status} I18n={I18n} onPress={jest.fn()}/>);

    it("is not drawn when consent is off", () => {
        expect(render(statuses.NotApplicable).toJSON()).toBeNull();
        expect(render(undefined).toJSON()).toBeNull();
    });

    it("shows the label, the icon and the colour for the status", () => {
        const renderer = render(statuses.Missing);
        const icon = renderer.root.findByType(MCIcon);
        expect(icon.props.name).toBe("alert-circle");
        expect(icon.props.color).toBe(Colors.ConsentPending);
        const label = renderer.root.findAllByType(Text).find((t) => t.props.children === "consentPending");
        expect(label.props.style).toEqual(expect.objectContaining({color: Colors.ConsentPending}));
    });

    it("draws given and withdrawn with their own icon and colour", () => {
        expect(render(statuses.Given).root.findByType(MCIcon).props).toEqual(expect.objectContaining({name: "check-circle", color: Colors.ConsentGiven}));
        expect(render(statuses.Withdrawn).root.findByType(MCIcon).props).toEqual(expect.objectContaining({name: "cancel", color: Colors.ConsentWithdrawn}));
    });
});

describe("tapping the Consent button", () => {
    it("a pending person opens Capture consent, on the profile, for a user who may record it", () => {
        [statuses.Missing, statuses.Outdated, statuses.RegisteredBeforeConsent].forEach((status) => {
            TypedTransition.calls.splice(0);
            const view = fakeView();
            onConsentStatusPress(view, person, status);
            expect(view.consentService.canCaptureConsent).toHaveBeenCalledWith(person);
            expect(TypedTransition.calls).toEqual([{with: {mode: "profile", individualUUID: "p1"}}, {to: "/consentNotice", isTyped: true}]);
            expect(view.dispatchAction).not.toHaveBeenCalled();
        });
    });

    it("a pending person opens the Consent section for a user who may only view them, never Capture consent", () => {
        const view = fakeView({canCapture: false});
        onConsentStatusPress(view, person, statuses.Missing);
        expect(openedCapture()).toBe(false);
        expect(view.dispatchAction).toHaveBeenCalledWith(DashboardActions.ON_CONSENT_CLICK);
    });

    it("given and withdrawn open the Consent section, even for a user who may capture a withdrawn person's consent", () => {
        [statuses.Given, statuses.Withdrawn].forEach((status) => {
            const view = fakeView({canCapture: true});
            onConsentStatusPress(view, person, status);
            expect(openedCapture()).toBe(false);
            expect(view.dispatchAction).toHaveBeenCalledWith(DashboardActions.ON_CONSENT_CLICK);
        });
    });

    it("asks for a sync, and opens nothing, when the live notice is not on the phone", () => {
        const view = fakeView({document: null});
        onConsentStatusPress(view, person, statuses.Missing);
        expect(view.handleError).toHaveBeenCalledWith({syncRequiredError: "consentNoticeNotSynced"});
        expect(TypedTransition.calls).toEqual([]);
    });
});

describe("the dashboard opening the Consent section", () => {
    const SubjectDashboardViewActions = require("../../../src/action/program/SubjectDashboardViewActions").default;

    it("switches to the profile tab and asks the section to open, again on every tap", () => {
        const first = SubjectDashboardViewActions.onConsentClick({program: true, individualProfile: false, history: false});
        expect(first).toEqual(expect.objectContaining({individualProfile: true, program: false, history: false, consentOpenRequest: 1}));
        expect(SubjectDashboardViewActions.onConsentClick(first).consentOpenRequest).toBe(2);
    });

    it("opens the section when the dashboard is opened with openConsent, and not otherwise", () => {
        const services = new Map([
            [require("../../../src/service/UserInfoService").default, {getUserSettings: () => ({})}],
            [require("../../../src/service/program/ProgramService").default, {programsAvailable: true}],
            [require("../../../src/service/IndividualService").default, {findByUUID: () => ({subjectType: {}})}],
            [require("../../../src/service/PrivilegeService").default, {displayProgramTab: () => true, hasAnyGeneralEncounters: () => false}],
        ]);
        const context = {get: (k) => services.get(k)};
        expect(SubjectDashboardViewActions.onLoad({}, {individualUUID: "p1", tab: 1, openConsent: true}, context))
            .toEqual(expect.objectContaining({individualProfile: true, consentOpenRequest: 1}));
        expect(SubjectDashboardViewActions.onLoad({consentOpenRequest: 3}, {individualUUID: "p1", tab: 1}, context).consentOpenRequest).toBeNull();
    });
});
