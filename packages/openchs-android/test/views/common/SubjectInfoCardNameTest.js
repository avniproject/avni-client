jest.mock("../../../src/utility/CHSNavigator", () => ({__esModule: true, default: {}}));

import {StyleSheet} from "react-native";
import SubjectInfoCard from "../../../src/views/common/SubjectInfoCard";

// avni-client#2281: on some phones the list showed "AN/" for a household named "AN/10/132".
// A custom lineHeight sends the name through React Native's measure path that lays the text
// out at exactly its own width, and a box sized to that width leaves no slack. A font that
// needs a pixel more breaks the line at "/", and the one-line row hides the rest.
describe("SubjectInfoCard name in a list", () => {
    const household = {
        uuid: "h1",
        voided: false,
        subjectType: {name: "Household"},
        getTranslatedNameString: () => "AN/10/132",
        isPerson: () => false,
        nonVoidedEnrolments: () => [],
        lowestTwoLevelAddress: () => "Ansar nagar",
    };
    const card = () => SubjectInfoCard.prototype.render.call({
        I18n: {t: (key) => key},
        renderCustomSearchResultFields: () => [],
        props: {individual: household, hideEnrolments: true},
        orgConfigService: {getCustomSearchResultConceptsForSubjectType: () => []},
    });
    const nameText = () => {
        const cardContent = card().props.children[1];
        return cardContent.props.children[0];
    };

    it("sets no custom line height on the name, so it is measured as one plain line", () => {
        expect(StyleSheet.flatten(nameText().props.style).lineHeight).toBeUndefined();
    });

    it("stretches the name across the card, so a phone that draws it a little wider still has room", () => {
        expect(StyleSheet.flatten(nameText().props.style).alignSelf).toBe("stretch");
    });
});
