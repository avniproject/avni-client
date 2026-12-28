/**
 * avni-client#2286: what the profile's Consent section reads, and Capture consent's save, on the SQLite database.
 *
 * Run: npx jest --selectProjects integration --testPathPattern ConsentCaptureSqliteTest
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
import {ConsentFormActions as A} from "../../../src/action/consent/ConsentFormActions";
import EntityService from "../../../src/service/EntityService";
import IndividualService from "../../../src/service/IndividualService";
import UserInfoService from "../../../src/service/UserInfoService";
import FormMappingService from "../../../src/service/FormMappingService";
import RuleEvaluationService from "../../../src/service/RuleEvaluationService";

const CONSENT_ON = JSON.stringify({consentRequired: true, consentSwitchedOnDateTime: "2027-01-01T00:00:00.000Z"});
const docs = JSON.stringify({en: {sections: [], withdrawalSections: [], hash: "h"}});

describe("Capture consent on SQLite", () => {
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

    const draft = () => ConsentDraft.start(noticeService.documentFor(noticeService.getLive({uuid: "st"}), "en"));

    it("a consent reads as not synced while it is in the upload queue, and synced once it leaves", () => {
        notice("v1", {});
        consentService.saveConsent(personNow(), draft());
        const saved = personNow().consents[0];
        expect(consentService.isSynced(saved)).toBe(false);

        rawDb.executeSync("DELETE FROM entity_queue");

        expect(consentService.isSynced(saved)).toBe(true);
    });

    it("the history and the lower bound read the same records the status does", () => {
        notice("v1", {});
        consentService.saveConsent(personNow(), {...draft(), consentDate: new Date("2027-06-02")});
        const consentUuid = personNow().consents[0].uuid;
        consentService.saveWithdrawal(personNow(), consentService.buildWithdrawal(personNow(), {consentUuid, withdrawalDate: new Date(2027, 5, 5)}, null));

        const history = consentService.historyFor(personNow());
        expect(history.map((entry) => entry.kind)).toEqual(["withdrawal", "consent"]);
        expect(history[0].record.uuid).toBe(consentService.statusFor(personNow()).current.uuid);
        expect(consentService.latestRecordDate(personNow())).toEqual(new Date(2027, 5, 5));
        expect(consentService.currentWithdrawal(personNow()).uuid).toBe(history[0].record.uuid);
    });

    it("a consent captured through the consent step changes the person's status at once, before any sync", () => {
        notice("v1", {});
        const stepServices = new Map([
            [EntityService, {findByUUID: () => null}],
            [IndividualService, {findByUUID: (uuid) => consentService.findByUUID(uuid, "Individual")}],
            [ConsentService, consentService],
            [PublishedConsentNoticeService, noticeService],
            [UserInfoService, {getUserSettings: () => ({locale: "en"})}],
            [FormMappingService, {findConsentForm: () => null}],
            [RuleEvaluationService, {getFormElementsStatuses: () => []}],
        ]);
        const stepContext = {get: (k) => stepServices.get(k)};
        expect(consentService.statusFor(personNow()).status).toBe("Missing");

        let state = A.onLoad(A.getInitialState(), {mode: "profile", individualUUID: "p1"}, stepContext);
        state = A.onAgree(state, {}, stepContext);
        state = A.onUnder18(state, {value: false}, stepContext);
        state = A.onConfirmTick(state, {value: true}, stepContext);
        let draft = null;
        A.onConfirm(state, {onConfirmed: (d) => draft = d}, stepContext);
        consentService.saveConsent(state.individual, draft);

        expect(consentService.statusFor(personNow()).status).toBe("Given");
        expect(personNow().consents[0].publishedNoticeUuid).toBe("v1");
        expect(consentService.isSynced(personNow().consents[0])).toBe(false);
    });
});
