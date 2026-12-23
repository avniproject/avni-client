jest.mock("@react-native-async-storage/async-storage", () => require("@react-native-async-storage/async-storage/jest/async-storage-mock"));
jest.mock("react-native-device-info", () => ({}));
jest.mock("../../../../src/framework/db/SqliteFactory", () => ({}));

import {EntityMappingConfig} from "openchs-models";
import AsyncStorage from "@react-native-async-storage/async-storage";
import SchemaGenerator from "../../../../src/framework/db/SchemaGenerator";
import SqliteProxy from "../../../../src/framework/db/SqliteProxy";
import MetricsService from "../../../../src/service/MetricsService";
import {SQLITE_COUNTS_KEY} from "../../../../src/service/SqliteCounts";
import {open} from "@op-engineering/op-sqlite";

const obs = (conceptUuid, value) => ({concept: {uuid: conceptUuid}, valueJSON: JSON.stringify({answer: value})});

// #2261: the count is one query, run on its own connection after a full sync.
describe("counting observations and points stored inside their parent rows", () => {
    let rawDb, proxy;

    const count = () => {
        const row = rawDb.executeSync(proxy.countObservationsAndPointsSql()).rows[0];
        return {observations: row.observations, points: row.points};
    };

    const addRecords = () => {
        const at = new Date(2026, 0, 1);
        proxy.write(() => {
            const create = (schema, data) => proxy.create(schema, data, true, {skipHydration: true});
            create("SubjectType", {uuid: "st", name: "Person", voided: false, active: true, type: "Person"});
            create("EncounterType", {uuid: "et", name: "Visit", voided: false, active: true});
            create("Individual", {
                uuid: "i-1", firstName: "A", registrationDate: at, voided: false, subjectType: {uuid: "st"},
                observations: [obs("c1", 1), obs("c2", 2)], registrationLocation: {x: 1.5, y: 2.5},
                subjectLocation: {coordinates: {x: 7, y: 8}, accuracy: 4},
            });
            create("Individual", {
                uuid: "i-2", firstName: "B", registrationDate: at, voided: false, subjectType: {uuid: "st"},
                subjectLocation: {accuracy: 4},
            });
            create("Encounter", {
                uuid: "e-1", individual: {uuid: "i-1"}, encounterType: {uuid: "et"}, encounterDateTime: at, voided: false,
                observations: [obs("c1", 3)], cancelObservations: [obs("c3", 4)],
                encounterLocation: {x: 3, y: 4}, cancelLocation: {x: 5, y: 6},
            });
        });
    };

    beforeEach(() => {
        rawDb = open({});
        const cfg = EntityMappingConfig.getInstance();
        const tableMetaMap = SchemaGenerator.generateAll(cfg);
        rawDb.executeSync("PRAGMA foreign_keys = OFF");
        for (const sql of SchemaGenerator.generateCreateTableStatements(tableMetaMap)) rawDb.executeSync(sql);
        proxy = new SqliteProxy(rawDb, cfg, tableMetaMap, SchemaGenerator.buildRealmSchemaMap(cfg));
    });

    afterEach(() => rawDb.close());

    it("reads zero on an empty database", () => {
        expect(count()).toEqual({observations: 0, points: 0});
    });

    it("counts every observation and point across subjects, visits and cancellations, subject location included", () => {
        addRecords();

        expect(count()).toEqual({observations: 4, points: 4});
    });

    it("skips a stored value that is not valid JSON instead of failing the whole count", () => {
        addRecords();
        rawDb.executeSync("UPDATE individual SET observations = 'not json' WHERE uuid = 'i-1'");

        expect(count()).toEqual({observations: 2, points: 4});
    });

    it("reads each table once, so a subject's location costs no extra read", () => {
        const reads = proxy.countObservationsAndPointsSql().match(/FROM individual\b/g) || [];

        expect(reads).toHaveLength(1);
    });

    const describeColumns = () => {
        const existing = new Map();
        rawDb.executeSync("SELECT m.name AS t, c.name AS c FROM sqlite_master m JOIN pragma_table_info(m.name) c WHERE m.type = 'table'")
            .rows.forEach(({t, c}) => { if (!existing.has(t)) existing.set(t, new Set()); existing.get(t).add(c); });
        return existing;
    };
    const countWith = (existing) => {
        const row = rawDb.executeSync(proxy.countObservationsAndPointsSql(existing)).rows[0];
        return {observations: row.observations, points: row.points};
    };

    it("leaves out a table the database does not have", () => {
        addRecords();
        rawDb.executeSync("DROP TABLE encounter");

        expect(countWith(describeColumns())).toEqual({observations: 2, points: 2});
    });

    it("leaves out a column the database does not have", () => {
        addRecords();
        rawDb.executeSync("ALTER TABLE encounter DROP COLUMN cancel_observations");

        expect(countWith(describeColumns())).toEqual({observations: 3, points: 4});
    });

    it("builds no query when the database has none of the counted tables", () => {
        expect(proxy.countObservationsAndPointsSql(new Map())).toBeNull();
    });

    describe("MetricsService.refreshSqliteCounts", () => {
        let service, connection, username;

        beforeEach(async () => {
            await AsyncStorage.clear();
            username = "user@org";
            service = new MetricsService(proxy, {});
            service.getService = () => ({getUserInfo: () => ({username})});
            // Stands in for the second connection to the same file; the count must use its async execute.
            connection = {
                execute: jest.fn(async (sql) => rawDb.executeSync(sql)),
                executeSync: jest.fn(() => { throw new Error("the count must not run synchronously"); }),
                close: jest.fn(),
            };
        });

        const kept = async () => JSON.parse(await AsyncStorage.getItem(SQLITE_COUNTS_KEY));

        it("keeps the count for the next sync's app info and closes its connection", async () => {
            addRecords();

            await service.refreshSqliteCounts(async () => connection);

            expect(connection.executeSync).not.toHaveBeenCalled();
            expect(connection.close).toHaveBeenCalledTimes(1);
            expect(await kept()).toEqual({username: "user@org", observations: 4, points: 4});
        });

        it("still counts when a table it knows of is missing from the database", async () => {
            addRecords();
            rawDb.executeSync("DROP TABLE encounter");

            await service.refreshSqliteCounts(async () => connection);

            expect(await kept()).toMatchObject({observations: 2, points: 2});
        });

        it("runs one count at a time", async () => {
            const opened = jest.fn(async () => connection);

            await Promise.all([service.refreshSqliteCounts(opened), service.refreshSqliteCounts(opened)]);

            expect(opened).toHaveBeenCalledTimes(1);
        });

        it("leaves the last kept count as it was when the count fails, and still closes the connection", async () => {
            await AsyncStorage.setItem(SQLITE_COUNTS_KEY, JSON.stringify({username: "user@org", observations: 9, points: 1}));
            connection.execute = jest.fn(async () => { throw new Error("disk I/O error"); });

            await expect(service.refreshSqliteCounts(async () => connection)).resolves.toBeUndefined();

            expect(connection.close).toHaveBeenCalledTimes(1);
            expect(await kept()).toMatchObject({observations: 9, points: 1});
        });

        it("does not throw when the connection cannot be opened", async () => {
            await expect(service.refreshSqliteCounts(async () => { throw new Error("no key"); })).resolves.toBeUndefined();
        });

        it("sends blank, rather than zeros or the last database's numbers, when none of the counted tables are found", async () => {
            await AsyncStorage.setItem(SQLITE_COUNTS_KEY, JSON.stringify({username: "user@org", observations: 9, points: 1}));
            connection.execute = jest.fn(async (sql) => /sqlite_master/.test(sql) ? {rows: []} : rawDb.executeSync(sql));

            await service.refreshSqliteCounts(async () => connection);

            expect(await kept()).toBeNull();
            expect(connection.close).toHaveBeenCalledTimes(1);
        });

        it("matches table and column names whatever their case", async () => {
            addRecords();
            connection.execute = jest.fn(async (sql) => {
                const result = rawDb.executeSync(sql);
                if (!/sqlite_master/.test(sql)) return result;
                return {rows: result.rows.map(r => ({table_name: r.table_name.toUpperCase(), column_name: r.column_name.toUpperCase()}))};
            });

            await service.refreshSqliteCounts(async () => connection);

            expect(await kept()).toMatchObject({observations: 4, points: 4});
        });

        it("keeps counting on later syncs after building the query threw", async () => {
            const build = jest.spyOn(proxy, "countObservationsAndPointsSql").mockImplementationOnce(() => { throw new Error("no table map"); });

            await service.refreshSqliteCounts(async () => connection);
            await service.refreshSqliteCounts(async () => connection);

            expect(build).toHaveBeenCalledTimes(2);
            expect(await kept()).toMatchObject({observations: 0, points: 0});
        });

        it("keeps nothing without a user to keep it for", async () => {
            username = null;
            const opened = jest.fn(async () => connection);

            await service.refreshSqliteCounts(opened);

            expect(opened).not.toHaveBeenCalled();
            expect(await kept()).toBeNull();
        });
    });
});
