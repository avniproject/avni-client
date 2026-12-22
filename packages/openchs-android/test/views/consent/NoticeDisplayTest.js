import React from "react";
import {Text} from "react-native";
import TestRenderer, {act} from "react-test-renderer";
import {chooseNoticeLanguage} from "../../../src/utility/NoticeLanguage";
import {sections, withdrawalSections, hindiSections} from "./fixtures/noticeDocument";

jest.doMock("native-base", () => {
    const RN = require("react-native");
    return {__esModule: true, View: RN.View, Text: RN.Text};
});
const AnyChip = require("../../../src/views/primitives/AnyChip").default;
const NoticeDisplay = require("../../../src/views/consent/NoticeDisplay").default;

// Stands in for #2278's PublishedConsentNoticeService.documentFor: same rule, same document shape.
const notice = {
    completeLanguages: ["en", "hi_IN"],
    documents: {en: {sections, withdrawalSections}, hi_IN: {sections: hindiSections, withdrawalSections: hindiSections}}
};
const documentFor = (aNotice, appLocale, chosenLocale) => {
    const language = chooseNoticeLanguage(appLocale, aNotice.completeLanguages, chosenLocale);
    return {notice: aNotice, language, completeLanguages: aNotice.completeLanguages, ...aNotice.documents[language]};
};
const lines = (renderer) => renderer.root.findAllByType(Text).map((t) => [].concat(t.props.children).join(""));
const contentLines = (renderer) => {
    const chipLabels = renderer.root.findAllByType(AnyChip).map((c) => c.props.label);
    return lines(renderer).filter((line) => !chipLabels.includes(line));
};

describe("NoticeDisplay", () => {
    it("draws the consent sections for a consent notice", () => {
        const renderer = TestRenderer.create(<NoticeDisplay document={documentFor(notice, "en")} kind="consent" onLanguageChange={() => {}}/>);
        expect(contentLines(renderer)).toContain("Before we register you");
        expect(contentLines(renderer)).not.toContain("Withdrawing your consent");
    });

    it("draws the withdrawal sections with the same display", () => {
        const renderer = TestRenderer.create(<NoticeDisplay document={documentFor(notice, "en")} kind="withdrawal" onLanguageChange={() => {}}/>);
        expect(contentLines(renderer)).toContain("Withdrawing your consent");
        expect(contentLines(renderer)).not.toContain("Before we register you");
    });

    it("passes a picked language up, and the host shows the notice wholly in it", () => {
        const shown = [];
        class Host extends React.Component {
            state = {document: documentFor(notice, "en")};
            render() {
                shown.push(this.state.document.language);
                return <NoticeDisplay document={this.state.document} kind="consent"
                                      onLanguageChange={(locale) => this.setState({document: documentFor(notice, "en", locale)})}/>;
            }
        }
        const renderer = TestRenderer.create(<Host/>);
        const chips = renderer.root.findAllByType(AnyChip);
        expect(chips.find((c) => c.props.label === "English").props.active).toBe(true);
        act(() => chips.find((c) => c.props.label === "Hindi").props.onPress());
        expect(shown).toEqual(["en", "hi_IN"]);
        expect(contentLines(renderer)).toEqual(["पंजीकरण से पहले", "आशा ट्रस्ट आपकी अनुमति मांग रहा है।"]);
        expect(renderer.root.findAllByType(AnyChip).find((c) => c.props.label === "Hindi").props.active).toBe(true);
    });

    it("shows no switch and English when the app language is not complete", () => {
        const englishOnly = {...notice, completeLanguages: ["en"]};
        const document = documentFor(englishOnly, "ka_IN");
        const renderer = TestRenderer.create(<NoticeDisplay document={document} kind="consent" onLanguageChange={() => {}}/>);
        expect(document.language).toBe("en");
        expect(renderer.root.findAllByType(AnyChip)).toHaveLength(0);
        expect(contentLines(renderer)).toContain("Before we register you");
    });

    it("draws nothing when there is no document", () => {
        expect(TestRenderer.create(<NoticeDisplay document={null} kind="consent" onLanguageChange={() => {}}/>).toJSON()).toBeNull();
    });
});
