/**
 * avni-client#2278: the phone keeps every published notice it syncs, and picks the one to show, wholly in one
 * language. Run on the SQLite database; the Realm side reads the same through the same service.
 *
 * Run: npx jest --selectProjects integration --testPathPattern PublishedConsentNoticeServiceSqliteTest
 */
jest.mock("../../../src/framework/bean/Service", () => () => (target) => target);
jest.mock("../../../src/store/AppStore", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/framework/db/RealmFactory", () => ({__esModule: true, default: {}}));

import _ from "lodash";
import {EntityMappingConfig} from "openchs-models";
import SchemaGenerator from "../../../src/framework/db/SchemaGenerator";
import SqliteProxy from "../../../src/framework/db/SqliteProxy";
import RepositoryFactory from "../../../src/repository/RepositoryFactory";
import PublishedConsentNoticeService from "../../../src/service/consent/PublishedConsentNoticeService";
import {open} from "@op-engineering/op-sqlite";

const section = (text) => ({heading: null, paragraphs: [text], items: []});
const doc = (text) => ({sections: [section(`${text} consent`)], withdrawalSections: [section(`${text} withdrawal`)], hash: `${text}-hash`});
const st = {uuid: "st"};

describe("PublishedConsentNoticeService on SQLite", () => {
    let rawDb, proxy, service;

    beforeEach(() => {
        rawDb = open({});
        const cfg = EntityMappingConfig.getInstance();
        const tableMetaMap = SchemaGenerator.generateAll(cfg);
        const realmSchemaMap = SchemaGenerator.buildRealmSchemaMap(cfg);
        for (const sql of SchemaGenerator.generateCreateTableStatements(tableMetaMap)) rawDb.executeSync(sql);
        proxy = new SqliteProxy(rawDb, cfg, tableMetaMap, realmSchemaMap);
        const repositoryFactory = new RepositoryFactory(proxy);
        const context = {getRepositoryFactory: () => repositoryFactory, getService: () => undefined};
        service = new PublishedConsentNoticeService(proxy, context);
    });

    afterEach(() => rawDb && rawDb.close());

    // proxy.create(..., true) is the write sync uses for a pulled record.
    const notice = (uuid, fields = {}) => proxy.write(() => proxy.create("PublishedConsentNotice", {
        uuid, subjectTypeUuid: "st", versionLabel: uuid, versionOrder: 1, status: "live", reconsentRequired: false,
        documents: JSON.stringify({en: doc("en")}), completeLanguages: ["en"], voided: false, ...fields
    }, true));

    it("the live notice is the live row for the subject type", () => {
        notice("v1", {versionOrder: 1, status: "superseded"});
        notice("v2", {versionOrder: 2, status: "live"});
        notice("v9", {versionOrder: 9, status: "live", subjectTypeUuid: "other"});
        expect(service.getLive(st).uuid).toBe("v2");
    });

    it("ignores voided notices", () => {
        notice("v2", {voided: true});
        expect(service.getLive(st)).toBeNull();
        expect(service.getNewest(st)).toBeNull();
        expect(service.allFor(st)).toEqual([]);
    });

    it("has no live notice for a subject type with none", () => {
        expect(service.getLive(st)).toBeNull();
        expect(service.getLive(null)).toBeNull();
    });

    it("keeps older notices after a newer one arrives", () => {
        notice("v1", {versionOrder: 1, status: "live"});
        notice("v1", {versionOrder: 1, status: "superseded"});
        notice("v2", {versionOrder: 2, status: "live"});
        expect(service.allFor(st).map(n => n.uuid)).toEqual(["v1", "v2"]);
        expect(service.findByUuid("v1").status).toBe("superseded");
    });

    it("finds a notice by uuid even when it is voided, for an old consent", () => {
        notice("v1", {voided: true});
        expect(service.findByUuid("v1").uuid).toBe("v1");
        expect(service.findByUuid("nope")).toBeNull();
    });

    it("shows a language that is not complete wholly in English, never a mix", () => {
        notice("v1", {documents: JSON.stringify({en: doc("en"), ka_IN: doc("ka")}), completeLanguages: ["en"]});
        const shown = service.documentFor(service.getLive(st), "ka_IN");
        expect(shown.language).toBe("en");
        expect(shown.sections).toEqual(doc("en").sections);
        expect(shown.withdrawalSections).toEqual(doc("en").withdrawalSections);
        expect(shown.hash).toBe("en-hash");
        expect(shown.completeLanguages).toEqual(["en"]);
        expect(shown.notice.uuid).toBe("v1");
    });

    it("shows the language picked when the notice is complete in it", () => {
        notice("v1", {documents: JSON.stringify({en: doc("en"), hi_IN: doc("hi")}), completeLanguages: ["en", "hi_IN"]});
        const shown = service.documentFor(service.getLive(st), "en", "hi_IN");
        expect(shown.language).toBe("hi_IN");
        expect(shown.hash).toBe("hi-hash");
        expect(shown.completeLanguages).toEqual(["en", "hi_IN"]);
    });

    it("falls back to English when the language chosen is listed complete but has no text", () => {
        notice("v1", {documents: JSON.stringify({en: doc("en")}), completeLanguages: ["en", "hi_IN"]});
        const shown = service.documentFor(service.getLive(st), "hi_IN");
        expect(shown.language).toBe("en");
        expect(shown.hash).toBe("en-hash");
    });

    it("gives nothing for a notice with no English text", () => {
        notice("v1", {documents: "{}", completeLanguages: ["en"]});
        expect(service.documentFor(service.getLive(st), "en")).toBeNull();
    });

    it("gives nothing for a notice complete in no language", () => {
        notice("v1", {completeLanguages: []});
        expect(service.documentFor(service.getLive(st), "en")).toBeNull();
    });

    it("gives nothing, without failing, for a notice whose text cannot be read", () => {
        notice("v1", {documents: "{not json"});
        expect(service.documentFor(service.getLive(st), "en")).toBeNull();
        expect(service.documentFor(null, "en")).toBeNull();
    });

    it("a withdrawal shows the newest notice on the phone, live or not", () => {
        notice("v1", {versionOrder: 1, status: "live"});
        notice("v2", {versionOrder: 2, status: "superseded", documents: JSON.stringify({en: doc("v2")})});
        const shown = service.withdrawalDocumentFor(st, "en");
        expect(shown.notice.uuid).toBe("v2");
        expect(shown.withdrawalSections).toEqual(doc("v2").withdrawalSections);
    });

    it("a withdrawal has no notice to show when the phone has none", () => {
        expect(service.withdrawalDocumentFor(st, "en")).toBeNull();
    });
});
