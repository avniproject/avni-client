/**
 * avni-client#2288: the profile of a withdrawn person shows a red banner with the same sentence the refusal shows.
 * The banner is #2286's ConsentStatusBanner, worked out when the dashboard loads or regains focus; this test holds it
 * to the refusal's words, so the two can never drift apart.
 *
 * Run: npx jest --selectProjects unit --testPathPattern ConsentWithdrawnBannerTest
 */
jest.mock("../../../src/views/consent/ConsentStepNavigation", () => ({openCaptureConsent: jest.fn(), openWithdrawal: jest.fn()}));

import fs from "fs";
import path from "path";
import React from "react";
import I18n from "i18n-js";
import {Text, View} from "react-native";
import TestRenderer from "react-test-renderer";
import {Consent, ConsentWithdrawal, Individual, SubjectType} from "openchs-models";
import ConsentService from "../../../src/service/consent/ConsentService";
import PublishedConsentNoticeService from "../../../src/service/consent/PublishedConsentNoticeService";
import {dataEntryRefusal} from "../../../src/service/consent/ConsentGuard";
import {consentProfileProps} from "../../../src/views/consent/ConsentProfile";
import ConsentStatusBanner from "../../../src/views/consent/ConsentStatusBanner";
import Colors from "../../../src/views/primitives/Colors";

I18n.translations = {en: JSON.parse(fs.readFileSync(path.join(__dirname, "../../../translations/en.json"), "utf8")).translations};
I18n.locale = "en";
I18n.defaultSeparator = "::::";

const withdrawnPerson = () => {
    const st = SubjectType.create("Person", false, false, SubjectType.types.Person);
    st.uuid = "st";
    st.settings = JSON.stringify({consentRequired: true});
    const c = new Consent();
    Object.assign(c, {uuid: "c1", publishedNoticeUuid: "v1", consentDate: new Date("2026-06-01"), savedDateTime: new Date("2026-06-01"), voided: false});
    const w = new ConsentWithdrawal();
    Object.assign(w, {uuid: "w1", withdrawalDate: new Date("2026-12-20"), savedDateTime: new Date("2026-12-20"), voided: false});
    const p = Individual.createEmptyInstance();
    Object.assign(p, {uuid: "p1", firstName: "Asha", lastName: "Devi", subjectType: st, registrationDate: new Date("2026-01-01")});
    p.consents.push(c);
    p.consentWithdrawals.push(w);
    return p;
};

const servicesFor = (stored) => {
    const services = new Map([
        [PublishedConsentNoticeService, {getLive: () => ({uuid: "v1", reconsentRequired: false}), allFor: () => [{uuid: "v1", reconsentRequired: false}], findByUuid: () => null}],
        ["messageService", {getI18n: () => I18n}],
    ]);
    const consentService = new ConsentService(null, {getService: (k) => services.get(k)});
    jest.spyOn(consentService, "findByUUID").mockImplementation(() => stored);
    services.set("consentService", consentService);
    return {getService: (k) => services.get(k), consentService};
};

describe("the withdrawn banner on the profile", () => {
    it("says exactly what the refusal says", () => {
        const person = withdrawnPerson();
        const {getService, consentService} = servicesFor(person);
        const statusResult = consentService.statusFor(person);
        const consent = {statusResult, history: [], versionLabels: {}, syncedUUIDs: [], voided: false};
        const {banner} = consentProfileProps({I18n}, person, consent);
        expect(banner).toBe(dataEntryRefusal(person, getService));
        expect(banner).toBe("Consent withdrawn on 20 Dec 2026. New forms and edits can't be recorded for Asha Devi. Information already recorded is kept until the organisation's deletion process.");
    });

    it("shows the refusal message in red", () => {
        const renderer = TestRenderer.create(<ConsentStatusBanner message="Consent withdrawn on 20 Dec 2026."/>);
        const text = renderer.root.findByType(Text);
        expect(text.props.children).toBe("Consent withdrawn on 20 Dec 2026.");
        expect(text.props.style.color).toBe(Colors.ValidationError);
        expect(renderer.root.findByType(View).props.style.borderColor).toBe(Colors.ValidationError);
    });

    it("shows nothing when there is no message", () => {
        expect(TestRenderer.create(<ConsentStatusBanner message={null}/>).toJSON()).toBeNull();
    });
});
