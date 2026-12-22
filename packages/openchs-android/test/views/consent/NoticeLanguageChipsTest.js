import React from "react";
import {Text, View, StyleSheet, TouchableOpacity} from "react-native";
import TestRenderer, {act} from "react-test-renderer";

jest.doMock("native-base", () => {
    const RN = require("react-native");
    return {__esModule: true, View: RN.View, Text: RN.Text};
});
const AnyChip = require("../../../src/views/primitives/AnyChip").default;
const NoticeLanguageChips = require("../../../src/views/consent/NoticeLanguageChips").default;

const allLocales = require("../../../config/AvailableLocales.json").map((l) => l.locale);
const render = (props) => TestRenderer.create(<NoticeLanguageChips onChange={() => {}} {...props}/>);
const chips = (renderer) => renderer.root.findAllByType(AnyChip);

describe("NoticeLanguageChips", () => {
    it("lists only the notice's complete languages", () => {
        const labels = chips(render({completeLanguages: ["en", "hi_IN"], shownLanguage: "en"})).map((c) => c.props.label);
        expect(labels).toEqual(["English", "Hindi"]);
        expect(labels).not.toContain("Kannada");
    });

    it("marks the language being shown as active", () => {
        const [english, hindi] = chips(render({completeLanguages: ["en", "hi_IN"], shownLanguage: "hi_IN"}));
        expect(hindi.props.active).toBe(true);
        expect(english.props.active).toBe(false);
    });

    it("passes the picked language up", () => {
        const onChange = jest.fn();
        const hindi = chips(render({completeLanguages: ["en", "hi_IN"], shownLanguage: "en", onChange}))[1];
        act(() => hindi.props.onPress());
        expect(onChange).toHaveBeenCalledWith("hi_IN");
    });

    it("shows no switch when the notice has one language or none", () => {
        expect(render({completeLanguages: ["en"], shownLanguage: "en"}).toJSON()).toBeNull();
        expect(render({completeLanguages: [], shownLanguage: "en"}).toJSON()).toBeNull();
        expect(render({shownLanguage: "en"}).toJSON()).toBeNull();
    });

    it("labels an unknown code with the code itself", () => {
        const labels = chips(render({completeLanguages: ["en", "xx_IN"], shownLanguage: "en"})).map((c) => c.props.label);
        expect(labels).toEqual(["English", "xx_IN"]);
    });

    it("wraps the row so every language fits a small screen", () => {
        const renderer = render({completeLanguages: allLocales, shownLanguage: "en"});
        expect(chips(renderer)).toHaveLength(allLocales.length);
        const row = renderer.root.findAllByType(View).find((v) => v.props.testID === "notice-language-chips");
        expect(StyleSheet.flatten(row.props.style)).toEqual(expect.objectContaining({flexDirection: "row", flexWrap: "wrap"}));
    });

    it("accepts an array-like list of complete languages", () => {
        const labels = chips(render({completeLanguages: {0: "en", 1: "hi_IN", length: 2}, shownLanguage: "en"})).map((c) => c.props.label);
        expect(labels).toEqual(["English", "Hindi"]);
    });

    it("gives each chip a touch area of at least 44dp", () => {
        const [chip] = chips(render({completeLanguages: ["en", "hi_IN"], shownLanguage: "en"}));
        const slop = chip.props.hitSlop;
        expect(slop).toBeDefined();
        const chipHeight = 28;
        expect(chipHeight + slop.top + slop.bottom).toBeGreaterThanOrEqual(44);
        const touchable = chip.findByType(TouchableOpacity);
        expect(touchable.props.hitSlop).toEqual(slop);
    });
});
