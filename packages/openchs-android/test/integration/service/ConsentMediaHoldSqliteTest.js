/**
 * avni-client#2278: the server keeps the first copy of a consent or withdrawal and ignores repeats, so a record
 * with a photo still to upload waits on the phone until the photo is up and its stored link is on the record.
 *
 * Run: npx jest --selectProjects integration --testPathPattern ConsentMediaHoldSqliteTest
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

import {Concept, EntityMappingConfig, EntityMetaData, Observation} from "openchs-models";
import SchemaGenerator from "../../../src/framework/db/SchemaGenerator";
import SqliteProxy from "../../../src/framework/db/SqliteProxy";
import RepositoryFactory from "../../../src/repository/RepositoryFactory";
import EntityService from "../../../src/service/EntityService";
import EntityQueueService from "../../../src/service/EntityQueueService";
import MediaQueueService from "../../../src/service/MediaQueueService";
import OrganisationConfigService from "../../../src/service/OrganisationConfigService";
import PrivilegeService from "../../../src/service/PrivilegeService";
import SyncService from "../../../src/service/SyncService";
import ConsentService from "../../../src/service/consent/ConsentService";
import ConsentDraft from "../../../src/service/consent/ConsentDraft";
import PublishedConsentNoticeService from "../../../src/service/consent/PublishedConsentNoticeService";
import {open} from "@op-engineering/op-sqlite";

const URL = "https://s3.example/org/consent.jpg";

describe("a consent or withdrawal with a photo still to upload", () => {
    let rawDb, proxy, services, sync, consentService, mediaQueueService, entityQueueService, posted, filesOnPhone;

    beforeEach(() => {
        rawDb = open({});
        const cfg = EntityMappingConfig.getInstance();
        const tableMetaMap = SchemaGenerator.generateAll(cfg);
        rawDb.executeSync("PRAGMA foreign_keys = OFF");
        for (const sql of SchemaGenerator.generateCreateTableStatements(tableMetaMap)) rawDb.executeSync(sql);
        proxy = new SqliteProxy(rawDb, cfg, tableMetaMap, SchemaGenerator.buildRealmSchemaMap(cfg));
        const repositoryFactory = new RepositoryFactory(proxy);
        services = new Map();
        const context = {getRepositoryFactory: () => repositoryFactory, getService: (key) => services.get(key)};
        [
            [EntityService, 'entityService'], [EntityQueueService, 'entityQueueService'], [MediaQueueService, 'mediaQueueService'],
            [SyncService, 'syncService'], [ConsentService, 'consentService'], [PublishedConsentNoticeService, 'publishedConsentNoticeService'],
        ].forEach(([cls, name]) => {
            const service = new cls(proxy, context);
            services.set(cls, service);
            services.set(name, service);
        });
        services.set("userInfoService", {getUserInfo: () => ({userUUID: "u1", name: "worker"})});
        services.set("clinicMediaService", {isFromAnotherPhone: () => false, recordOwnMedia: () => {}});
        services.set(PrivilegeService, {hasAllPrivileges: () => true});
        services.set(OrganisationConfigService, {getSettings: () => ({})});
        consentService = services.get(ConsentService);
        mediaQueueService = services.get(MediaQueueService);
        entityQueueService = services.get(EntityQueueService);
        filesOnPhone = new Set(["consent.jpg", "withdrawal.jpg", "profile.jpg"]);
        mediaQueueService.mediaExists = async (item) => filesOnPhone.has(item.fileName);

        sync = services.get(SyncService);
        posted = [];
        sync.entityService = services.get(EntityService);
        sync.entityQueueService = entityQueueService;
        sync.mediaQueueService = mediaQueueService;
        sync.dispatchAction = jest.fn();
        sync.conventionalRestClient = {
            postAllEntities: async (allEntities, onCompleteOfIndividualPost) => {
                for (const {metaData, entities} of allEntities) {
                    for (const {resource} of entities) {
                        posted.push(resource);
                        onCompleteOfIndividualPost(metaData, resource.uuid)({});
                    }
                }
            },
        };

        proxy.write(() => {
            proxy.create("SubjectType", {uuid: "st", name: "Person", type: "Person", voided: false}, true);
            proxy.create("Gender", {uuid: "female", name: "Female", voided: false}, true);
            proxy.create("AddressLevel", {uuid: "village", name: "Village", title: "Village", level: 1, type: "Village", voided: false}, true);
            proxy.create("Individual", {uuid: "p1", firstName: "Asha", lastName: "Devi", subjectType: {uuid: "st"}, gender: {uuid: "female"},
                dateOfBirth: new Date("1994-03-02"), lowestAddressLevel: {uuid: "village"}, registrationDate: new Date("2027-06-01"), observations: [], voided: false}, true);
            proxy.create("Concept", {uuid: "photo", name: "Photo", datatype: Concept.dataType.ImageV2, voided: false}, true);
        });
    });

    afterEach(() => rawDb && rawDb.close());

    const photoObservation = (fileName) => {
        const photo = proxy.objects("Concept").filtered("uuid = $0", "photo")[0];
        return Observation.create(photo, photo.getValueWrapperFor(JSON.stringify([{uri: fileName}])));
    };
    const person = () => consentService.findByUUID("p1", "Individual");
    const push = () => sync.pushData(EntityMetaData.model().filter((md) => md.type === 'tx'));
    const postedUuids = () => posted.map((resource) => resource.uuid);
    const saveConsent = (observations) => {
        const draft = ConsentDraft.start({notice: {uuid: "v1"}, language: "en"});
        draft.observations = observations;
        return consentService.saveConsent(person(), draft);
    };
    const saveWithdrawal = (observations, consentUuid = null) => {
        const withdrawal = consentService.buildWithdrawal(person(), {observations, consentUuid}, null);
        return consentService.saveWithdrawal(person(), withdrawal);
    };
    const uploadMediaOf = (uuid) => {
        const item = mediaQueueService.findAll().filtered("entityUUID = $0", uuid)[0].clone();
        mediaQueueService.replaceMediaValue(item, URL);
        mediaQueueService.popItem(item);
    };

    it("is not uploaded, and still counts as data waiting to upload", async () => {
        const consent = saveConsent([photoObservation("consent.jpg")]);
        const withdrawal = saveWithdrawal([photoObservation("withdrawal.jpg")]);

        await push();

        expect(postedUuids()).not.toContain(consent.uuid);
        expect(postedUuids()).not.toContain(withdrawal.uuid);
        expect(entityQueueService.getQueuedItemCount("Consent")).toBe(1);
        expect(entityQueueService.getQueuedItemCount("ConsentWithdrawal")).toBe(1);
        expect(entityQueueService.getPendingFieldDataCount()).toBe(2);
        expect(entityQueueService.getPendingFieldDataSummary()).toBe("Consent=1, ConsentWithdrawal=1");
    });

    it("holds a withdrawal without a photo while the consent it names is held, and sends the consent first once its photo is up", async () => {
        const consent = saveConsent([photoObservation("consent.jpg")]);
        const withdrawal = saveWithdrawal([], consent.uuid);

        await push();

        expect(postedUuids()).toEqual([]);
        expect(entityQueueService.getQueuedItemCount("Consent")).toBe(1);
        expect(entityQueueService.getQueuedItemCount("ConsentWithdrawal")).toBe(1);

        uploadMediaOf(consent.uuid);
        await push();

        expect(postedUuids()).toEqual([consent.uuid, withdrawal.uuid]);
    });

    it("keeps a held consent's withdrawal out of the held-uploads retry, and still counts both as waiting", async () => {
        const consent = saveConsent([photoObservation("consent.jpg")]);
        saveWithdrawal([], consent.uuid);
        sync._clinicSharingEnabled = () => true;
        const heldToTry = jest.fn(async (queued) => queued);
        services.set("clinicHoldBackService", {heldToTry});

        const done = await sync._tryHeldUploads(EntityMetaData.model().filter((md) => md.type === 'tx'));

        expect(heldToTry).toHaveBeenCalledWith([]);
        expect(posted).toEqual([]);
        expect(done).toBe(false);
        expect(entityQueueService.getPendingFieldDataCount()).toBe(2);
    });

    it("reads the media queue once per push, not once per queued record", async () => {
        saveConsent([photoObservation("consent.jpg")]);
        saveWithdrawal([photoObservation("withdrawal.jpg")]);
        saveWithdrawal([]);
        const findAll = jest.spyOn(mediaQueueService, "findAll");

        await push();

        expect(findAll).toHaveBeenCalledTimes(1);
    });

    it("is uploaded with the stored link once its photo is up", async () => {
        const consent = saveConsent([photoObservation("consent.jpg")]);
        const withdrawal = saveWithdrawal([photoObservation("withdrawal.jpg")]);
        await push();

        uploadMediaOf(consent.uuid);
        uploadMediaOf(withdrawal.uuid);
        await push();

        const sent = (uuid) => posted.filter((resource) => resource.uuid === uuid);
        expect(sent(consent.uuid)).toHaveLength(1);
        expect(sent(withdrawal.uuid)).toHaveLength(1);
        expect(JSON.stringify(sent(consent.uuid)[0].observations)).toContain(URL);
        expect(JSON.stringify(sent(withdrawal.uuid)[0].observations)).toContain(URL);
        expect(entityQueueService.getQueuedItemCount("Consent")).toBe(0);
        expect(entityQueueService.getQueuedItemCount("ConsentWithdrawal")).toBe(0);
    });

    it("whose file is no longer on the phone is uploaded, so it never blocks a reset or a backend switch", async () => {
        const consent = saveConsent([photoObservation("consent.jpg")]);
        filesOnPhone.delete("consent.jpg");

        await push();

        expect(postedUuids()).toContain(consent.uuid);
    });

    it("does not hold back a consent or withdrawal without a photo", async () => {
        const consent = saveConsent([]);
        const withdrawal = saveWithdrawal([]);

        await push();

        expect(postedUuids()).toEqual(expect.arrayContaining([consent.uuid, withdrawal.uuid]));
    });

    it("does not hold back any other record with a photo still to upload", async () => {
        proxy.write(() => {
            proxy.create("EntityQueue", {entity: "Individual", entityUUID: "p1", savedAt: new Date()}, true);
            proxy.create("MediaQueue", {uuid: "m1", entityUUID: "p1", entityName: "Individual", fileName: "profile.jpg", type: "Profile-Pics", entityTargetField: "profilePicture"}, true);
        });

        await push();

        expect(postedUuids()).toContain("p1");
    });
});
