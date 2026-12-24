// A phone can hold a comment whose thread was never pulled. The Comments page still has to open (#2297).
import React from "react";
import {Text, TouchableNativeFeedback} from "react-native";
import TestRenderer, {act} from "react-test-renderer";

jest.mock("../../../src/utility/Analytics", () => ({
    __esModule: true,
    screenRenderStart: () => 0,
    logScreenEvent: () => {},
}));
jest.mock("../../../src/framework/bean/Service", () => () => (target) => target);
jest.mock("../../../src/reducer", () => ({__esModule: true, default: {reducerKeys: {comment: "comment"}}}));
jest.mock("../../../src/views/common/AppHeader", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/common/CHSContainer", () => ({__esModule: true, default: ({children}) => children}));
jest.mock("../../../src/views/comment/NewThreadModal", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/comment/CommentDiscussionView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/utility/bugsnag", () => ({__esModule: true, default: {notify: jest.fn()}}));
jest.mock("../../../src/framework/errorHandling/ErrorUtil", () => ({__esModule: true, default: {notifyBugsnag: jest.fn()}}));

import {CommentThread} from "avni-models";
import CommentView from "../../../src/views/comment/CommentView";
import UserInfoService from "../../../src/service/UserInfoService";
import MessageService from "../../../src/service/MessageService";
import ServiceContext from "../../../src/framework/context/ServiceContext";

const comment = (commentThread) => ({
    uuid: "comment-1",
    text: "Visit again on Monday",
    createdByUsername: "asha",
    displayUsername: "Asha",
    createdDateTime: new Date(2026, 11, 21),
    commentThread,
});

const mount = (threadComments) => {
    const services = new Map([
        [UserInfoService, {getUserInfo: () => ({username: "someone"})}],
        [MessageService, {getI18n: () => ({t: (key) => key})}],
    ]);
    const context = {
        getService: (Class) => {
            if (!services.has(Class)) throw new Error(`unexpected service ${Class && Class.name}`);
            return services.get(Class);
        },
        getStore: () => ({getState: () => ({comment: {threadComments}}), subscribe: () => () => {}, dispatch: () => {}}),
        navigator: () => ({push: jest.fn(), getCurrentRoutes: () => []}),
        focusedRoute: () => ({path: "/commentView"}),
    };
    const onThreadPress = jest.spyOn(CommentView.prototype, "onThreadPress").mockImplementation(() => {});
    let tr;
    act(() => {
        tr = TestRenderer.create(
            <ServiceContext.Provider value={context}>
                <CommentView individualUUID="subject-1" refreshCountActionName="refresh"/>
            </ServiceContext.Provider>,
        );
    });
    const texts = tr.root.findAllByType(Text).map((node) => node.props.children);
    const pressCard = () => act(() => tr.root.findByType(TouchableNativeFeedback).props.onPress());
    return {tr, texts, pressCard, onThreadPress};
};

describe("Comments page", () => {
    let mounted;

    afterEach(() => {
        if (mounted) act(() => mounted.tr.unmount());
        mounted = null;
        jest.restoreAllMocks();
    });

    it("shows the text and status of a comment, and opens its thread when pressed", () => {
        mounted = mount([comment({uuid: "thread-1", status: CommentThread.threadStatus.Open})]);

        expect(mounted.texts).toContain("Visit again on Monday");
        expect(mounted.texts).toContain(CommentThread.threadStatus.Open);
        mounted.pressCard();
        expect(mounted.onThreadPress).toHaveBeenCalledWith("thread-1");
    });

    it("shows the text of a comment that has no thread, without a status", () => {
        mounted = mount([comment(null)]);

        expect(mounted.texts).toContain("Visit again on Monday");
        expect(mounted.texts).not.toContain(CommentThread.threadStatus.Open);
    });

    it("does nothing when a comment that has no thread is pressed", () => {
        mounted = mount([comment(null)]);

        mounted.pressCard();
        expect(mounted.onThreadPress).not.toHaveBeenCalled();
    });
});
