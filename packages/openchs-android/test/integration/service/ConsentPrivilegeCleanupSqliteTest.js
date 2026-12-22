/**
 * avni-client#2278: when a user loses View subject on a subject type, the phone removes that type's consents and
 * withdrawals with its people, and forgets where it had got to pulling them, so they come back if access returns.
 * A reset of the subject type forgets the same.
 *
 * Run: npx jest --selectProjects integration --testPathPattern ConsentPrivilegeCleanupSqliteTest
 */
jest.mock("../../../src/framework/bean/Service", () => () => (target) => target);
jest.mock("../../../src/store/AppStore", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/framework/db/RealmFactory", () => ({__esModule: true, default: {}}));

import _ from "lodash";
import {EntityMappingConfig, EntityMetaData} from "openchs-models";
import SchemaGenerator from "../../../src/framework/db/SchemaGenerator";
import SqliteProxy from "../../../src/framework/db/SqliteProxy";
import RepositoryFactory from "../../../src/repository/RepositoryFactory";
import PrivilegeService from "../../../src/service/PrivilegeService";
import EntitySyncStatusService from "../../../src/service/EntitySyncStatusService";
import FormMappingService from "../../../src/service/FormMappingService";
import ChecklistService from "../../../src/service/ChecklistService";
import {open} from "@op-engineering/op-sqlite";

const at = new Date("2027-06-01T10:00:00.000Z");

describe("consents and withdrawals when access is lost or sync is reset, on SQLite", () => {
    let rawDb, proxy, services, privilegeService, entitySyncStatusService;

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
        services.set(FormMappingService, {formMappingByCriteria: () => []});
        services.set(ChecklistService, {checklistByCriteria: () => []});
        privilegeService = new PrivilegeService(proxy, context);
        services.set(PrivilegeService, privilegeService);
        entitySyncStatusService = new EntitySyncStatusService(proxy, context);

        const create = (schema, data) => proxy.write(() => proxy.create(schema, data, true));
        ["st", "other"].forEach(st => {
            create("SubjectType", {uuid: st, name: st, type: "Person", voided: false});
            create("Individual", {uuid: `${st}-p`, firstName: st, subjectType: {uuid: st}, registrationDate: at, voided: false});
            create("Consent", {uuid: `${st}-c`, individual: {uuid: `${st}-p`}, publishedNoticeUuid: "n", consentDate: at, savedDateTime: at, voided: false});
            create("ConsentWithdrawal", {uuid: `${st}-w`, individual: {uuid: `${st}-p`}, consentUuid: `${st}-c`, withdrawalDate: at, savedDateTime: at, voided: false});
            ["Individual", "Consent", "ConsentWithdrawal"].forEach(name =>
                create("EntitySyncStatus", {uuid: `${st}-${name}`, entityName: name, loadedSince: at, entityTypeUuid: st}));
        });
    });

    afterEach(() => rawDb && rawDb.close());

    const uuidsIn = (table) => rawDb.executeSync(`SELECT uuid FROM ${table} ORDER BY uuid`).rows.map(r => r.uuid);
    const markers = () => rawDb.executeSync("SELECT entity_name, entity_type_uuid FROM entity_sync_status WHERE entity_name IN ('Consent', 'ConsentWithdrawal') ORDER BY entity_type_uuid, entity_name")
        .rows.map(r => `${r.entity_type_uuid}/${r.entity_name}`);

    it("losing View subject removes that subject type's consents and withdrawals, and keeps the other type's", () => {
        privilegeService.deleteSubjects(["st"], "subjectType.uuid");

        expect(uuidsIn("consent")).toEqual(["other-c"]);
        expect(uuidsIn("consent_withdrawal")).toEqual(["other-w"]);
        expect(uuidsIn("individual")).toEqual(["other-p"]);
    });

    it("losing View subject forgets where the consent pulls had got to, through the person's rewind", () => {
        entitySyncStatusService.deleteRevokedEntries({entityName: "Individual"}, ["st"]);

        expect(markers()).toEqual(["other/Consent", "other/ConsentWithdrawal"]);
    });

    it("the sync's own privilege sweep rewinds consents and withdrawals by their own names", () => {
        entitySyncStatusService.deleteRevokedEntries({entityName: "Consent"}, ["st"]);
        entitySyncStatusService.deleteRevokedEntries({entityName: "ConsentWithdrawal"}, ["st"]);

        expect(markers()).toEqual(["other/Consent", "other/ConsentWithdrawal"]);
    });

    it("a sync for a user without View subject on a type drops that type's consent pulls and rewinds them", () => {
        services.set(PrivilegeService, {
            hasAllPrivileges: () => false,
            getRevokedEntityTypeUuidList: (entity, name, param) => (param === "subjectTypeUuid" ? ["st"] : []),
        });
        const syncDetails = ["st", "other"].flatMap(st => ["Consent", "ConsentWithdrawal"].map(entityName => ({entityName, entityTypeUuid: st})));
        const consentMetadata = EntityMetaData.model().filter(m => _.includes(["Consent", "ConsentWithdrawal"], m.entityName));

        const kept = entitySyncStatusService.removeRevokedPrivileges(consentMetadata, syncDetails);

        expect(kept.map(d => `${d.entityTypeUuid}/${d.entityName}`)).toEqual(["other/Consent", "other/ConsentWithdrawal"]);
        expect(markers()).toEqual(["other/Consent", "other/ConsentWithdrawal"]);
    });

    it("a reset of the subject type forgets where the consent pulls had got to", () => {
        entitySyncStatusService.rewindForSubjectType("st");

        expect(markers()).toEqual(["other/Consent", "other/ConsentWithdrawal"]);
    });
});
