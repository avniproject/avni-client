import {open} from "@op-engineering/op-sqlite";
import MigrationRunner from "../../../../src/framework/db/MigrationRunner";
import {journal, sqlFiles} from "../../../../src/framework/db/migrations/drizzleMigrations";

const statementsIn = (idx) => sqlFiles[journal.entries.find((entry) => entry.idx === idx).tag].split("--> statement-breakpoint").length;
const upTo = (idx) => ({entries: journal.entries.filter((entry) => entry.idx <= idx)});
const DRAFT_GROUP_MEMBERSHIP = 11;

describe("An upgrade of the SQLite database that is cut off halfway", () => {
    let db;
    const schema = (database) => database.executeSync("SELECT name, sql FROM sqlite_master ORDER BY name").rows;
    const versions = () => db.executeSync("SELECT version FROM schema_version ORDER BY version").rows.map(({version}) => version);

    beforeEach(() => {
        db = open({});
        new MigrationRunner(db).runMigrations(upTo(DRAFT_GROUP_MEMBERSHIP - 1), sqlFiles);
        db.executeSync("INSERT INTO draft_subject (uuid, first_name, registration_date, updated_on) VALUES ('draft', 'Asha', 1, 1)");
    });
    afterEach(() => db.close());

    const failOn = (pattern, occurrence) => {
        const executeSync = db.executeSync;
        let seen = 0;
        db.executeSync = function (sql, params) {
            if (pattern.test(sql) && ++seen === occurrence) throw new Error("disk full");
            return executeSync.call(db, sql, params);
        };
        return () => db.executeSync = executeSync;
    };

    const cases = Array.from({length: statementsIn(DRAFT_GROUP_MEMBERSHIP)}, (_, i) => [`at change ${i + 1}`, /^\s*ALTER TABLE/, i + 1]);
    [...cases, ["before the version is recorded", /INSERT INTO schema_version/, 1]].forEach(([name, pattern, occurrence]) =>
        it(`leaves the database as it was, and finishes on the next start: ${name}`, () => {
            const before = schema(db);
            const restore = failOn(pattern, occurrence);
            expect(() => new MigrationRunner(db).runMigrations(upTo(DRAFT_GROUP_MEMBERSHIP), sqlFiles)).toThrow("disk full");
            restore();
            expect(schema(db)).toEqual(before);

            expect(new MigrationRunner(db).runMigrations(upTo(DRAFT_GROUP_MEMBERSHIP), sqlFiles)).toEqual({from: DRAFT_GROUP_MEMBERSHIP - 1, to: DRAFT_GROUP_MEMBERSHIP});
            expect(versions()).toEqual(upTo(DRAFT_GROUP_MEMBERSHIP).entries.map(({idx}) => idx));
            expect(db.executeSync("SELECT first_name, group_subject_uuid FROM draft_subject").rows).toEqual([{first_name: "Asha", group_subject_uuid: null}]);
        }));
});
