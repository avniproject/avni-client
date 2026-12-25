/**
 * avni-client#2288: on a withdrawn person's profile the registration Edit button looks disabled (grey) and does
 * nothing when pressed. It reads the guard's own decision, so it turns active again once a new consent is captured.
 *
 * Run: npx jest --selectProjects unit --testPathPattern WithdrawnEditButtonTest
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
import {registrationEditAction} from "../../../src/views/consent/RegistrationEditAction";
import ContextActionButton from "../../../src/views/primitives/ContextActionButton";
import Colors from "../../../src/views/primitives/Colors";
import ServiceContext from "../../../src/framework/context/ServiceContext";

const getService = () => null;

describe("registration Edit button for a withdrawn person", () => {
    beforeEach(() => jest.clearAllMocks());

    it("is disabled, and does nothing when pressed, while the guard refuses", () => {
        allowsDataEntry.mockReturnValue({allowed: false, message: "withdrawn"});
        const onEdit = jest.fn();
        const action = registrationEditAction({uuid: "p1"}, getService, onEdit);
        expect(action.labelKey).toBe("edit");
        expect(action.disabled).toBe(true);
        action.onPressFunc();
        expect(onEdit).not.toHaveBeenCalled();
    });

    it("is active again when the guard allows, as after a new consent", () => {
        allowsDataEntry.mockReturnValue({allowed: true});
        const onEdit = jest.fn();
        const action = registrationEditAction({uuid: "p1"}, getService, onEdit);
        expect(action.disabled).toBe(false);
        action.onPressFunc();
        expect(onEdit).toHaveBeenCalledTimes(1);
    });
});

describe("ContextActionButton disabled", () => {
    const context = {getService: () => ({getI18n: () => ({t: (key) => key})}), getStore: jest.fn(), getDB: jest.fn()};
    const render = (props) => TestRenderer.create(
        <ServiceContext.Provider value={context}>
            <ContextActionButton labelKey="edit" onPress={jest.fn()} textColor="#123456" {...props}/>
        </ServiceContext.Provider>);

    it("uses the app's disabled button colour and ignores presses", () => {
        const onPress = jest.fn();
        const tree = render({disabled: true, onPress});
        const text = tree.root.findAll((n) => n.props.style && n.props.style.color === Colors.DisabledButtonColor);
        expect(text.length).toBeGreaterThan(0);
        const pressable = tree.root.findAll((n) => n.props.disabled === true && typeof n.props.onPress === "function");
        expect(pressable.length).toBeGreaterThan(0);
    });

    it("keeps its own colour when not disabled", () => {
        const tree = render({});
        expect(tree.root.findAll((n) => n.props.style && n.props.style.color === "#123456").length).toBeGreaterThan(0);
    });
});
