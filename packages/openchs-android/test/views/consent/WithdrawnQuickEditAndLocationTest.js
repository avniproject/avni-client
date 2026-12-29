/**
 * avni-client#2288: for a withdrawn person the per-page quick edit link and Capture location look disabled and do
 * nothing. Both read the guard's own decision through one helper.
 *
 * Run: npx jest --selectProjects unit --testPathPattern WithdrawnQuickEditAndLocationTest
 */
jest.mock("../../../src/service/consent/ConsentGuard", () => ({
    allowsDataEntry: jest.fn(),
    refuseIfWithdrawn: jest.fn(),
}));
jest.mock("native-base", () => {
    const RN = require("react-native");
    return {__esModule: true, View: RN.View, Text: RN.Text};
});

import React from "react";
import TestRenderer from "react-test-renderer";
import {allowsDataEntry} from "../../../src/service/consent/ConsentGuard";
import {dataEntryDisabled} from "../../../src/views/consent/RegistrationEditAction";
import QuickEditLink from "../../../src/views/common/QuickEditLink";
import Colors from "../../../src/views/primitives/Colors";

describe("dataEntryDisabled", () => {
    it("is true while the guard refuses and false when it allows", () => {
        allowsDataEntry.mockReturnValue({allowed: false, message: "withdrawn"});
        expect(dataEntryDisabled({uuid: "p1"}, () => null)).toBe(true);
        allowsDataEntry.mockReturnValue({allowed: true});
        expect(dataEntryDisabled({uuid: "p1"}, () => null)).toBe(false);
    });
});

describe("QuickEditLink", () => {
    const render = (props) => TestRenderer.create(<QuickEditLink label="edit" onPress={props.onPress || jest.fn()} {...props}/>);

    it("is grey and not pressable when disabled", () => {
        const tree = render({disabled: true});
        expect(tree.root.findAll((n) => n.props.style && n.props.style.color === Colors.DisabledButtonColor).length).toBeGreaterThan(0);
        expect(tree.root.findAll((n) => n.props.disabled === true).length).toBeGreaterThan(0);
    });

    it("is active and presses through when enabled", () => {
        const onPress = jest.fn();
        const tree = render({onPress});
        expect(tree.root.findAll((n) => n.props.style && n.props.style.color === Colors.ActionButtonColor).length).toBeGreaterThan(0);
        tree.root.findAll((n) => typeof n.props.onPress === "function")[0].props.onPress();
        expect(onPress).toHaveBeenCalledTimes(1);
    });
});
