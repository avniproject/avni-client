/**
 * avni-client#2278: a photo in a consent or withdrawal uploads and its stored link replaces the file name on the
 * record. Before this, the upload stopped with "Unknown entityName". The record is not queued again: it waits in the
 * queue until its photos are up (ConsentMediaHoldSqliteTest), and the server ignores a repeat of one already sent.
 *
 * Run: npx jest --selectProjects integration --testPathPattern ConsentMediaRoundTripSqliteTest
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

import {Concept, EntityMappingConfig, Observation} from "openchs-models";
import SchemaGenerator from "../../../src/framework/db/SchemaGenerator";
import SqliteProxy from "../../../src/framework/db/SqliteProxy";
import RepositoryFactory from "../../../src/repository/RepositoryFactory";
import MediaQueueService from "../../../src/service/MediaQueueService";
import PrivilegeService from "../../../src/service/PrivilegeService";
import ConsentService from "../../../src/service/consent/ConsentService";
import ConsentDraft from "../../../src/service/consent/ConsentDraft";
import PublishedConsentNoticeService from "../../../src/service/consent/PublishedConsentNoticeService";
import {open} from "@op-engineering/op-sqlite";

const URL = "https://s3.example/org/consent.jpg";

describe("consent and withdrawal photos on SQLite", () => {
    let rawDb, proxy, consentService, mediaQueueService;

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
        services.set(PublishedConsentNoticeService, new PublishedConsentNoticeService(proxy, context));
        mediaQueueService = new MediaQueueService(proxy, context);
        services.set("mediaQueueService", mediaQueueService);
        consentService = new ConsentService(proxy, context);
        services.set("consentService", consentService);
        services.set(ConsentService, consentService);

        proxy.write(() => {
            proxy.create("SubjectType", {uuid: "st", name: "Person", type: "Person", voided: false}, true);
            proxy.create("AddressLevel", {uuid: "village", name: "Village", level: 1, type: "Village", voided: false}, true);
            proxy.create("Individual", {uuid: "p1", firstName: "Asha", subjectType: {uuid: "st"}, lowestAddressLevel: {uuid: "village"}, registrationDate: new Date("2027-06-01"), voided: false}, true);
            proxy.create("Concept", {uuid: "photo", name: "Photo", datatype: Concept.dataType.ImageV2, voided: false}, true);
        });
    });

    afterEach(() => rawDb && rawDb.close());

    const photoObservation = (fileName) => {
        const photo = proxy.objects("Concept").filtered("uuid = $0", "photo")[0];
        return Observation.create(photo, photo.getValueWrapperFor(JSON.stringify([{uri: fileName}])));
    };
    const person = () => consentService.findByUUID("p1", "Individual");
    const queuedFor = (entityName) => rawDb.executeSync("SELECT COUNT(*) AS n FROM entity_queue WHERE entity = ?", [entityName]).rows[0].n;
    const mediaItemFor = (entityName) => mediaQueueService.findAll().filtered("entityName = $0", entityName)[0];

    it("a consent's photo link replaces the file name, and the consent stays queued once", () => {
        const draft = ConsentDraft.start({notice: {uuid: "v1"}, language: "en"});
        draft.observations = [photoObservation("consent.jpg")];
        consentService.saveConsent(person(), draft);

        expect(mediaQueueService.replaceMediaValue(mediaItemFor("Consent"), URL)).toBe(true);

        expect(rawDb.executeSync("SELECT observations FROM consent").rows[0].observations).toContain(URL);
        expect(rawDb.executeSync("SELECT observations FROM consent").rows[0].observations).not.toContain("consent.jpg\"");
        expect(queuedFor("Consent")).toBe(1);
    });

    it("a withdrawal's photo link replaces the file name, and the withdrawal stays queued once", () => {
        const withdrawal = consentService.buildWithdrawal(person(), {observations: [photoObservation("withdrawal.jpg")]}, null);
        consentService.saveWithdrawal(person(), withdrawal);

        expect(mediaQueueService.replaceMediaValue(mediaItemFor("ConsentWithdrawal"), URL)).toBe(true);

        expect(rawDb.executeSync("SELECT observations FROM consent_withdrawal").rows[0].observations).toContain(URL);
        expect(queuedFor("ConsentWithdrawal")).toBe(1);
    });

    it("a record already sent is not queued again, since the server keeps the first copy", () => {
        const draft = ConsentDraft.start({notice: {uuid: "v1"}, language: "en"});
        draft.observations = [photoObservation("consent.jpg")];
        consentService.saveConsent(person(), draft);
        rawDb.executeSync("DELETE FROM entity_queue");

        expect(mediaQueueService.replaceMediaValue(mediaItemFor("Consent"), URL)).toBe(true);

        expect(rawDb.executeSync("SELECT observations FROM consent").rows[0].observations).toContain(URL);
        expect(queuedFor("Consent")).toBe(0);
    });

    it("a record of a kind it does not know still stops the upload", () => {
        mediaQueueService.findByUUID = () => ({cloneForEdit: () => ({replaceMediaObservation: () => true})});
        expect(() => mediaQueueService.replaceMediaValue({entityUUID: "x", entityName: "Foo", entityTargetField: "observations", fileName: "f", uuid: "m"}, URL))
            .toThrow("Unknown entityName 'Foo'");
    });
});
