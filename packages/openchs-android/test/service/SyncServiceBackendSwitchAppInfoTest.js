// A sync that moves the phone to another database reads the app info again at the end.

// Native leaf modules pulled in transitively by SyncService's import tree.
jest.mock('react-native-randombytes', () => ({
    randomBytes: (n, cb) => { const b = new Uint8Array(n || 16); if (cb) cb(null, b); return b; },
}));
jest.mock('react-native-zip-archive', () => ({
    zip: jest.fn(), unzip: jest.fn(), subscribe: jest.fn(() => ({remove: jest.fn()})),
}));
jest.mock('react-native-keychain', () => ({
    getGenericPassword: jest.fn(async () => false),
    setGenericPassword: jest.fn(async () => {}),
    resetGenericPassword: jest.fn(async () => {}),
}));
jest.mock('../../src/utility/General', () => ({
    __esModule: true,
    default: {logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logDebug: jest.fn()},
}));
jest.mock('../../src/task/PruneMedia', () => ({pruneConceptMedia: jest.fn(async () => {})}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import moment from 'moment';
import SyncService from '../../src/service/SyncService';
import {SyncTelemetryActionNames} from '../../src/action/SyncTelemetryActions';

const {SYNC_BUTTON} = SyncService.syncSources;
const LOCK = 'lock-backend-switch';

const REALM_AT_START = {dbSize: 851968, observationCount: 0, pointCount: 0, activeBackend: 'realm', pageSize: null};
const SQLITE_AT_END = {dbSize: 7680656, observationCount: null, pointCount: null, activeBackend: 'sqlite', pageSize: null};

// sqliteAtEnd: whether the sync moved the phone to SQLite. getAppInfo answers from the database active when it is called.
function buildSyncService({sqliteAtStart = false, sqliteAtEnd = true, secondReadFails = false, serverSyncFails = false} = {}) {
    const svc = Object.create(SyncService.prototype);
    svc.syncLock = LOCK;
    svc.db = {isSqlite: sqliteAtStart, optimize: jest.fn()};
    svc.mediaQueueService = {isMediaUploadRequired: () => false};
    svc.entityQueueService = {getPresentEntities: () => []};
    svc.metricsService = {
        getAppInfo: jest.fn(async () => {
            if (svc.metricsService.getAppInfo.mock.calls.length > 1 && secondReadFails) throw new Error('stat failed');
            return svc.db.isSqlite ? {...SQLITE_AT_END} : {...REALM_AT_START};
        }),
        refreshSqliteCounts: jest.fn(async () => {}),
    };
    svc.dispatchAction = jest.fn();
    svc.getService = jest.fn((name) => name === 'syncTelemetryService'
        ? {getLatestCompletedFullSync: () => ({syncEndTime: moment().subtract(1, 'hours').toDate()})}
        : undefined);
    svc.dataServerSync = jest.fn(async () => {
        svc.db.isSqlite = sqliteAtEnd;
        if (serverSyncFails) throw new Error('failed after the move');
    });
    svc.telemetrySync = jest.fn(async () => {});
    svc.logSyncCompleteEvent = jest.fn();
    svc.clearDataIn = jest.fn();
    svc.downloadNewsImages = jest.fn(async () => {});
    return svc;
}

const runSync = (svc) => svc.sync(LOCK, [], () => {}, () => {}, {}, Date.now(), SYNC_BUTTON, null);
const completedAction = (svc) => {
    const call = svc.dispatchAction.mock.calls.find(([type]) => type === SyncTelemetryActionNames.SYNC_COMPLETED);
    return call && (call[1] || {});
};

describe('SyncService.sync when the sync moves the phone to another database', () => {
    beforeEach(async () => await AsyncStorage.clear());

    it('completes with the new database\'s app info when the sync moved the phone from Realm to SQLite', async () => {
        const svc = buildSyncService({sqliteAtStart: false, sqliteAtEnd: true});

        await runSync(svc);

        expect(svc.metricsService.getAppInfo).toHaveBeenCalledTimes(2);
        expect(completedAction(svc).appInfo).toEqual(SQLITE_AT_END);
    });

    it('reads the app info once when the database did not change', async () => {
        const svc = buildSyncService({sqliteAtStart: true, sqliteAtEnd: true});

        await runSync(svc);

        expect(svc.metricsService.getAppInfo).toHaveBeenCalledTimes(1);
        expect(completedAction(svc).appInfo).toBeUndefined();
    });

    it('still completes the sync, with the start\'s app info, when the second read fails', async () => {
        const svc = buildSyncService({sqliteAtStart: false, sqliteAtEnd: true, secondReadFails: true});

        await expect(runSync(svc)).resolves.toBe(SYNC_BUTTON);

        expect(completedAction(svc).appInfo).toBeUndefined();
        expect(svc.telemetrySync).toHaveBeenCalled();
    });

    const refreshedAction = (svc) => {
        const call = svc.dispatchAction.mock.calls.find(([type]) => type === SyncTelemetryActionNames.APP_INFO_REFRESHED);
        return call && call[1];
    };

    it('hands the new database\'s app info to the failure record when the sync fails after the move', async () => {
        const svc = buildSyncService({sqliteAtStart: false, sqliteAtEnd: true, serverSyncFails: true});

        await expect(runSync(svc)).rejects.toThrow('failed after the move');

        expect(refreshedAction(svc).appInfo).toEqual(SQLITE_AT_END);
        expect(completedAction(svc)).toBeUndefined();
    });

    it('reads nothing again when a sync fails without changing the database', async () => {
        const svc = buildSyncService({sqliteAtStart: false, sqliteAtEnd: false, serverSyncFails: true});

        await expect(runSync(svc)).rejects.toThrow('failed after the move');

        expect(svc.metricsService.getAppInfo).toHaveBeenCalledTimes(1);
        expect(refreshedAction(svc)).toBeUndefined();
    });

    it('still passes the sync\'s own error on when the second read fails too', async () => {
        const svc = buildSyncService({sqliteAtStart: false, sqliteAtEnd: true, serverSyncFails: true, secondReadFails: true});

        await expect(runSync(svc)).rejects.toThrow('failed after the move');

        expect(refreshedAction(svc)).toBeUndefined();
    });

    it('fails with the sync\'s own error even when handing the app info over throws', async () => {
        const svc = buildSyncService({sqliteAtStart: false, sqliteAtEnd: true, serverSyncFails: true});
        svc.dispatchAction = jest.fn((type) => {
            if (type === SyncTelemetryActionNames.APP_INFO_REFRESHED) throw new SyntaxError('bad stored app info');
        });

        await expect(runSync(svc)).rejects.toThrow('failed after the move');
    });
});
