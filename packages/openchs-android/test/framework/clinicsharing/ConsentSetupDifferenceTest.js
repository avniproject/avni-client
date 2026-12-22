/**
 * avni-client#2278: in a health camp, a withdrawal waits on the hub for its consent, a direct withdrawal waits for
 * nothing but the person, and a phone whose published notices differ from the hub's is refused, while a phone on a
 * release that does not know notices still joins.
 *
 * Run: npx jest --selectProjects unit --testPathPattern ConsentSetupDifferenceTest
 */
jest.mock("react-native-libsodium", () => ({}));
jest.mock("react-native-tcp-socket", () => ({}));
jest.mock("react-native-randombytes", () => ({randomBytes: (n, cb) => { const b = new Uint8Array(n || 16); if (cb) cb(null, b); return b; }}));
jest.mock("react-native-zip-archive", () => ({zip: jest.fn(), unzip: jest.fn(), subscribe: jest.fn(() => ({remove: jest.fn()}))}));
jest.mock("react-native-keychain", () => ({getGenericPassword: jest.fn(async () => false), setGenericPassword: jest.fn(async () => {}), resetGenericPassword: jest.fn(async () => {})}));

import {SETUP_TYPES, SHAREABLE_ENTITIES} from "../../../src/framework/clinicsharing/ClinicSharingConstants";
import {setupDifferences} from "../../../src/framework/clinicsharing/ClinicTransport";
import ClinicParkedRecordService from "../../../src/service/clinicsharing/ClinicParkedRecordService";
import ClinicRecordService from "../../../src/service/clinicsharing/ClinicRecordService";
import EntitySyncStatusService from "../../../src/service/EntitySyncStatusService";

const parked = new ClinicParkedRecordService(null, {getService: () => undefined});

describe("consents in a health camp", () => {
    it("are shared between camp phones", () => {
        expect(SHAREABLE_ENTITIES).toEqual(expect.arrayContaining(["Consent", "ConsentWithdrawal"]));
    });

    it("a consent waits for its person", () => {
        expect(parked.parentsOf("Consent", {individualUUID: "p"})).toEqual([{uuid: "p", schema: "Individual"}]);
    });

    it("a withdrawal waits for its person and its consent", () => {
        expect(parked.parentsOf("ConsentWithdrawal", {individualUUID: "p", consentUuid: "c"}))
            .toEqual([{uuid: "p", schema: "Individual"}, {uuid: "c", schema: "Consent"}]);
    });

    it("a direct withdrawal waits only for its person", () => {
        expect(parked.parentsOf("ConsentWithdrawal", {individualUUID: "p", consentUuid: null})).toEqual([{uuid: "p", schema: "Individual"}]);
    });

    it("a withdrawal is held until its consent arrives", () => {
        const service = new ClinicParkedRecordService(null, {getService: () => undefined});
        const onPhone = new Set(["p"]);
        service.findByKey = (key, uuid) => (onPhone.has(uuid) ? {uuid} : null);
        expect(service._missingParents("ConsentWithdrawal", {individualUUID: "p", consentUuid: "c"})).toEqual([{uuid: "c", schema: "Consent"}]);
        onPhone.add("c");
        expect(service._missingParents("ConsentWithdrawal", {individualUUID: "p", consentUuid: "c"})).toEqual([]);
    });
});

describe("joining a camp when published notices differ", () => {
    it("published notices are part of the setup a phone must share with the hub", () => {
        expect(SETUP_TYPES).toContain("PublishedConsentNotice");
        const loaded = {PublishedConsentNotice: new Date(2000)};
        const service = new ClinicRecordService(null, {getService: (k) => (k === EntitySyncStatusService ? {get: (type) => ({loadedSince: loaded[type] || new Date(1000)})} : undefined)});
        expect(service.setupVersion().PublishedConsentNotice).toBe(2000);
    });

    it("refuses a phone whose notices differ from the hub's", () => {
        expect(setupDifferences({Form: 1, PublishedConsentNotice: 1}, {Form: 1, PublishedConsentNotice: 2})).toEqual(["PublishedConsentNotice"]);
    });

    it("a phone on the previous release, which does not send notices, still joins", () => {
        expect(setupDifferences({Form: 1, PublishedConsentNotice: 1}, {Form: 1})).toEqual([]);
    });
});
