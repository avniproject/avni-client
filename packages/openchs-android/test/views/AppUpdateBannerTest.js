/**
 * The update strip above the dashboards' bottom bar (avni-client#2279): its text and button for each step,
 * the held Restart during a sync, and that it hands its style to a native view so the keyboard can hide it.
 */
jest.mock('react-native-zip-archive', () => ({zip: jest.fn(), unzip: jest.fn(), subscribe: jest.fn(() => ({remove: jest.fn()}))}));
jest.mock('react-native-randombytes', () => ({randomBytes: () => new Uint8Array(16)}));
jest.mock('react-native-keychain', () => ({}));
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
import {StyleSheet, Text, TouchableOpacity} from "react-native";
import TestRenderer, {act} from "react-test-renderer";
import ServiceContext from "../../src/framework/context/ServiceContext";
import AppUpdateBanner, {AppUpdateStrip, APP_UPDATE_BANNER_HEIGHT, showAppUpdateBanner} from "../../src/views/AppUpdateBanner";

const I18n = {t: (key) => key};

const render = (props) => {
    let renderer;
    act(() => {
        renderer = TestRenderer.create(<AppUpdateStrip I18n={I18n} onUpdate={jest.fn()} onRestart={jest.fn()} {...props}/>);
    });
    return renderer;
};
const texts = (renderer) => renderer.root.findAllByType(Text).map((t) => [].concat(t.props.children).join(''));

describe("AppUpdateStrip", () => {
    it("shows nothing when there is no update", () => {
        expect(render({appUpdateState: 'none'}).toJSON()).toBeNull();
    });

    it("offers Update when a newer version is on Play, and calls back on tap", () => {
        const onUpdate = jest.fn();
        const renderer = render({appUpdateState: 'available', onUpdate});
        expect(texts(renderer)).toEqual(['appUpdateAvailable', 'appUpdateButton']);
        act(() => renderer.root.findByType(TouchableOpacity).props.onPress());
        expect(onUpdate).toHaveBeenCalledTimes(1);
    });

    it("shows the download without a button", () => {
        const renderer = render({appUpdateState: 'downloading', appUpdateProgress: 0.42});
        expect(texts(renderer)[0]).toContain('appUpdateDownloading');
        expect(renderer.root.findAllByType(TouchableOpacity)).toHaveLength(0);
    });

    it("offers Restart once downloaded", () => {
        const onRestart = jest.fn();
        const renderer = render({appUpdateState: 'downloaded', onRestart});
        expect(texts(renderer)).toEqual(['appUpdateDownloaded', 'appUpdateRestart']);
        act(() => renderer.root.findByType(TouchableOpacity).props.onPress());
        expect(onRestart).toHaveBeenCalledTimes(1);
    });

    it("holds Restart while a sync runs", () => {
        const onRestart = jest.fn();
        const renderer = render({appUpdateState: 'downloaded', syncInProgress: true, onRestart});
        expect(texts(renderer)).toEqual(['appUpdateDownloaded', 'appUpdateWaitForSync']);
        const button = renderer.root.findByType(TouchableOpacity);
        expect(button.props.disabled).toBe(true);
    });

    it("has no close button, and puts the given style on its root view", () => {
        const renderer = render({appUpdateState: 'available', style: {position: 'absolute', bottom: 80}});
        expect(renderer.root.findAllByType(TouchableOpacity)).toHaveLength(1);
        const root = renderer.toJSON();
        expect(StyleSheet.flatten(root.props.style)).toMatchObject({position: 'absolute', bottom: 80, height: APP_UPDATE_BANNER_HEIGHT});
    });
});

describe("where the strip shows", () => {
    const tabs = {home: false, search: false, register: false, menu: false, secondaryDashboardSelected: false};
    it("shows on the home dashboard and the second dashboard tab", () => {
        expect(showAppUpdateBanner({...tabs, home: true, appUpdateState: 'available', showGuide: false})).toBe(true);
        expect(showAppUpdateBanner({...tabs, secondaryDashboardSelected: true, appUpdateState: 'downloaded', showGuide: false})).toBe(true);
    });

    it("does not show on Search, Register or More", () => {
        ['search', 'register', 'menu'].forEach((tab) =>
            expect(showAppUpdateBanner({...tabs, [tab]: true, appUpdateState: 'available', showGuide: false})).toBe(false));
    });

    it("waits for the Register walkthrough to be dismissed", () => {
        expect(showAppUpdateBanner({...tabs, home: true, appUpdateState: 'available', showGuide: true})).toBe(false);
    });

    it("does not show without an update", () => {
        expect(showAppUpdateBanner({...tabs, home: true, appUpdateState: 'none', showGuide: false})).toBe(false);
    });
});

describe("AppUpdateBanner on mount", () => {
    it("tells the update service the strip is on screen", () => {
        const appUpdateService = {logShown: jest.fn(), update: jest.fn(), restart: jest.fn(), getI18n: () => I18n};
        const store = {subscribe: jest.fn(() => jest.fn()), getState: () => ({})};
        const context = {getService: () => appUpdateService, getStore: () => store, getDB: jest.fn()};
        act(() => {
            TestRenderer.create(
                <ServiceContext.Provider value={context}><AppUpdateBanner appUpdateState="available"/></ServiceContext.Provider>);
        });
        expect(appUpdateService.logShown).toHaveBeenCalledTimes(1);
    });
});
