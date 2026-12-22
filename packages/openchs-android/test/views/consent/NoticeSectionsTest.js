import React from "react";
import {Text, ScrollView, StyleSheet} from "react-native";
import TestRenderer from "react-test-renderer";
import _ from "lodash";
import {sections as sampleSections} from "./fixtures/noticeDocument";

// Notice text is drawn with React Native's own Text, so no native-base theme line height can
// clip Indic marks. Any use of native-base here would fail the test.
jest.doMock("native-base", () => {
    const NativeBaseText = () => { throw new Error("NoticeSections must not draw with native-base Text"); };
    return {__esModule: true, View: NativeBaseText, Text: NativeBaseText};
});
const NoticeSections = require("../../../src/views/consent/NoticeSections").default;

const render = (sections) => TestRenderer.create(<NoticeSections sections={sections}/>);
const texts = (renderer) => renderer.root.findAllByType(Text);
const lines = (renderer) => texts(renderer).map((t) => [].concat(t.props.children).join(""));

describe("NoticeSections", () => {
    it("shows a section's heading, then its paragraphs, then its list items, in order", () => {
        const renderer = render([{
            heading: "Who we share it with",
            paragraphs: ["We share your information only with:"],
            items: ["Samanvay Research and Development Foundation"]
        }]);
        expect(lines(renderer)).toEqual(["Who we share it with", "We share your information only with:", "• Samanvay Research and Development Foundation"]);
    });

    it("skips a heading that is null rather than drawing it", () => {
        const renderer = render([{heading: null, paragraphs: ["Notice version 2026.1.0 · Person · Asha Trust"], items: []}]);
        expect(lines(renderer)).toEqual(["Notice version 2026.1.0 · Person · Asha Trust"]);
    });

    it("draws a section that has only a heading", () => {
        expect(lines(render([{heading: "What we collect and why", paragraphs: [], items: []}]))).toEqual(["What we collect and why"]);
    });

    it("shows the text exactly as written, with no markup read into it", () => {
        const url = "https://ashatrust.org/" + "a".repeat(200);
        const written = ["Read <b>this</b> and **that**", "First line\nSecond line", url];
        const renderer = render([{heading: "<i>Rights</i>", paragraphs: written, items: ["**item**"]}]);
        expect(lines(renderer)).toEqual(["<i>Rights</i>", ...written, "• **item**"]);
        texts(renderer).forEach((t) => {
            expect(typeof [].concat(t.props.children).join("")).toBe("string");
            expect(t.props.numberOfLines).toBeUndefined();
        });
    });

    it("leaves scrolling to the host screen and lets long text wrap", () => {
        const renderer = render(sampleSections);
        expect(renderer.root.findAllByType(ScrollView)).toHaveLength(0);
        texts(renderer).forEach((t) => {
            const style = StyleSheet.flatten(t.props.style) || {};
            expect(style.lineHeight).toBeUndefined();
        });
    });

    it("draws nothing, without failing, when there are no sections", () => {
        expect(texts(render([]))).toHaveLength(0);
        expect(texts(render(undefined))).toHaveLength(0);
    });

    it("draws every string of the sample notice once", () => {
        const expected = _.flatMap(sampleSections, (s) => [
            ...(s.heading === null ? [] : [s.heading]),
            ...s.paragraphs,
            ...s.items.map((i) => "• " + i)
        ]);
        expect(lines(render(sampleSections))).toEqual(expected);
        expect(lines(render(sampleSections))).not.toContain("null");
    });

    it("accepts array-like paragraph and item lists", () => {
        const renderer = render({0: {heading: "H", paragraphs: {0: "p", length: 1}, items: {0: "i", length: 1}}, length: 1});
        expect(lines(renderer)).toEqual(["H", "p", "• i"]);
    });

    it("skips a list item that is null or undefined rather than drawing it as null", () => {
        const renderer = render([{heading: "H", paragraphs: [], items: ["a", null, undefined, "b"]}]);
        expect(lines(renderer)).toEqual(["H", "• a", "• b"]);
    });

    it("skips a heading that is an empty string rather than drawing an empty line", () => {
        const renderer = render([{heading: "", paragraphs: ["p"], items: []}]);
        expect(lines(renderer)).toEqual(["p"]);
    });

    it("skips a section that is null or undefined without failing", () => {
        const renderer = render([null, {heading: "H", paragraphs: [], items: []}, undefined]);
        expect(lines(renderer)).toEqual(["H"]);
    });
});
