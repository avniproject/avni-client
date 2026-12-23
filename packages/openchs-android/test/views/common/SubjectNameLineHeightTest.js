jest.mock("../../../src/utility/CHSNavigator", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/utility/bugsnag", () => ({__esModule: true, default: {notify: jest.fn()}}));
jest.mock("../../../src/framework/errorHandling/ErrorUtil", () => ({__esModule: true, default: {notifyBugsnag: jest.fn()}}));
jest.mock("../../../src/utility/Analytics", () => ({logEvent: jest.fn(), firebaseEvents: {}}));
jest.mock('react-native-randombytes', () => ({randomBytes: () => new Uint8Array(16)}));
jest.mock('react-native-zip-archive', () => ({zip: jest.fn(), unzip: jest.fn(), subscribe: jest.fn(() => ({remove: jest.fn()}))}));
jest.mock('react-native-keychain', () => ({
    getGenericPassword: jest.fn(async () => false), setGenericPassword: jest.fn(async () => {}), resetGenericPassword: jest.fn(async () => {}),
}));
jest.mock('react-native-geolocation-service', () => ({}));
jest.mock('react-native-tcp-socket', () => ({}));
jest.mock('react-native-background-timer', () => ({}));
jest.mock('react-native-keep-awake', () => ({__esModule: true, default: () => null}));
jest.mock('@react-native-documents/picker', () => ({}));
jest.mock('react-native-vision-camera', () => ({}));
jest.mock('@react-native-clipboard/clipboard', () => ({}));
jest.mock('react-native-share', () => ({}));
jest.mock('react-native-file-viewer', () => ({}));

import React from "react";
import {StyleSheet} from "react-native";
import Members from "../../../src/views/groupSubject/Members";
import CommentCard from "../../../src/views/comment/CommentCard";
import SubjectFormElement from "../../../src/views/form/formElement/SubjectFormElement";
import TaskCard from "../../../src/views/task/TaskCard";
import SubjectApprovalView from "../../../src/views/approval/SubjectApprovalView";

// avni-client#2281: a custom lineHeight on a subject's name sends it through React Native's
// Android measure path that sizes the text to exactly its own width. On a phone whose font
// draws it a pixel wider, the name breaks onto a second line the box has no room for, and only
// "AN/" shows. Every other screen that shows a subject's name must keep it off that path.
const NAME = "AN/10/132";

const findNameText = (element) => {
    if (!element || typeof element !== "object") return null;
    if (Array.isArray(element)) {
        for (const child of element) {
            const found = findNameText(child);
            if (found) return found;
        }
        return null;
    }
    const children = element.props && element.props.children;
    if (children === NAME || (Array.isArray(children) && children.includes(NAME))) return element;
    return findNameText(children);
};

const lineHeightOf = (element) => {
    const nameText = findNameText(element);
    expect(nameText).not.toBeNull();
    return StyleSheet.flatten(nameText.props.style || {}).lineHeight;
};

describe("a subject's name sets no custom line height", () => {
    it("on the household Members tab", () => {
        expect(lineHeightOf(Members.prototype.getTextComponent(NAME, "blue"))).toBeUndefined();
    });

    it("on a comment's subject tag", () => {
        expect(lineHeightOf(CommentCard.prototype.renderSubjectName.call({}, {subject: {nameString: NAME}}))).toBeUndefined();
    });

    it("on a chip under a form's subject question", () => {
        const chip = SubjectFormElement.prototype.renderAnswer.call({}, {uuid: "s1", nameStringWithUniqueAttribute: NAME});
        expect(lineHeightOf(chip)).toBeUndefined();
    });

    it("on the Tasks list", () => {
        const task = {
            isOpenSubjectType: () => true,
            subject: {nameString: NAME, lowestAddressLevel: {name: "Indra"}},
        };
        const row = TaskCard.prototype.renderSubjectDetails.call({I18n: {t: (key) => key}}, task);
        expect(lineHeightOf(row)).toBeUndefined();
    });

    it("on the approvals list", () => {
        const subject = {uuid: "s1", nameString: NAME, getMemberEntitiesWithLatestStatus: () => []};
        const card = SubjectApprovalView.prototype.render.call({I18n: {t: (key) => key}, props: {subject, approvalStatus_status: "Pending"}});
        expect(lineHeightOf(card)).toBeUndefined();
    });
});
