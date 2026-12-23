/**
 * avni-client#2286: each consent status is told by a label, an icon and a colour together, never colour alone,
 * and a pending or withdrawn person gets a banner with the reason.
 *
 * Run: npx jest --selectProjects unit --testPathPattern ConsentStatusStyleTest
 */
import {ConsentStatus} from "openchs-models";
import Colors from "../../../src/views/primitives/Colors";
import {bannerFor, styleFor} from "../../../src/views/consent/ConsentStatusStyle";

const {statuses} = ConsentStatus;
const PENDING = [statuses.Outdated, statuses.RegisteredBeforeConsent, statuses.Missing];
const I18n = {t: (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key)};
const person = {nameString: "Asha Devi"};

describe("styleFor", () => {
    it("Given is green, with a tick and 'Consent given'", () => {
        expect(styleFor(statuses.Given)).toEqual({labelKey: "consentGiven", colour: Colors.ConsentGiven, icon: "check-circle", pending: false});
    });

    it("outdated, registered before consent and missing are all amber 'Consent pending'", () => {
        PENDING.forEach((status) => expect(styleFor(status)).toEqual({labelKey: "consentPending", colour: Colors.ConsentPending, icon: "alert-circle", pending: true}));
    });

    it("Withdrawn is red, with a cross and 'Consent withdrawn'", () => {
        expect(styleFor(statuses.Withdrawn)).toEqual({labelKey: "consentWithdrawn", colour: Colors.ConsentWithdrawn, icon: "cancel", pending: false});
    });

    it("has no style when consent is off", () => {
        expect(styleFor(statuses.NotApplicable)).toBeNull();
    });

    it("never tells a status by colour alone, and gives each of the three a different colour", () => {
        const styled = Object.values(statuses).map(styleFor).filter((style) => style !== null);
        styled.forEach((style) => {
            expect(style.labelKey).toEqual(expect.any(String));
            expect(style.icon).toEqual(expect.any(String));
        });
        expect(new Set([Colors.ConsentGiven, Colors.ConsentPending, Colors.ConsentWithdrawn]).size).toBe(3);
    });
});

describe("bannerFor", () => {
    const versionLabelFor = (uuid) => ({v1: "Version 1"}[uuid]);

    it("an outdated consent names the notice and date it was given on", () => {
        const current = {publishedNoticeUuid: "v1", consentDate: new Date("2027-02-01")};
        expect(bannerFor({status: statuses.Outdated, current}, person, I18n, {versionLabelFor}))
            .toBe(`consentBannerOutdated ${JSON.stringify({name: "Asha Devi", version: "Version 1", date: "01 Feb 2027"})}`);
    });

    it("an outdated consent whose notice is gone says the version is unknown", () => {
        const current = {publishedNoticeUuid: "gone", consentDate: new Date("2027-02-01")};
        expect(bannerFor({status: statuses.Outdated, current}, person, I18n, {versionLabelFor}))
            .toContain('"version":"consentUnknownVersion"');
    });

    it("a person registered before consent was switched on, or with none recorded, is told so", () => {
        expect(bannerFor({status: statuses.RegisteredBeforeConsent, current: null}, person, I18n, {versionLabelFor}))
            .toBe(`consentBannerRegisteredBefore ${JSON.stringify({name: "Asha Devi"})}`);
        expect(bannerFor({status: statuses.Missing, current: null}, person, I18n, {versionLabelFor}))
            .toBe(`consentBannerMissing ${JSON.stringify({name: "Asha Devi"})}`);
    });

    it("a withdrawn person gets the withdrawal date and their name", () => {
        const current = {withdrawalDate: new Date("2026-12-20")};
        expect(bannerFor({status: statuses.Withdrawn, current}, person, I18n, {versionLabelFor}))
            .toBe(`consentBannerWithdrawn ${JSON.stringify({date: "20 Dec 2026", name: "Asha Devi"})}`);
    });

    it("given, or consent off, shows no banner", () => {
        expect(bannerFor({status: statuses.Given, current: {}}, person, I18n, {versionLabelFor})).toBeNull();
        expect(bannerFor({status: statuses.NotApplicable, current: null}, person, I18n, {versionLabelFor})).toBeNull();
    });
});
