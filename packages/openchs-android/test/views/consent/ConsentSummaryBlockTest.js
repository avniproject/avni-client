/**
 * avni-client#2285: the registration summary opens with a folded "Consent given · <version>" block that unfolds to the
 * signer, the guardian details, the evidence answers and the consent date. Both register flows hand the consent over.
 *
 * Run: npx jest --selectProjects unit --testPathPattern ConsentSummaryBlockTest
 */
jest.mock("../../../src/views/common/Observations", () => {
    const React = require("react");
    const {Text} = require("react-native");
    return {__esModule: true, default: (props) => React.createElement(Text, null, `evidence:${props.observations.length}`)};
});
jest.mock("../../../src/utility/CHSNavigator", () => ({__esModule: true, default: {navigateToSystemsRecommendationView: jest.fn()}}));
jest.mock("../../../src/utility/bugsnag", () => ({__esModule: true, default: {notify: jest.fn()}}));
jest.mock("../../../src/utility/Analytics", () => ({logEvent: jest.fn(), firebaseEvents: {}}));
jest.mock("../../../src/views/individual/PersonRegisterFormView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/subject/SubjectRegisterFormView", () => ({__esModule: true, default: () => null}));

import React from "react";
import {Text, TouchableOpacity} from "react-native";
import TestRenderer, {act} from "react-test-renderer";
import {WorkItem, WorkList, WorkLists} from "avni-models";
import ConsentSummaryBlock from "../../../src/views/consent/ConsentSummaryBlock";
import CHSNavigator from "../../../src/utility/CHSNavigator";
import PersonRegisterViewsMixin from "../../../src/views/individual/PersonRegisterViewsMixin";
import SubjectRegisterViewsMixin from "../../../src/views/subject/SubjectRegisterViewsMixin";

const I18n = {t: (key, params) => (params && params.versionLabel ? `${key}|${params.versionLabel}` : key)};
const parentDraft = {
    publishedNoticeUuid: "n-1", noticeLanguage: "en", versionLabel: "2026.1",
    signer: "PARENT_OR_GUARDIAN_OF_MINOR", guardianName: "Asha", guardianRelationship: "Mother", guardianPhone: "9999",
    guardianIdentifiedBy: "ID_SEEN", guardianIdentifiedByNote: null, guardianshipBasis: null, reviewFlagged: true,
    fieldWorkerConfirmed: true, consentDate: new Date("2026-12-23T00:00:00"), observations: [{}, {}],
};
const lines = (renderer) => renderer.root.findAllByType(Text).map((t) => [].concat(t.props.children).join(""));
const expand = (renderer) => act(() => renderer.root.findByType(TouchableOpacity).props.onPress());

describe("the consent block on the summary", () => {
    it("is folded by default, showing only that consent was given and the version", () => {
        const renderer = TestRenderer.create(<ConsentSummaryBlock consentDraft={parentDraft} I18n={I18n}/>);
        expect(lines(renderer)).toEqual(["consentGivenSummary|2026.1"]);
    });

    it("unfolds to the signer, the guardian, how identified, the phone, Needs review, the evidence and the date", () => {
        const renderer = TestRenderer.create(<ConsentSummaryBlock consentDraft={parentDraft} I18n={I18n}/>);
        expand(renderer);
        const shown = lines(renderer).join("\n");
        ["consentSigner_PARENT_OR_GUARDIAN_OF_MINOR", "Asha", "Mother", "consentIdentifiedBy_ID_SEEN", "9999", "consentNeedsReview", "evidence:2", "23-12-2026"]
            .forEach((text) => expect([text, shown.includes(text)]).toEqual([text, true]));
    });

    it("shows no guardian rows for a person consenting for themselves", () => {
        const self = {...parentDraft, signer: "SELF", guardianName: null, guardianRelationship: null, guardianPhone: null, guardianIdentifiedBy: null, reviewFlagged: false};
        const renderer = TestRenderer.create(<ConsentSummaryBlock consentDraft={self} I18n={I18n}/>);
        expand(renderer);
        const shown = lines(renderer).join("\n");
        expect(shown).toContain("consentSigner_SELF");
        ["consentGuardianName", "consentGuardianRelationship", "consentNeedsReview"].forEach((key) => expect(shown).not.toContain(key));
    });

    it("shows nothing without a consent", () => {
        expect(TestRenderer.create(<ConsentSummaryBlock consentDraft={null} I18n={I18n}/>).toJSON()).toBeNull();
    });
});

describe("both registrations hand the consent to the summary", () => {
    const fakeEntity = () => ({uuid: "e", observations: [], isRejectedEntity: () => false, latestEntityApprovalStatus: undefined});
    [["person", PersonRegisterViewsMixin, "individual"], ["subject", SubjectRegisterViewsMixin, "subject"]].forEach(([name, Mixin, key]) => {
        it(`the ${name} registration`, () => {
            CHSNavigator.navigateToSystemsRecommendationView.mockClear();
            const view = {state: {[key]: fakeEntity(), filteredFormElements: []}, I18n: {t: (k) => k}, registrationType: "x"};
            const state = {[key]: fakeEntity(), workListState: {workLists: new WorkLists(new WorkList("w", [new WorkItem("1", WorkItem.type.REGISTRATION, {})]))},
                form: {}, saveDrafts: false, getAffiliatedGroups: () => [], consentDraft: parentDraft};
            Mixin.getNextProps(view).completed(state, [], [], [], []);
            expect(CHSNavigator.navigateToSystemsRecommendationView.mock.calls[0][20]).toBe(parentDraft);
        });
    });
});
