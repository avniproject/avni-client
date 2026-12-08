import FileSystem from "../model/FileSystem";
import {Observation, Point} from "openchs-models";
import BaseService from "./BaseService";
import Service from "../framework/bean/Service";
import GlobalContext from "../GlobalContext";
import SettingsService from "./SettingsService";
import UserInfoService from "./UserInfoService";
import SqliteFactory from "../framework/db/SqliteFactory";
import General from "../utility/General";
import SqliteCounts from "./SqliteCounts";

@Service("metricsService")
export default class MetricsService extends BaseService {
    async getAppInfo() {
        const appInfo = {};
        if (this.db.isSqlite) {
            appInfo.dbSize = await FileSystem.getSqliteDBSize(SqliteFactory.getDbFullPath());
            // Taken after the last full sync; blank rather than 0 until there is one.
            const counts = await SqliteCounts.read(this.currentUsername());
            appInfo.observationCount = counts ? counts.observations : null;
            appInfo.pointCount = counts ? counts.points : null;
        } else {
            appInfo.dbSize = await FileSystem.getRealmDBSize();
            appInfo.observationCount = this.getCount(Observation.schema.name);
            appInfo.pointCount = this.getCount(Point.schema.name);
            // A count kept from an earlier spell on SQLite would be stale when the phone moves back.
            await SqliteCounts.forget();
        }
        // Both files are on every phone, and a moved phone keeps the one it left.
        appInfo.realmDbSize = await MetricsService._sizeOrNull(() => FileSystem.getRealmDBSize());
        appInfo.sqliteDbSize = await MetricsService._sizeOrNull(() => FileSystem.getSqliteDBSize(SqliteFactory.getDbFullPath()));
        // Active backend for visibility in server-side sync telemetry. Lets ops
        // queries compare admin intent (group membership) vs reality on device.
        try {
            appInfo.activeBackend = GlobalContext.getInstance().getActiveBackend() || 'realm';
        } catch (e) {
            appInfo.activeBackend = 'unknown';
        }
        // Always a present key, null included: its presence is what marks a row as one that
        // reports phase durations at all, now that the phases themselves are sparse.
        appInfo.pageSize = this.getService(SettingsService).getSettings().pageSize ?? null;
        return appInfo;
    }

    static async _sizeOrNull(getSize) {
        try {
            return await getSize();
        } catch (e) {
            General.logWarn("MetricsService", `Could not read a database size: ${e.message}`);
            return null;
        }
    }

    // Not awaited by the sync. The scan runs on its own read-only connection, which neither blocks the JS thread nor holds the app connection's lock.
    refreshSqliteCounts(openConnection = () => SqliteFactory.openReadOnlyConnection()) {
        if (!this.db.isSqlite) return Promise.resolve();
        return SqliteCounts.start(async () => {
            const username = this.currentUsername();
            if (!username) return null;
            const connection = await openConnection();
            try {
                const described = await connection.execute(
                    "SELECT m.name AS table_name, c.name AS column_name FROM sqlite_master m JOIN pragma_table_info(m.name) c " +
                    "WHERE m.type = 'table' AND m.sql NOT LIKE 'CREATE VIRTUAL%'");
                const existing = new Map();
                ((described && described.rows) || []).forEach(({table_name, column_name}) => {
                    const table = String(table_name).toLowerCase();
                    if (!existing.has(table)) existing.set(table, new Set());
                    existing.get(table).add(String(column_name).toLowerCase());
                });
                const sql = this.db.countObservationsAndPointsSql(existing);
                if (!sql) {
                    // None of the tables it counts: a database it cannot read. Blank, not the last database's numbers.
                    await SqliteCounts.forget();
                    return null;
                }
                const result = await connection.execute(sql);
                const row = (result && result.rows && result.rows[0]) || {};
                return {username, observations: Number(row.observations) || 0, points: Number(row.points) || 0};
            } finally {
                try {
                    connection.close();
                } catch (e) {
                    General.logWarn("MetricsService", `Could not close the counting connection: ${e.message}`);
                }
            }
        });
    }

    currentUsername() {
        try {
            return this.getService(UserInfoService).getUserInfo().username || null;
        } catch (e) {
            return null;
        }
    }
}
