/**
 * avni-client#2278: a new person and their consent are saved in one write on the SQLite database, so the
 * phone never keeps one without the other. An edit never adds a consent.
 *
 * Run: npx jest --selectProjects integration --testPathPattern ConsentRegistrationSqliteTest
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

import {Concept, EntityMappingConfig, EntityQueue, Individual, Observation, SubjectType} from "openchs-models";
import SchemaGenerator from "../../../src/framework/db/SchemaGenerator";
import SqliteProxy from "../../../src/framework/db/SqliteProxy";
import RepositoryFactory from "../../../src/repository/RepositoryFactory";
import IndividualService from "../../../src/service/IndividualService";
import MediaQueueService from "../../../src/service/MediaQueueService";
import FormMappingService from "../../../src/service/FormMappingService";
import IdentifierAssignmentService from "../../../src/service/IdentifierAssignmentService";
import GroupSubjectService from "../../../src/service/GroupSubjectService";
import EntityApprovalStatusService from "../../../src/service/EntityApprovalStatusService";
import EncounterService from "../../../src/service/EncounterService";
import OrganisationConfigService from "../../../src/service/OrganisationConfigService";
import ConsentService from "../../../src/service/consent/ConsentService";
import ConsentDraft from "../../../src/service/consent/ConsentDraft";
import {open} from "@op-engineering/op-sqlite";

const at = new Date("2027-06-01T10:00:00.000Z");

describe("registering a person with their consent on SQLite", () => {
    let rawDb, proxy, services, individualService, consentService;

    beforeEach(() => {
        rawDb = open({});
        const cfg = EntityMappingConfig.getInstance();
        const tableMetaMap = SchemaGenerator.generateAll(cfg);
        for (const sql of SchemaGenerator.generateCreateTableStatements(tableMetaMap)) rawDb.executeSync(sql);
        proxy = new SqliteProxy(rawDb, cfg, tableMetaMap, SchemaGenerator.buildRealmSchemaMap(cfg));
        const repositoryFactory = new RepositoryFactory(proxy);
        services = new Map();
        const context = {getRepositoryFactory: () => repositoryFactory, getService: (key) => services.get(key)};
        const noop = () => {};
        services.set("userInfoService", {getUserInfo: () => ({userUUID: "u1", name: "worker"})});
        services.set("clinicMediaService", {isFromAnotherPhone: () => false, recordOwnMedia: noop});
        services.set(FormMappingService, {findRegistrationForm: noop, isApprovalEnabledForRegistrationForm: () => false});
        services.set(IdentifierAssignmentService, {assignPopulatedIdentifiersFromObservations: noop});
        services.set(GroupSubjectService, {addSubjectToGroup: () => noop});
        services.set(EntityApprovalStatusService, {createPendingStatus: noop});
        services.set(EncounterService, {saveScheduledVisits: noop});
        services.set(OrganisationConfigService, {hasHideTotalForProgram: () => false});
        const mediaQueueService = new MediaQueueService(proxy, context);
        services.set(MediaQueueService, mediaQueueService);
        services.set("mediaQueueService", mediaQueueService);
        consentService = new ConsentService(proxy, context);
        services.set(ConsentService, consentService);
        services.set("consentService", consentService);
        individualService = new IndividualService(proxy, context);
        individualService.init();

        proxy.write(() => {
            proxy.create("SubjectType", {uuid: "st", name: "Person", type: "Person", voided: false}, true);
            proxy.create("Gender", {uuid: "g", name: "Female", voided: false}, true);
            proxy.create("AddressLevel", {uuid: "village", name: "Village", level: 1, type: "Village", voided: false}, true);
            proxy.create("Concept", {uuid: "photo", name: "Photo", datatype: Concept.dataType.ImageV2, voided: false}, true);
        });
    });

    afterEach(() => rawDb && rawDb.close());

    const count = (table, where = "") => rawDb.executeSync(`SELECT COUNT(*) AS n FROM ${table} ${where}`).rows[0].n;
    const newPerson = (uuid = "p1") => {
        const p = Individual.createEmptyInstance();
        p.uuid = uuid;
        p.firstName = "Asha";
        p.subjectType = proxy.objects("SubjectType").filtered("uuid = $0", "st")[0];
        p.gender = proxy.objects("Gender").filtered("uuid = $0", "g")[0];
        p.lowestAddressLevel = proxy.objects("AddressLevel").filtered("uuid = $0", "village")[0];
        p.registrationDate = at;
        p.dateOfBirth = new Date("1990-01-01");
        return p;
    };
    const draft = () => {
        const d = ConsentDraft.start({notice: {uuid: "v1", versionLabel: "2026.1.0"}, language: "en"});
        d.signer = "Self";
        return d;
    };

    it("saves the person and the consent together, both queued for upload", () => {
        individualService.register(newPerson(), [], false, [], draft());

        expect(count("individual")).toBe(1);
        expect(count("consent", "WHERE individual_uuid = 'p1'")).toBe(1);
        expect(count("entity_queue", "WHERE entity = 'Individual'")).toBe(1);
        expect(count("entity_queue", "WHERE entity = 'Consent'")).toBe(1);
        const stored = individualService.findByUUID("p1");
        expect(stored.consents.length).toBe(1);
        expect(stored.consents[0].publishedNoticeUuid).toBe("v1");
        expect(stored.consents[0].source).toBe("app");
    });

    it("saves no person when saving the consent fails", () => {
        consentService.buildConsent = () => { throw new Error("consent failed"); };

        expect(() => individualService.register(newPerson(), [], false, [], draft())).toThrow("consent failed");

        expect(count("individual")).toBe(0);
        expect(count("consent")).toBe(0);
        expect(count("entity_queue")).toBe(0);
    });

    it("saves no consent when a step of the person's save after the consent fails", () => {
        services.get(IdentifierAssignmentService).assignPopulatedIdentifiersFromObservations = () => { throw new Error("identifier failed"); };

        expect(() => individualService.register(newPerson(), [], false, [], draft())).toThrow("identifier failed");

        expect(count("individual")).toBe(0);
        expect(count("consent")).toBe(0);
        expect(count("entity_queue")).toBe(0);
    });

    it("saves no consent when queueing the person for upload fails", () => {
        const original = proxy.create.bind(proxy);
        proxy.create = (schema, ...rest) => {
            if (schema === EntityQueue.schema.name && rest[0].entity === "Individual") throw new Error("queue failed");
            return original(schema, ...rest);
        };

        expect(() => individualService.register(newPerson(), [], false, [], draft())).toThrow("queue failed");

        proxy.create = original;
        expect(count("individual")).toBe(0);
        expect(count("consent")).toBe(0);
    });

    it("leaves nothing when the registration is abandoned before save", () => {
        newPerson();
        draft();
        expect(count("individual")).toBe(0);
        expect(count("consent")).toBe(0);
    });

    it("an edit never adds a consent, even with a draft passed", () => {
        individualService.register(newPerson(), [], false, [], draft());
        individualService.register(newPerson(), [], false, [], draft());

        expect(count("consent")).toBe(1);
        expect(individualService.findByUUID("p1").consents.length).toBe(1);
    });

    it("a registration without a consent draft saves no consent when consent is off", () => {
        individualService.register(newPerson(), [], false, []);
        expect(count("individual")).toBe(1);
        expect(count("consent")).toBe(0);
    });

    const switchConsentOn = () => rawDb.executeSync(
        `UPDATE subject_type SET settings = '{"consentRequired":true,"consentSwitchedOnDateTime":"2027-01-01T00:00:00.000Z"}' WHERE uuid = 'st'`);

    it("refuses a new person with no consent draft when consent is on, writing nothing", () => {
        switchConsentOn();

        expect(() => individualService.register(newPerson(), [], false, [])).toThrow(/consent/i);
        expect(() => individualService.register(newPerson(), [], false, [])).toThrow(expect.objectContaining({messageKey: "consentNotTakenOnSave"}));

        expect(count("individual")).toBe(0);
        expect(count("consent")).toBe(0);
        expect(count("entity_queue")).toBe(0);
    });

    it("saves a new person with a consent draft when consent is on", () => {
        switchConsentOn();
        individualService.register(newPerson(), [], false, [], draft());
        expect(count("individual")).toBe(1);
        expect(count("consent")).toBe(1);
    });

    it("saves an edit with no consent draft when consent is on", () => {
        individualService.register(newPerson(), [], false, [], draft());
        switchConsentOn();
        const edited = newPerson();
        edited.firstName = "Asha B";
        individualService.register(edited, [], false, []);
        expect(count("individual")).toBe(1);
        expect(count("consent")).toBe(1);
    });

    it("queues a photo in the consent for upload", () => {
        const d = draft();
        const photo = proxy.objects("Concept").filtered("uuid = $0", "photo")[0];
        d.observations = [Observation.create(photo, photo.getValueWrapperFor(JSON.stringify([{uri: "consent.jpg"}])))];

        individualService.register(newPerson(), [], false, [], d);

        expect(count("media_queue", "WHERE entity_name = 'Consent' AND file_name = 'consent.jpg'")).toBe(1);
    });
});
