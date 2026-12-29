/**
 * avni-client#2278: a consent or withdrawal saved from the profile counts at once, before any sync, on the
 * SQLite database. A withdrawal never waits for a notice or a sync. avni-client#2287: the withdrawal screen's fields.
 *
 * Run: npx jest --selectProjects integration --testPathPattern ConsentProfileSaveSqliteTest
 */
jest.mock("../../../src/framework/bean/Service", () => () => (target) => target);
jest.mock("../../../src/store/AppStore", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/framework/db/RealmFactory", () => ({__esModule: true, default: {}}));
jest.mock('react-native-randombytes', () => ({
    randomBytes: (n, cb) => { const b = new Uint8Array(n || 16); if (cb) cb(null, b); return b; },
}));
jest.mock('react-native-zip-archive', () => ({zip: jest.fn(), unzip: jest.fn(), subscribe: jest.fn(() => ({remove: jest.fn()}))}));
jest.mock('react-native-keychain', () => ({
    getGenericPassword: jest.fn(async () => false), setGenericPassword: jest.fn(async () => {}), resetGenericPassword: jest.fn(async () => {}),
}));

import {EntityMappingConfig} from "openchs-models";
import SchemaGenerator from "../../../src/framework/db/SchemaGenerator";
import SqliteProxy from "../../../src/framework/db/SqliteProxy";
import RepositoryFactory from "../../../src/repository/RepositoryFactory";
import MediaQueueService from "../../../src/service/MediaQueueService";
import PrivilegeService from "../../../src/service/PrivilegeService";
import ConsentService from "../../../src/service/consent/ConsentService";
import ConsentDraft from "../../../src/service/consent/ConsentDraft";
import PublishedConsentNoticeService from "../../../src/service/consent/PublishedConsentNoticeService";
import {open} from "@op-engineering/op-sqlite";

const CONSENT_ON = JSON.stringify({consentRequired: true, consentSwitchedOnDateTime: "2027-01-01T00:00:00.000Z"});
const docs = JSON.stringify({en: {sections: [], withdrawalSections: [], hash: "h"}});

describe("profile consent and withdrawal saves on SQLite", () => {
    let rawDb, proxy, consentService, noticeService;

    beforeEach(() => {
        rawDb = open({});
        const cfg = EntityMappingConfig.getInstance();
        const tableMetaMap = SchemaGenerator.generateAll(cfg);
        for (const sql of SchemaGenerator.generateCreateTableStatements(tableMetaMap)) rawDb.executeSync(sql);
        proxy = new SqliteProxy(rawDb, cfg, tableMetaMap, SchemaGenerator.buildRealmSchemaMap(cfg));
        const repositoryFactory = new RepositoryFactory(proxy);
        const services = new Map();
        const context = {getRepositoryFactory: () => repositoryFactory, getService: (key) => services.get(key)};
        services.set("userInfoService", {getUserInfo: () => ({userUUID: "u1", name: "worker"})});
        services.set("clinicMediaService", {isFromAnotherPhone: () => false, recordOwnMedia: () => {}});
        services.set(PrivilegeService, {hasAllPrivileges: () => true});
        services.set("FormMappingService", {findConsentForm: () => null});
        const mediaQueueService = new MediaQueueService(proxy, context);
        services.set("mediaQueueService", mediaQueueService);
        noticeService = new PublishedConsentNoticeService(proxy, context);
        services.set(PublishedConsentNoticeService, noticeService);
        consentService = new ConsentService(proxy, context);
        services.set("consentService", consentService);

        proxy.write(() => {
            proxy.create("SubjectType", {uuid: "st", name: "Person", type: "Person", voided: false, settings: CONSENT_ON}, true);
            proxy.create("AddressLevel", {uuid: "village", name: "Village", level: 1, type: "Village", voided: false}, true);
            proxy.create("Individual", {uuid: "p1", firstName: "Asha", subjectType: {uuid: "st"}, lowestAddressLevel: {uuid: "village"}, registrationDate: new Date("2027-06-01"), voided: false}, true);
        });
    });

    afterEach(() => rawDb && rawDb.close());

    const count = (table, where = "") => rawDb.executeSync(`SELECT COUNT(*) AS n FROM ${table} ${where}`).rows[0].n;
    const personNow = () => consentService.findByUUID("p1", "Individual");
    const notice = (uuid, fields) => proxy.write(() => proxy.create("PublishedConsentNotice", {
        uuid, subjectTypeUuid: "st", versionLabel: uuid, versionOrder: 1, status: "live", reconsentRequired: false,
        documents: docs, completeLanguages: ["en"], voided: false, ...fields
    }, true));

    it("a consent captured on the profile counts at once", () => {
        notice("v1", {});
        expect(consentService.statusFor(personNow()).status).toBe("Missing");

        consentService.saveConsent(personNow(), ConsentDraft.start(noticeService.documentFor(noticeService.getLive({uuid: "st"}), "en")));

        expect(consentService.statusFor(personNow()).status).toBe("Given");
        expect(count("entity_queue", "WHERE entity = 'Consent'")).toBe(1);
    });

    it("a withdrawal counts at once, and withdrawal is then no longer offered", () => {
        notice("v1", {});
        consentService.saveConsent(personNow(), ConsentDraft.start(noticeService.documentFor(noticeService.getLive({uuid: "st"}), "en")));
        const consentUuid = personNow().consents[0].uuid;
        const shown = noticeService.withdrawalDocumentFor({uuid: "st"}, "en");

        consentService.saveWithdrawal(personNow(), consentService.buildWithdrawal(personNow(), {consentUuid, requestedBy: "Self"}, shown));

        expect(consentService.statusFor(personNow()).status).toBe("Withdrawn");
        expect(consentService.canWithdraw(personNow())).toBe(false);
        expect(count("consent_withdrawal", "WHERE individual_uuid = 'p1'")).toBe(1);
        expect(count("entity_queue", "WHERE entity = 'ConsentWithdrawal'")).toBe(1);
    });

    it("a withdrawal goes ahead on a phone with no notice, and never asks for a sync", () => {
        const canRegister = jest.spyOn(consentService, "canRegister");
        const shown = noticeService.withdrawalDocumentFor({uuid: "st"}, "en");
        expect(shown).toBeNull();

        consentService.saveWithdrawal(personNow(), consentService.buildWithdrawal(personNow(), {requestedBy: "Self"}, shown));

        const stored = rawDb.executeSync("SELECT published_notice_uuid, notice_language, consent_uuid FROM consent_withdrawal").rows;
        expect(stored).toEqual([{published_notice_uuid: null, notice_language: null, consent_uuid: null}]);
        expect(canRegister).not.toHaveBeenCalled();
    });

    it("a withdrawal names the newest notice on the phone, not the one consented to", () => {
        notice("v1", {versionOrder: 1, status: "superseded"});
        consentService.saveConsent(personNow(), {...ConsentDraft.start({notice: {uuid: "v1"}, language: "en"})});
        notice("v2", {versionOrder: 2, status: "live"});

        const shown = noticeService.withdrawalDocumentFor({uuid: "st"}, "en");
        consentService.saveWithdrawal(personNow(), consentService.buildWithdrawal(personNow(), {consentUuid: personNow().consents[0].uuid}, shown));

        expect(personNow().consentWithdrawals[0].publishedNoticeUuid).toBe("v2");
    });

    it("a withdrawal in a language the notice is not complete in records English", () => {
        notice("v1", {documents: JSON.stringify({en: {sections: [], withdrawalSections: []}, kn_IN: {sections: [], withdrawalSections: []}}), completeLanguages: ["en"]});
        const shown = noticeService.withdrawalDocumentFor({uuid: "st"}, "kn_IN");

        consentService.saveWithdrawal(personNow(), consentService.buildWithdrawal(personNow(), {}, shown));

        expect(personNow().consentWithdrawals[0].noticeLanguage).toBe("en");
    });

    it("saving a withdrawal keeps the person's other records", () => {
        notice("v1", {});
        consentService.saveConsent(personNow(), ConsentDraft.start({notice: {uuid: "v1"}, language: "en"}));
        const staleCopy = personNow();
        staleCopy.firstName = "changed on a stale copy";

        consentService.saveWithdrawal(staleCopy, consentService.buildWithdrawal(staleCopy, {}, null));

        expect(personNow().firstName).toBe("Asha");
        expect(personNow().consents.length).toBe(1);
        expect(personNow().consentWithdrawals.length).toBe(1);
    });

    it("a withdrawal with the screen's fields is stored as asked by the parent or guardian, in person, and Withdraw is then not offered", () => {
        notice("v1", {});
        const draft = {...ConsentDraft.start(noticeService.documentFor(noticeService.getLive({uuid: "st"}), "en")), signer: "PARENT_OR_GUARDIAN_OF_MINOR"};
        consentService.saveConsent(personNow(), draft);
        const consentUuid = personNow().consents[0].uuid;
        const profileBefore = personNow();
        expect(consentService.profileFor(profileBefore).canWithdraw).toBe(true);
        const shown = noticeService.withdrawalDocumentFor({uuid: "st"}, "en");

        const now = new Date(2027, 5, 10, 14, 30, 5);
        consentService.saveWithdrawal(personNow(), consentService.buildWithdrawal(personNow(), consentService.withdrawalFieldsFor(personNow(), now), shown, now));

        const stored = rawDb.executeSync("SELECT requested_by, method, consent_uuid, published_notice_uuid FROM consent_withdrawal").rows;
        expect(stored).toEqual([{requested_by: "PARENT_OR_GUARDIAN", method: "FIELD_WORKER", consent_uuid: consentUuid, published_notice_uuid: "v1"}]);
        const row = rawDb.executeSync("SELECT withdrawal_date, saved_date_time, notice_language, source, voided, created_by, created_by_uuid, last_modified_by, last_modified_by_uuid FROM consent_withdrawal").rows[0];
        expect(new Date(row.withdrawal_date)).toEqual(new Date(2027, 5, 10));
        expect(new Date(row.saved_date_time)).toEqual(now);
        expect(row.notice_language).toBe("en");
        expect(row.source).toBe("app");
        expect(row.voided).toBe(0);
        expect([row.created_by, row.created_by_uuid, row.last_modified_by, row.last_modified_by_uuid]).toEqual(["worker", "u1", "worker", "u1"]);
        expect(consentService.statusFor(personNow()).status).toBe("Withdrawn");
        expect(consentService.canWithdraw(personNow())).toBe(false);
        expect(consentService.profileFor(profileBefore).canWithdraw).toBe(false);
        expect(consentService.profileFor(profileBefore).statusResult.status).toBe("Withdrawn");
    });
});
