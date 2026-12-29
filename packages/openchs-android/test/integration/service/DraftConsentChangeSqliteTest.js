/**
 * avni-client#2285: Change consent on a registration that already has a draft rewrites the draft's consent, so the
 * draft never points at the files the old consent had, which are deleted.
 *
 * Run: npx jest --selectProjects integration --testPathPattern DraftConsentChangeSqliteTest
 */
import {assert} from "chai";

jest.mock("../../../src/framework/bean/Service", () => () => (target) => target);
jest.mock("../../../src/store/AppStore", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/framework/db/RealmFactory", () => ({__esModule: true, default: {}}));

import {DraftSubject, EntityMappingConfig} from "openchs-models";
import SchemaGenerator from "../../../src/framework/db/SchemaGenerator";
import SqliteProxy from "../../../src/framework/db/SqliteProxy";
import RepositoryFactory from "../../../src/repository/RepositoryFactory";
import DraftSubjectService from "../../../src/service/draft/DraftSubjectService";
import {open} from "@op-engineering/op-sqlite";

describe("a draft registration's consent after Change consent", () => {
    let rawDb, proxy, service;

    beforeEach(() => {
        rawDb = open({});
        const cfg = EntityMappingConfig.getInstance();
        const tableMetaMap = SchemaGenerator.generateAll(cfg);
        rawDb.executeSync("PRAGMA foreign_keys = OFF");
        for (const sql of SchemaGenerator.generateCreateTableStatements(tableMetaMap)) rawDb.executeSync(sql);
        proxy = new SqliteProxy(rawDb, cfg, tableMetaMap, SchemaGenerator.buildRealmSchemaMap(cfg));
        const repositoryFactory = new RepositoryFactory(proxy);
        service = new DraftSubjectService(proxy, {getRepositoryFactory: () => repositoryFactory, getService: () => undefined});
    });

    afterEach(() => rawDb && rawDb.close());

    const oldConsent = {signer: "SELF", observations: [{conceptUUID: "c-photo", valueJSON: JSON.stringify({answer: "old.jpg"})}]};
    const newConsent = {signer: "PARENT_OR_GUARDIAN_OF_MINOR", observations: [{conceptUUID: "c-photo", valueJSON: JSON.stringify({answer: "new.jpg"})}]};
    const seed = () => proxy.write(() => proxy.create("DraftSubject", {uuid: "p-1", subjectType: {uuid: "st"}, firstName: "Ravi",
        registrationDate: new Date(), observations: [], updatedOn: new Date(), consentDraft: JSON.stringify(oldConsent)}, true, {skipHydration: true}));
    const stored = () => new DraftSubject(proxy.objectForPrimaryKey("DraftSubject", "p-1")).getConsentDraft();

    it("holds the new consent and keeps everything else in the draft", () => {
        seed();
        assert.isTrue(service.updateConsentDraft("p-1", newConsent));
        assert.deepEqual(stored(), newConsent);
        assert.equal(proxy.objectForPrimaryKey("DraftSubject", "p-1").firstName, "Ravi");
    });

    it("writes nothing when the registration has no draft", () => {
        assert.isFalse(service.updateConsentDraft("p-1", newConsent));
        assert.isNull(proxy.objectForPrimaryKey("DraftSubject", "p-1") || null);
    });
});
