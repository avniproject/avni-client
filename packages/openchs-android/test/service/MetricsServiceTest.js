const mockSizes = {};
jest.mock("react-native-fs", () => ({
    DocumentDirectoryPath: "/docs",
    exists: jest.fn(async (path) => path in mockSizes),
    stat: jest.fn(async (path) => {
        if (!(path in mockSizes)) throw new Error(`ENOENT ${path}`);
        return {size: mockSizes[path]};
    }),
}));
jest.mock("react-native-device-info", () => ({}));
jest.mock("@react-native-async-storage/async-storage", () => require("@react-native-async-storage/async-storage/jest/async-storage-mock"));
jest.mock("@op-engineering/op-sqlite", () => ({open: jest.fn()}));
jest.mock("../../src/service/SettingsService", () => class SettingsService {});
jest.mock("../../src/framework/db/SqliteFactory", () => ({getDbFullPath: () => "/docs/avni_sqlite.db"}));

import MetricsService from "../../src/service/MetricsService";
import GlobalContext from "../../src/GlobalContext";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {SQLITE_COUNTS_KEY} from "../../src/service/SqliteCounts";

const setSizes = (sizes) => {
    Object.keys(mockSizes).forEach(k => delete mockSizes[k]);
    Object.assign(mockSizes, sizes);
};

const serviceOn = (db, backend, username = "user@org") => {
    jest.spyOn(GlobalContext, "getInstance").mockReturnValue({getActiveBackend: () => backend});
    const service = new MetricsService(db, {});
    service.getService = () => ({getSettings: () => ({pageSize: 100}), getUserInfo: () => ({username})});
    return service;
};

const keepCounts = (counts) => AsyncStorage.setItem(SQLITE_COUNTS_KEY, JSON.stringify(counts));

describe("MetricsService", () => {
    beforeEach(() => AsyncStorage.clear());
    afterEach(() => jest.restoreAllMocks());

    describe("getAppInfo, read as a sync starts", () => {
        it("reports both databases' sizes, whichever is active", async () => {
            setSizes({"/docs/default.realm": 999, "/docs/avni_sqlite.db": 4096, "/docs/avni_sqlite.db-wal": 1024});

            expect(await serviceOn({isSqlite: true}, "sqlite").getAppInfo()).toMatchObject({realmDbSize: 999, sqliteDbSize: 5120});
            const onRealm = serviceOn({}, "realm");
            onRealm.getCount = () => 0;
            expect(await onRealm.getAppInfo()).toMatchObject({dbSize: 999, realmDbSize: 999, sqliteDbSize: 5120});
        });

        it("sends a missing file's size blank and still reports the rest", async () => {
            setSizes({"/docs/avni_sqlite.db": 4096});

            expect(await serviceOn({isSqlite: true}, "sqlite").getAppInfo()).toMatchObject({dbSize: 4096, realmDbSize: null, sqliteDbSize: 4096});
        });

        it("on SQLite, reports the SQLite file and its write-ahead log, not the leftover Realm file", async () => {
            setSizes({"/docs/default.realm": 999, "/docs/avni_sqlite.db": 4096, "/docs/avni_sqlite.db-wal": 1024});

            const appInfo = await serviceOn({isSqlite: true}, "sqlite").getAppInfo();

            expect(appInfo).toMatchObject({dbSize: 5120, activeBackend: "sqlite"});
        });

        it("on SQLite, reads no records while the sync waits, and sends the counts blank rather than 0 until one is kept", async () => {
            setSizes({"/docs/avni_sqlite.db": 4096});
            const db = {isSqlite: true, objects: jest.fn(), execQuery: jest.fn()};

            const appInfo = await serviceOn(db, "sqlite").getAppInfo();

            expect(db.objects).not.toHaveBeenCalled();
            expect(db.execQuery).not.toHaveBeenCalled();
            expect(appInfo).toMatchObject({observationCount: null, pointCount: null});
        });

        it("on SQLite, sends the counts kept after the last full sync", async () => {
            setSizes({"/docs/avni_sqlite.db": 4096});
            await keepCounts({username: "user@org", observations: 104, points: 12});
            const db = {isSqlite: true, objects: jest.fn(), execQuery: jest.fn()};

            const appInfo = await serviceOn(db, "sqlite").getAppInfo();

            expect(db.execQuery).not.toHaveBeenCalled();
            expect(appInfo).toMatchObject({observationCount: 104, pointCount: 12});
        });

        it("on SQLite, does not send counts kept for another user", async () => {
            setSizes({"/docs/avni_sqlite.db": 4096});
            await keepCounts({username: "someone-else@org", observations: 104, points: 12});

            const appInfo = await serviceOn({isSqlite: true}, "sqlite").getAppInfo();

            expect(appInfo).toMatchObject({observationCount: null, pointCount: null});
        });

        it("on SQLite, sends blank counts when what is kept cannot be read", async () => {
            setSizes({"/docs/avni_sqlite.db": 4096});
            await AsyncStorage.setItem(SQLITE_COUNTS_KEY, "{not json");

            const appInfo = await serviceOn({isSqlite: true}, "sqlite").getAppInfo();

            expect(appInfo).toMatchObject({observationCount: null, pointCount: null});
        });

        it("on Realm, keeps reporting the Realm file and its row counts", async () => {
            setSizes({"/docs/default.realm": 999, "/docs/avni_sqlite.db": 4096});
            const service = serviceOn({}, "realm");
            service.getCount = (name) => ({Observation: 7, Point: 2})[name];

            const appInfo = await service.getAppInfo();

            expect(appInfo).toMatchObject({dbSize: 999, observationCount: 7, pointCount: 2, activeBackend: "realm"});
        });

        it("on Realm, forgets counts kept from an earlier spell on SQLite", async () => {
            setSizes({"/docs/default.realm": 999});
            await keepCounts({username: "user@org", observations: 104, points: 12});
            const service = serviceOn({}, "realm");
            service.getCount = () => 0;

            await service.getAppInfo();

            expect(await AsyncStorage.getItem(SQLITE_COUNTS_KEY)).toBeNull();
        });
    });

    describe("refreshSqliteCounts", () => {
        it("does nothing on Realm", async () => {
            const opened = jest.fn();

            await serviceOn({}, "realm").refreshSqliteCounts(opened);

            expect(opened).not.toHaveBeenCalled();
        });
    });

});
