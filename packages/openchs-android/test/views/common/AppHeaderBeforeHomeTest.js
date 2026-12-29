/**
 * avni-client#2285: Home on a page that holds a consent first lets the page delete the consent's files nothing keeps,
 * with or without the "go home?" question.
 *
 * Run: npx jest --selectProjects unit --testPathPattern AppHeaderBeforeHomeTest
 */
jest.mock("../../../src/utility/CHSNavigator", () => ({__esModule: true, default: {goHome: jest.fn()}}));
jest.mock("../../../src/views/SyncComponent", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/beneficiaryMode/ExitBeneficiaryModeButton", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/utility/Analytics", () => ({logEvent: jest.fn(), firebaseEvents: {ABORT_FORM: "abort"}}));
jest.mock("../../../src/views/comment/CommentResolveButton", () => ({__esModule: true, default: () => null}));

import {Alert} from "react-native";
import AppHeader from "../../../src/views/common/AppHeader";
import CHSNavigator from "../../../src/utility/CHSNavigator";

const header = (props) => {
    const view = Object.create(AppHeader.prototype);
    view.props = props;
    view._i18n = {t: (k) => k};
    view.dispatchAction = jest.fn();
    view.getService = () => ({getUserSettings: () => ({})});
    return view;
};

beforeEach(() => {
    CHSNavigator.goHome.mockClear();
    jest.spyOn(Alert, "alert").mockImplementation(() => {});
});
afterEach(() => Alert.alert.mockRestore());

describe("Home", () => {
    it("runs the page's beforeHome before going home", () => {
        const order = [];
        CHSNavigator.goHome.mockImplementation(() => order.push("home"));
        header({beforeHome: () => order.push("beforeHome")}).onHome();
        expect(order).toEqual(["beforeHome", "home"]);
    });

    it("after the warning, only on Yes", () => {
        const beforeHome = jest.fn();
        header({beforeHome, displayHomePressWarning: true}).onHome();
        expect(beforeHome).not.toHaveBeenCalled();
        Alert.alert.mock.calls[0][2].find((b) => b.text === "yes").onPress();
        expect(beforeHome).toHaveBeenCalledTimes(1);
        expect(CHSNavigator.goHome).toHaveBeenCalledTimes(1);
    });

    it("goes home as before without one", () => {
        header({}).onHome();
        expect(CHSNavigator.goHome).toHaveBeenCalledTimes(1);
    });
});
