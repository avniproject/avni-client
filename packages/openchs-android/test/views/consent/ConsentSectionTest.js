/**
 * avni-client#2286: the profile tab's Consent section (the current consent, its sync state, any withdrawal, the
 * history newest first, and Capture consent only when allowed) and the banner above the profile.
 *
 * Run: npx jest --selectProjects unit --testPathPattern ConsentSectionTest
 */
jest.doMock("native-base", () => {
    const RN = require("react-native");
    return {__esModule: true, View: RN.View, Text: RN.Text};
});
jest.mock("../../../src/views/consent/ConsentStepNavigation", () => ({openCaptureConsent: jest.fn(), openWithdrawal: jest.fn()}));
jest.mock("../../../src/views/common/Observations", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/common/ObservationsSectionTitle", () => {
    const React = require("react");
    const {Text, View} = require("react-native");
    const Title = ({title, contextActions}) => React.createElement(View, null,
        React.createElement(Text, null, title),
        ...contextActions.map((action, i) => React.createElement(Text, {key: i, onPress: action.onPressFunc}, action.labelKey)));
    return {__esModule: true, default: Title};
});

import React from "react";
import {Text} from "react-native";
import TestRenderer, {act} from "react-test-renderer";
import {ConsentStatus} from "openchs-models";
import Colors from "../../../src/views/primitives/Colors";
import Observations from "../../../src/views/common/Observations";
import ContextAction from "../../../src/views/viewmodel/ContextAction";
import ConsentSection from "../../../src/views/consent/ConsentSection";
import ConsentStatusBanner from "../../../src/views/consent/ConsentStatusBanner";

const {statuses} = ConsentStatus;
const I18n = {t: (key, params) => (params ? `${key}${JSON.stringify(params)}` : key)};
const evidence = [{concept: {uuid: "photo"}}];
const parentConsent = {
    uuid: "c1", publishedNoticeUuid: "v1", noticeLanguage: "hi_IN", consentDate: new Date("2027-02-01"),
    signer: "PARENT_OR_GUARDIAN_OF_MINOR", guardianName: "Ravi", guardianRelationship: "Father", guardianPhone: "9876543210",
    guardianIdentifiedBy: "OTHER", guardianIdentifiedByNote: "Ration card", guardianshipBasis: null, reviewFlagged: true,
    observations: evidence, createdBy: "worker one",
};
const selfConsent = {uuid: "c0", publishedNoticeUuid: "v1", noticeLanguage: "en", consentDate: new Date("2027-01-01"), signer: "SELF", observations: [], createdBy: "worker one"};
const withdrawal = {uuid: "w1", withdrawalDate: new Date("2027-03-01"), requestedBy: "PARENT_OR_GUARDIAN", method: "FIELD_WORKER", createdBy: "worker two"};

const render = ({status = statuses.Given, current = parentConsent, history = [{kind: "consent", record: parentConsent, date: parentConsent.consentDate}],
                    synced = true, contextActions = [], openRequest = 1, consentForm = {name: "Consent form"}} = {}) =>
    TestRenderer.create(<ConsentSection statusResult={{status, current}} history={history} I18n={I18n} form={consentForm}
                                        isSynced={() => synced} versionLabelFor={(uuid) => ({v1: "Version 1"}[uuid])}
                                        contextActions={contextActions} openRequest={openRequest}/>);
const lines = (renderer) => renderer.root.findAllByType(Text).map((t) => [].concat(t.props.children).join(""));
const rowValue = (renderer, label) => {
    const all = lines(renderer);
    return all[all.indexOf(label) + 1];
};

describe("ConsentSection", () => {
    it("is not drawn when consent is off", () => {
        expect(render({status: statuses.NotApplicable, current: null, history: []}).toJSON()).toBeNull();
    });

    it("shows every field of the current consent, including Needs review and the notice language", () => {
        const renderer = render();
        expect(rowValue(renderer, "consentVersion")).toBe("Version 1");
        expect(rowValue(renderer, "consentDate")).toBe("01 Feb 2027");
        expect(rowValue(renderer, "consentGivenBy")).toBe("consentSigner_PARENT_OR_GUARDIAN_OF_MINOR");
        expect(rowValue(renderer, "consentGuardianName")).toBe("Ravi");
        expect(rowValue(renderer, "consentGuardianRelationship")).toBe("Father");
        expect(rowValue(renderer, "consentGuardianPhone")).toBe("9876543210");
        expect(rowValue(renderer, "consentGuardianIdentifiedBy")).toBe("consentIdentifiedBy_OTHER");
        expect(rowValue(renderer, "consentGuardianIdentifiedByNote")).toBe("Ration card");
        expect(lines(renderer)).toContain("consentNeedsReview");
        expect(rowValue(renderer, "consentNoticeLanguage")).toBe("Hindi");
        expect(rowValue(renderer, "consentRecordedBy")).toBe("worker one");
        expect(rowValue(renderer, "consentSyncState")).toBe("consentSynced");
    });

    it("names the version unknown when its notice is no longer on the phone", () => {
        expect(rowValue(render({current: {...parentConsent, publishedNoticeUuid: "gone"}}), "consentVersion")).toBe("consentUnknownVersion");
    });

    it("shows no guardian rows when the person consented for themselves", () => {
        const all = lines(render({current: selfConsent, history: [{kind: "consent", record: selfConsent, date: selfConsent.consentDate}]}));
        expect(all).not.toContain("consentGuardianName");
        expect(all).not.toContain("consentNeedsReview");
    });

    it("says when a consent has not synced yet", () => {
        expect(rowValue(render({synced: false}), "consentSyncState")).toBe("consentNotSyncedYet");
    });

    it("shows the evidence answers with the Consent form, for anyone who can see the person", () => {
        const observations = render().root.findByType(Observations);
        expect(observations.props.observations).toBe(evidence);
        expect(observations.props.form).toEqual({name: "Consent form"});
        expect(observations.props.quickFormEdit).toBeFalsy();
    });

    it("when withdrawn, shows the withdrawal's date, who asked, how, and who recorded it", () => {
        const renderer = render({status: statuses.Withdrawn, current: withdrawal, history: [
            {kind: "withdrawal", record: withdrawal, date: withdrawal.withdrawalDate},
            {kind: "consent", record: parentConsent, date: parentConsent.consentDate},
        ]});
        expect(rowValue(renderer, "consentWithdrawalDate")).toBe("01 Mar 2027");
        expect(rowValue(renderer, "consentWithdrawalRequestedBy")).toBe("consentRequestedBy_PARENT_OR_GUARDIAN");
        expect(rowValue(renderer, "consentWithdrawalMethod")).toBe("consentMethod_FIELD_WORKER");
        expect(rowValue(renderer, "consentRecordedBy")).toBe("worker two");
    });

    it("shows a who-asked or how value it has no words for as it was stored", () => {
        const renderer = render({status: statuses.Withdrawn, current: {...withdrawal, requestedBy: "Self", method: "Verbal"}, history: []});
        expect(rowValue(renderer, "consentWithdrawalRequestedBy")).toBe("Self");
        expect(rowValue(renderer, "consentWithdrawalMethod")).toBe("Verbal");
    });

    it("lists the history in the order given, newest first", () => {
        const renderer = render({history: [
            {kind: "consent", record: parentConsent, date: new Date("2027-04-01")},
            {kind: "withdrawal", record: withdrawal, date: new Date("2027-03-01")},
            {kind: "consent", record: selfConsent, date: new Date("2027-01-01")},
        ]});
        const history = lines(renderer).filter((line) => line.startsWith("consentHistoryEntry"));
        expect(history.map((line) => JSON.parse(line.replace("consentHistoryEntry", "")).date)).toEqual(["01 Apr 2027", "01 Mar 2027", "01 Jan 2027"]);
        expect(history.map((line) => JSON.parse(line.replace("consentHistoryEntry", "")).kind)).toEqual(["consentGiven", "consentWithdrawn", "consentGiven"]);
    });

    it("shows the actions it is given on its title, and none when it is given none", () => {
        const capture = jest.fn();
        expect(lines(render({contextActions: [new ContextAction("consentCapture", capture)]}))).toContain("consentCapture");
        expect(lines(render({contextActions: []}))).not.toContain("consentCapture");
    });

    it("says once that it has opened for a request, so a later return to the tab does not open it again", () => {
        const onOpened = jest.fn();
        const renderer = TestRenderer.create(<ConsentSection statusResult={{status: statuses.Given, current: parentConsent}} history={[]} I18n={I18n}
                                                             isSynced={() => true} versionLabelFor={() => null} contextActions={[]}
                                                             openRequest={1} onOpened={onOpened}/>);
        expect(onOpened).toHaveBeenCalledTimes(1);
        const props = renderer.root.findByType(ConsentSection).props;
        act(() => renderer.update(<ConsentSection {...props} openRequest={null}/>));
        expect(onOpened).toHaveBeenCalledTimes(1);
        act(() => renderer.update(<ConsentSection {...props} openRequest={1}/>));
        expect(onOpened).toHaveBeenCalledTimes(2);
        const folded = jest.fn();
        TestRenderer.create(<ConsentSection {...props} openRequest={null} onOpened={folded}/>);
        expect(folded).not.toHaveBeenCalled();
    });

    it("stays folded until asked to open, and opens on each new request", () => {
        const renderer = render({openRequest: null});
        expect(lines(renderer)).not.toContain("consentVersion");
        const props = renderer.root.findByType(ConsentSection).props;
        act(() => renderer.update(<ConsentSection {...props} openRequest={1}/>));
        expect(lines(renderer)).toContain("consentVersion");
    });
});

describe("ConsentStatusBanner", () => {
    it("shows the message in red, and nothing without one", () => {
        const renderer = TestRenderer.create(<ConsentStatusBanner message="consentBannerMissing"/>);
        const text = renderer.root.findByType(Text);
        expect(text.props.children).toBe("consentBannerMissing");
        expect(TestRenderer.create(<ConsentStatusBanner message={null}/>).toJSON()).toBeNull();
        expect(JSON.stringify(renderer.toJSON())).toContain(Colors.ValidationError);
    });
});

describe("what the profile tab gives the section and the banner", () => {
    const {consentActions, consentProfileProps} = require("../../../src/views/consent/ConsentProfile");
    const person = {uuid: "p1", nameString: "Asha", subjectType: {uuid: "st"}};
    const outdated = {uuid: "c1", publishedNoticeUuid: "v1", consentDate: new Date("2027-02-01")};
    const read = ({canCapture = true, canWithdraw = false, status = statuses.Missing, current = null} = {}) => ({
        individualUUID: "p1", statusResult: {status, current}, history: [], canCapture, canWithdraw,
        versionLabels: {v1: "2027.1"}, syncedUUIDs: ["c1"], form: {name: "Consent form"},
    });
    const fakeTab = () => {
        const getService = jest.fn(() => { throw new Error("the profile tab must not read anything when it draws"); });
        return {context: {getService, navigator: () => ({})}, I18n, handleError: jest.fn()};
    };

    it("offers Capture consent only when the consent read on load allows it", () => {
        expect(consentActions(fakeTab(), person, read({canCapture: false}))).toEqual([]);
        const tab = fakeTab();
        const actions = consentActions(tab, person, read({canCapture: true}));
        expect(actions.map((a) => a.labelKey)).toEqual(["consentCapture"]);
        actions[0].onPressFunc();
        expect(require("../../../src/views/consent/ConsentStepNavigation").openCaptureConsent).toHaveBeenCalledWith(tab, person);
    });

    it("offers Withdraw consent only when the consent read on load allows it (#2287)", () => {
        const given = {status: statuses.Given, current: outdated, canCapture: false};
        expect(consentActions(fakeTab(), person, read({...given, canWithdraw: false}))).toEqual([]);
        const tab = fakeTab();
        const actions = consentActions(tab, person, read({...given, canWithdraw: true}));
        expect(actions.map((a) => a.labelKey)).toEqual(["consentWithdraw"]);
        actions[0].onPressFunc();
        expect(require("../../../src/views/consent/ConsentStepNavigation").openWithdrawal).toHaveBeenCalledWith(tab, person);
        expect(consentActions(fakeTab(), person, read({status: statuses.Outdated, current: outdated, canCapture: true, canWithdraw: true})).map((a) => a.labelKey))
            .toEqual(["consentCapture", "consentWithdraw"]);
    });

    it("never offers Withdraw consent where consent is off, nor to a voided person", () => {
        expect(consentActions(fakeTab(), person, read({status: statuses.NotApplicable, canCapture: false, canWithdraw: true}))).toEqual([]);
        const voided = {...person, voided: true};
        expect(consentProfileProps(fakeTab(), voided, read({status: statuses.Given, current: outdated, canCapture: false, canWithdraw: true})).section.contextActions).toEqual([]);
    });

    it("gives the banner the reason, and the section the status, history and Consent form, without reading anything", () => {
        const props = consentProfileProps(fakeTab(), person, read());
        expect(props.banner).toBe(`consentBannerMissing${JSON.stringify({name: "Asha"})}`);
        expect(props.section.statusResult).toEqual({status: statuses.Missing, current: null});
        expect(props.section.form).toEqual({name: "Consent form"});
        expect(props.section.contextActions.map((a) => a.labelKey)).toEqual(["consentCapture"]);
    });

    it("names versions and sync state from what was read", () => {
        const props = consentProfileProps(fakeTab(), person, read({status: statuses.Outdated, current: outdated}));
        expect(props.section.versionLabelFor("v1")).toBe("2027.1");
        expect(props.section.versionLabelFor("gone")).toBeNull();
        expect(props.section.isSynced({uuid: "c1"})).toBe(true);
        expect(props.section.isSynced({uuid: "c2"})).toBe(false);
        expect(props.banner).toContain("2027.1");
    });

    it("gives a voided person no banner and no Capture consent", () => {
        const voided = {...person, voided: true};
        const props = consentProfileProps(fakeTab(), voided, {...read({canCapture: false}), voided: true});
        expect(props.banner).toBeNull();
        expect(props.section.contextActions).toEqual([]);
        expect(consentProfileProps(fakeTab(), voided, read({canCapture: true})).banner).toBeNull();
    });

    it("shows nothing until the dashboard has read the consent", () => {
        const props = consentProfileProps(fakeTab(), person, undefined);
        expect(props.banner).toBeNull();
        expect(props.statusResult.status).toBe(statuses.NotApplicable);
    });
});

describe("where the profile tab puts them", () => {
    const read = (f) => require("fs").readFileSync(require("path").join(__dirname, "../../../src/views", f), "utf8");

    it("the banner sits above New form, and the section after the registration information", () => {
        const tab = read("individual/SubjectDashboardProfileTab.js");
        const at = (pattern) => tab.search(pattern);
        expect(at(/<ConsentStatusBanner message=\{consent\.banner\}/)).toBeGreaterThan(-1);
        // New form now floats over the dashboard, so the banner is the first thing on the tab instead.
        expect(at(/<ConsentStatusBanner/)).toBeLessThan(at(/<CustomActivityIndicator loading/));
        expect(at(/<ConsentStatusBanner/)).toBeLessThan(at(/<SubjectProgramEligibilityWidget/));
        expect(read("program/SubjectDashboardView.js")).toMatch(/<NewFormButton/);
        expect(at(/this\.renderProfileOrVoided\(individual\)\}/)).toBeLessThan(at(/this\.renderConsent\(consent\)/));
        expect(tab).toMatch(/openRequest=\{this\.props\.params\.openConsentRequest\}/);
        expect(tab).toMatch(/consentProfileProps\(this, individual, this\.props\.params\.consent\)/);
        expect(tab).toMatch(/onOpened=\{\(\) => this\.dispatchAction\(SubjectDashboardActions\.ON_CONSENT_OPENED\)\}/);
    });

    it("the dashboard passes each request to open the section down to the tab", () => {
        expect(read("program/SubjectDashboardView.js")).toMatch(/openConsentRequest: this\.state\.consentOpenRequest/);
    });
});
