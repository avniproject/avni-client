/**
 * avni-client#2287: the withdrawal screen. The withdrawal sections of the newest notice, or a line saying the
 * withdrawal will be recorded; nothing to fill in; after saving, the person's profile reopens with the new status.
 *
 * Run: npx jest --selectProjects unit --testPathPattern WithdrawalNoticeViewTest
 */
jest.mock("../../../src/utility/Analytics", () => ({logEvent: jest.fn(), logScreenNavigation: jest.fn(), firebaseEvents: {ABORT_FORM: "abort"}}));
jest.mock("../../../src/views/common/AppHeader", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/common/CHSContainer", () => {
    const React = require("react");
    const {View} = require("react-native");
    return {__esModule: true, default: ({children}) => React.createElement(View, null, children)};
});
jest.mock("../../../src/views/consent/ConsentStepNavigation", () => ({returnToProfile: jest.fn()}));

import React from "react";
import {Alert, Text, TextInput, TouchableOpacity} from "react-native";
import TestRenderer, {act} from "react-test-renderer";
import ServiceContext from "../../../src/framework/context/ServiceContext";
import UserInfoService from "../../../src/service/UserInfoService";
import NoticeDisplay from "../../../src/views/consent/NoticeDisplay";
import WithdrawalNoticeView from "../../../src/views/consent/WithdrawalNoticeView";
import {WITHDRAWAL_PATH} from "../../../src/views/consent/ConsentPaths";
import {WITHDRAWAL_KEYS} from "../../../src/views/consent/WithdrawalScreen";
import {returnToProfile} from "../../../src/views/consent/ConsentStepNavigation";
import MessageService from "../../../src/service/MessageService";

const I18n = {t: (key, params) => (params ? `${key}${JSON.stringify(params)}` : key)};
const person = {uuid: "p1", nameString: "Asha", subjectType: {uuid: "st"}};
const shown = {notice: {uuid: "v2"}, language: "en", completeLanguages: ["en"], sections: [], withdrawalSections: [{heading: "Withdrawing your consent", paragraphs: [], items: []}]};

const render = ({document = shown, saveThrows = false, found = true} = {}) => {
    const noticeService = {withdrawalDocumentFor: jest.fn(() => document)};
    const consentService = {
        findByUUID: jest.fn(() => found ? person : null),
        canWithdraw: jest.fn(() => true),
        statusFor: jest.fn(() => ({status: "Active"})),
        withdrawalFieldsFor: jest.fn(() => ({})),
        buildWithdrawal: jest.fn(() => ({uuid: "w1"})),
        saveWithdrawal: jest.fn((p, w) => { if (saveThrows) throw new Error("disk full"); return w; }),
    };
    const services = new Map([
        ["consentService", consentService],
        ["publishedConsentNoticeService", noticeService],
        [UserInfoService, {getUserSettings: () => ({locale: "ka_IN"})}],
        [MessageService, {getI18n: () => I18n}],
    ]);
    const context = {getService: (key) => services.get(key), getStore: () => ({}), navigator: () => ({})};
    let renderer;
    act(() => {
        renderer = TestRenderer.create(<ServiceContext.Provider value={context}><WithdrawalNoticeView individualUUID="p1"/></ServiceContext.Provider>);
    });
    return {renderer, consentService, noticeService};
};
const texts = (renderer) => renderer.root.findAllByType(Text).map((t) => [].concat(t.props.children).join(""));
const withdrawButton = (renderer) => renderer.root.findAllByType(TouchableOpacity).find((n) => n.props.testID === "withdraw-consent-button");

beforeEach(() => {
    jest.spyOn(Alert, "alert").mockImplementation(() => {});
    returnToProfile.mockClear();
});
afterEach(() => Alert.alert.mockRestore());

describe("the withdrawal screen", () => {
    it("is reached by its own path", () => {
        expect(WithdrawalNoticeView.path()).toBe(WITHDRAWAL_PATH);
    });

    it("shows the withdrawal sections of the newest notice, in the phone's language rule, and no input fields", () => {
        const {renderer, noticeService} = render();
        const display = renderer.root.findByType(NoticeDisplay);
        expect(display.props.kind).toBe("withdrawal");
        expect(display.props.document).toBe(shown);
        expect(noticeService.withdrawalDocumentFor).toHaveBeenCalledWith(person.subjectType, "ka_IN", null);
        expect(renderer.root.findAllByType(TextInput)).toEqual([]);
        expect(texts(renderer)).toContain("Withdrawing your consent");
        expect(texts(renderer)).not.toContain(WITHDRAWAL_KEYS.noNotice);
    });

    it("shows 'Your withdrawal will be recorded' with no notice on the phone", () => {
        const {renderer} = render({document: null});
        expect(renderer.root.findAllByType(Text).find((n) => n.props.testID === "withdrawal-no-notice").props.children).toBe(WITHDRAWAL_KEYS.noNotice);
        expect(renderer.root.findAllByType(NoticeDisplay).filter((d) => d.props.document)).toEqual([]);
    });

    it("shows the notice again in the language picked", () => {
        const {renderer, noticeService} = render();
        act(() => renderer.root.findByType(NoticeDisplay).props.onLanguageChange("en"));
        expect(noticeService.withdrawalDocumentFor).toHaveBeenLastCalledWith(person.subjectType, "ka_IN", "en");
    });

    it("asks once however often Withdraw is pressed, and after Yes reopens the profile saying the consent is withdrawn", () => {
        const {renderer, consentService} = render();
        act(() => withdrawButton(renderer).props.onPress());
        act(() => withdrawButton(renderer).props.onPress());
        expect(Alert.alert).toHaveBeenCalledTimes(1);
        const [title, , buttons] = Alert.alert.mock.calls[0];
        expect(title).toBe(WITHDRAWAL_KEYS.confirmTitle);
        act(() => buttons.find((b) => b.text === "yes").onPress());
        act(() => buttons.find((b) => b.text === "yes").onPress());
        expect(consentService.saveWithdrawal).toHaveBeenCalledTimes(1);
        expect(consentService.buildWithdrawal.mock.calls[0][2]).toBe(shown);
        expect(returnToProfile).toHaveBeenCalledTimes(1);
        expect(returnToProfile.mock.calls[0].slice(1)).toEqual(["p1", WITHDRAWAL_KEYS.saved]);
    });

    it("a failed save tells the worker, stays on the screen, and Withdraw works again", () => {
        const {renderer, consentService} = render({saveThrows: true});
        act(() => withdrawButton(renderer).props.onPress());
        act(() => Alert.alert.mock.calls[0][2].find((b) => b.text === "yes").onPress());
        expect(returnToProfile).not.toHaveBeenCalled();
        expect(Alert.alert.mock.calls[1].slice(0, 2)).toEqual(["validationError", WITHDRAWAL_KEYS.saveFailed]);
        consentService.saveWithdrawal.mockImplementation((p, w) => w);
        act(() => withdrawButton(renderer).props.onPress());
        expect(Alert.alert).toHaveBeenCalledTimes(3);
        act(() => Alert.alert.mock.calls[2][2].find((b) => b.text === "yes").onPress());
        expect(returnToProfile).toHaveBeenCalledTimes(1);
    });

    it("says the consent changed, and saves nothing, when the person can no longer be found", () => {
        const {renderer, consentService} = render({found: false});
        act(() => withdrawButton(renderer).props.onPress());
        expect(Alert.alert).toHaveBeenCalledTimes(1);
        expect(Alert.alert.mock.calls[0].slice(0, 2)).toEqual(["validationError", WITHDRAWAL_KEYS.changed]);
        expect(consentService.saveWithdrawal).not.toHaveBeenCalled();
        expect(returnToProfile).not.toHaveBeenCalled();
    });

    it("No saves nothing and leaves the screen as it was", () => {
        const {renderer, consentService} = render();
        act(() => withdrawButton(renderer).props.onPress());
        act(() => Alert.alert.mock.calls[0][2].find((b) => b.text === "no").onPress());
        expect(consentService.saveWithdrawal).not.toHaveBeenCalled();
        expect(returnToProfile).not.toHaveBeenCalled();
        act(() => withdrawButton(renderer).props.onPress());
        expect(Alert.alert).toHaveBeenCalledTimes(2);
    });

    it("the Withdraw button is the cancelled-visit red", () => {
        const {renderer} = render();
        const Colors = require("../../../src/views/primitives/Colors").default;
        expect(JSON.stringify(withdrawButton(renderer).props.style)).toContain(Colors.CancelledVisitColor);
        expect(withdrawButton(renderer).type).toBe(TouchableOpacity);
    });
});
