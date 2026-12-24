import {Alert} from "react-native";
import {WorkItem} from "openchs-models";

jest.mock("../../src/utility/Analytics", () => ({__esModule: true, screenRenderStart: () => 0, logScreenEvent: () => {}}));
jest.mock("../../src/reducer", () => ({__esModule: true, default: {reducerKeys: {}}}));
jest.mock("../../src/utility/CHSNavigator", () => ({__esModule: true, default: {}}));
jest.mock("../../src/views/common/AppHeader", () => ({__esModule: true, default: () => null}));
jest.mock("../../src/views/individual/PersonRegisterView", () => ({__esModule: true, default: () => null}));
jest.mock("../../src/views/subject/SubjectRegisterView", () => ({__esModule: true, default: () => null}));

import RegisterView from "../../src/views/RegisterView";

const draft = {uuid: "draft", subjectType: {name: "Person", isPerson: () => true}};
const open = (groupMembership) => {
    const view = Object.create(RegisterView.prototype, {
        I18n: {value: {t: (key) => key}},
        getService: {value: () => ({getGroupMembership: () => groupMembership})},
        navigateToDraft: {value: jest.fn()},
    });
    view.openDraft(draft);
    return view.navigateToDraft;
};

describe("Opening a registration draft", () => {
    let alert;
    beforeEach(() => alert = jest.spyOn(Alert, "alert").mockImplementation(() => {}));
    afterEach(() => alert.mockRestore());

    it("carries the group, relation and allowed genders into the form", () => {
        const member = {groupSubject: {uuid: "house"}, groupRole: {uuid: "role"}};
        const membership = {member, individualRelative: {relation: {uuid: "son"}}, headOfHousehold: false, relativeGender: [{uuid: "male"}]};
        const [subject, workLists, groupSubjectUUID] = open(membership).mock.calls[0];
        const {type, parameters} = workLists.getCurrentWorkItem();
        expect(subject).toBe(draft);
        expect(groupSubjectUUID).toBe("house");
        expect(type).toBe(WorkItem.type.ADD_MEMBER);
        expect(parameters).toEqual(expect.objectContaining(membership));
    });

    it("opens a draft that has no group as a plain registration", () => {
        const [, workLists, groupSubjectUUID] = open(null).mock.calls[0];
        expect(workLists.getCurrentWorkItem().type).toBe(WorkItem.type.REGISTRATION);
        expect(groupSubjectUUID).toBeUndefined();
    });

    it("says why the group is unavailable, and opens the draft only if the user goes on without it", () => {
        const navigateToDraft = open({unavailableReason: "draftGroupNotFound"});
        expect(navigateToDraft).not.toHaveBeenCalled();
        const [title, message, buttons] = alert.mock.calls[0];
        expect([title, message]).toEqual(["draftCannotAddToGroupTitle", "draftGroupNotFound"]);
        buttons[0].onPress();
        expect(navigateToDraft.mock.calls[0][1].getCurrentWorkItem().type).toBe(WorkItem.type.REGISTRATION);
    });
});
