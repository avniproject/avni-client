/**
 * avni-client#2278: the phone database gains tables for consents, withdrawals and published notices,
 * and a draft registration keeps the consent taken so far. A phone already on migration 0010 must
 * upgrade without losing the people it holds.
 *
 * Run: npx jest --selectProjects integration --testPathPattern ConsentTablesMigrationTest
 */
jest.mock("../../../../src/framework/bean/Service", () => () => (target) => target);
jest.mock("../../../../src/store/AppStore", () => ({__esModule: true, default: {}}));
jest.mock("../../../../src/framework/db/RealmFactory", () => ({__esModule: true, default: {}}));

import {open} from "@op-engineering/op-sqlite";
import {EntityMappingConfig} from "openchs-models";
import MigrationRunner from "../../../../src/framework/db/MigrationRunner";
import {journal, sqlFiles} from "../../../../src/framework/db/migrations/drizzleMigrations";
import SchemaGenerator from "../../../../src/framework/db/SchemaGenerator";
import SqliteProxy from "../../../../src/framework/db/SqliteProxy";

const TAG = "0011_consent_records_and_published_notices";
const upTo = (idx) => ({entries: journal.entries.filter(e => e.idx <= idx)});
const tables = (db) => db.executeSync("SELECT name FROM sqlite_master WHERE type = 'table'").rows.map(r => r.name);
const columns = (db, table) => db.executeSync(`PRAGMA table_info(${table})`).rows.map(r => r.name);
const count = (db, table) => db.executeSync(`SELECT COUNT(*) AS n FROM ${table}`).rows[0].n;

let db;

beforeEach(() => {
    db = open({});
});

afterEach(() => db && db.close());

it("has a migration for the consent tables", () => {
    expect(journal.entries.map(e => e.tag)).toContain(TAG);
});

it("creates the consent, withdrawal and published notice tables on a fresh install", () => {
    new MigrationRunner(db).runMigrations(journal, sqlFiles);
    expect(tables(db)).toEqual(expect.arrayContaining(["consent", "consent_withdrawal", "published_consent_notice"]));
    expect(columns(db, "published_consent_notice")).toContain("complete_languages");
    expect(tables(db)).not.toContain("published_consent_notice_complete_languages");
    expect(columns(db, "draft_subject")).toContain("consent_draft");
    expect(columns(db, "consent")).toEqual(expect.arrayContaining(["individual_uuid", "published_notice_uuid", "notice_language", "saved_date_time"]));
    expect(columns(db, "consent_withdrawal")).toEqual(expect.arrayContaining(["individual_uuid", "consent_uuid", "published_notice_uuid"]));
});

it("adds them on an upgrade from 0010 and keeps the people already there", () => {
    const runner = new MigrationRunner(db);
    runner.runMigrations(upTo(10), sqlFiles);
    expect(tables(db)).not.toContain("consent");
    db.executeSync("INSERT INTO individual (uuid, first_name, registration_date, voided) VALUES ('p1', 'Asha', 1730000000000, 0)");
    db.executeSync("INSERT INTO draft_subject (uuid, first_name, registration_date, updated_on) VALUES ('d1', 'Ravi', 1730000000000, 1730000000000)");
    runner.runMigrations(journal, sqlFiles);
    expect(count(db, "individual")).toBe(1);
    expect(count(db, "draft_subject")).toBe(1);
    expect(tables(db)).toEqual(expect.arrayContaining(["consent", "consent_withdrawal", "published_consent_notice"]));
    expect(columns(db, "draft_subject")).toContain("consent_draft");
});

describe("a notice's complete languages", () => {
    let rawDb, proxy;

    beforeEach(() => {
        rawDb = open({});
        const cfg = EntityMappingConfig.getInstance();
        const tableMetaMap = SchemaGenerator.generateAll(cfg);
        const realmSchemaMap = SchemaGenerator.buildRealmSchemaMap(cfg);
        for (const sql of SchemaGenerator.generateCreateTableStatements(tableMetaMap)) rawDb.executeSync(sql);
        proxy = new SqliteProxy(rawDb, cfg, tableMetaMap, realmSchemaMap);
    });

    afterEach(() => rawDb && rawDb.close());

    it("are stored as a JSON array on the notice and read back", () => {
        proxy.write(() => proxy.create("PublishedConsentNotice", {
            uuid: "n1", subjectTypeUuid: "st", versionOrder: 1, status: "live", reconsentRequired: false,
            completeLanguages: ["en", "hi_IN"], documents: "{}", voided: false
        }, true));
        const stored = rawDb.executeSync("SELECT complete_languages FROM published_consent_notice WHERE uuid = 'n1'").rows[0];
        expect(JSON.parse(stored.complete_languages)).toEqual(["en", "hi_IN"]);
        const notice = proxy.objects("PublishedConsentNotice").filtered("uuid = $0", "n1")[0];
        expect(Array.from(notice.completeLanguages)).toEqual(["en", "hi_IN"]);
    });
});
