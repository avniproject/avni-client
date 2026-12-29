/**
 * #2261 — the SQLite observation and point count is taken after a full sync, and the sync never waits for it.
 *
 * Run: npx jest test/service/SyncServiceSqliteCountsTest.js --selectProjects unit --verbose
 */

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

const {SYNC_BUTTON, ONLY_UPLOAD_BACKGROUND_JOB} = SyncService.syncSources;
const LOCK = 'lock-2261';

// A count that never finishes: a sync that waited for it would never finish either.
const neverEnds = () => new Promise(() => {});

function buildSyncService({serverSyncFails = false, refresh = jest.fn(neverEnds)} = {}) {
    const svc = Object.create(SyncService.prototype);
    svc.syncLock = LOCK;
    svc.db = {isSqlite: true, optimize: jest.fn()};
    svc.mediaQueueService = {isMediaUploadRequired: () => false};
    svc.entityQueueService = {getPresentEntities: () => []};
    svc.metricsService = {getAppInfo: async () => ({}), refreshSqliteCounts: refresh};
    svc.dispatchAction = jest.fn();
    svc.getService = jest.fn((name) => name === 'syncTelemetryService'
        ? {getLatestCompletedFullSync: () => ({syncEndTime: moment().subtract(1, 'hours').toDate()})}
        : undefined);
    svc.dataServerSync = jest.fn(async () => {
        if (serverSyncFails) throw new Error('syncTimeoutError');
    });
    svc.telemetrySync = jest.fn(async () => {});
    svc.logSyncCompleteEvent = jest.fn();
    svc.clearDataIn = jest.fn();
    svc.downloadNewsImages = jest.fn(async () => {});
    return svc;
}

const runSync = (svc, syncSource) => svc.sync(LOCK, [], () => {}, () => {}, {}, Date.now(), syncSource, null);

describe('SyncService.sync and the SQLite observation and point count', () => {
    beforeEach(async () => await AsyncStorage.clear());

    it('starts the count after a full sync and finishes the sync without waiting for it', async () => {
        const svc = buildSyncService();

        await expect(runSync(svc, SYNC_BUTTON)).resolves.toBe(SYNC_BUTTON);

        expect(svc.metricsService.refreshSqliteCounts).toHaveBeenCalledTimes(1);
        expect(svc.telemetrySync).toHaveBeenCalled();
        expect(svc.db.optimize.mock.invocationCallOrder[0])
            .toBeLessThan(svc.metricsService.refreshSqliteCounts.mock.invocationCallOrder[0]);
    });

    it('still counts when a step after the data sync fails, such as the telemetry upload', async () => {
        const svc = buildSyncService();
        svc.telemetrySync = jest.fn(async () => { throw new Error('network down'); });

        await expect(runSync(svc, SYNC_BUTTON)).rejects.toThrow('network down');

        expect(svc.metricsService.refreshSqliteCounts).toHaveBeenCalledTimes(1);
    });

    it('reports the sync\'s own error when the count cannot even start', async () => {
        const svc = buildSyncService({refresh: jest.fn(() => { throw new Error('db closed'); })});
        svc.telemetrySync = jest.fn(async () => { throw new Error('network down'); });

        await expect(runSync(svc, SYNC_BUTTON)).rejects.toThrow('network down');
    });

    it('still succeeds when the count cannot even start', async () => {
        const svc = buildSyncService({refresh: jest.fn(() => { throw new Error('db closed'); })});

        await expect(runSync(svc, SYNC_BUTTON)).resolves.toBe(SYNC_BUTTON);
    });

    it('does not count after an upload-only background run', async () => {
        const svc = buildSyncService();

        await runSync(svc, ONLY_UPLOAD_BACKGROUND_JOB);

        expect(svc.metricsService.refreshSqliteCounts).not.toHaveBeenCalled();
    });

    it('does not count after a sync that failed', async () => {
        const svc = buildSyncService({serverSyncFails: true});

        await expect(runSync(svc, SYNC_BUTTON)).rejects.toThrow('syncTimeoutError');

        expect(svc.metricsService.refreshSqliteCounts).not.toHaveBeenCalled();
    });
});
