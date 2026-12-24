/**
 * clearData() is the only thing standing between a new user and the previous one's rows.
 * Both databases survive a plain logout, and either is one switchBackend() away from being
 * read, so a login path that skips this wipe silently reintroduces #2083.
 *
 * Run: npx jest test/service/SyncServiceClearDataTest.js --selectProjects unit --verbose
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
jest.mock('@react-native-async-storage/async-storage', () => {
    const store = new Map();
    return {
        __store: store,
        getItem: jest.fn(async (k) => (store.has(k) ? store.get(k) : null)),
        setItem: jest.fn(async (k, v) => { store.set(k, v); }),
        removeItem: jest.fn(async (k) => { store.delete(k); }),
        getAllKeys: jest.fn(async () => Array.from(store.keys())),
        multiRemove: jest.fn(async (keys) => { keys.forEach((k) => store.delete(k)); }),
    };
});

const mockGlobalContext = {
    switchBackend: jest.fn(),
    openSqliteIfMissing: jest.fn(async () => true),
    openRealmIfMissing: jest.fn(async () => true),
    getActiveBackend: jest.fn(() => 'realm'),
    beanRegistry: {register: jest.fn()},
};
jest.mock('../../src/GlobalContext', () => ({
    __esModule: true,
    default: {getInstance: () => mockGlobalContext},
}));

const AsyncStorage = require('@react-native-async-storage/async-storage');
const General = require('../../src/utility/General').default;
const SyncService = require('../../src/service/SyncService').default;
const SqliteMigrationService = require('../../src/service/SqliteMigrationService').default;
const SessionUsername = require('../../src/service/SessionUsername').default;
const LastSyncCompleted = require('../../src/service/LastSyncCompleted').default;
const AbhaService = require('../../src/service/AbhaService').default;
const Keychain = require('react-native-keychain');

const MIGRATION_KEY = 'avni.sqliteMigration.anjali@phulwari';
const SESSION_KEY = 'avni.currentUsername';
const LAST_SYNC_COMPLETED_KEY = 'avni.lastSyncCompleted';

// Records which backend was active each time a wipe ran, so a test can assert both were
// cleared rather than the same one twice.
function buildSyncService({failOn = null} = {}) {
    const svc = Object.create(SyncService.prototype);
    const wipedBackends = [];
    svc.entityService = {
        clearDataIn: jest.fn(() => {
            const backend = mockGlobalContext.getActiveBackend();
            if (backend === failOn) throw new Error(`${backend} is locked`);
            wipedBackends.push(backend);
        }),
    };
    svc.entitySyncStatusService = {setup: jest.fn()};
    svc.ruleEvaluationService = {init: jest.fn()};
    svc.messageService = {init: jest.fn()};
    svc.ruleService = {init: jest.fn()};
    svc.wipedBackends = wipedBackends;
    svc.clinicSharing = {clearState: jest.fn(async () => {}), clearLedger: jest.fn(async () => {})};
    svc.getService = jest.fn(() => svc.clinicSharing);
    return svc;
}

describe('clearData wipes both backends (#2083)', () => {
    let activeBackend;

    beforeEach(async () => {
        jest.clearAllMocks();
        AsyncStorage.__store.clear();
        activeBackend = 'realm';
        mockGlobalContext.getActiveBackend.mockImplementation(() => activeBackend);
        mockGlobalContext.switchBackend.mockImplementation((target) => { activeBackend = target; });
        await SqliteMigrationService.persistStateForUser('anjali@phulwari', {activeBackend: 'sqlite'});
        await SessionUsername.set('anjali@phulwari');
    });

    it("clears clinic sharing's own files: hub cursor, parked records and holds from the previous data", async () => {
        const svc = buildSyncService();

        await svc.clearData();

        expect([svc.clinicSharing.clearState, svc.clinicSharing.clearLedger].map((fn) => fn.mock.calls.length)).toEqual([1, 1]);
    });

    it("drops the ABHA audit records not yet sent, which the next user would send as their own, from the keychain and the old store", async () => {
        AsyncStorage.__store.set('avni.abha.unsentEvents', JSON.stringify([{uuid: 'ev-1'}]));
        const svc = buildSyncService();

        await svc.clearData();

        expect(AsyncStorage.__store.has('avni.abha.unsentEvents')).toBe(false);
        expect(Keychain.resetGenericPassword).toHaveBeenCalledWith({service: 'avni.abha.unsentEvents'});
        expect(Keychain.resetGenericPassword.mock.invocationCallOrder[0]).toBeLessThan(svc.entityService.clearDataIn.mock.invocationCallOrder[0]);
    });

    // A card screen the app was stopped on leaves the patient's ABHA card in the cache folder.
    it("deletes ABHA card files a card screen left behind, before it starts wiping", async () => {
        const deleteCards = jest.spyOn(AbhaService, 'deleteLeftoverCardFiles');
        const svc = buildSyncService();

        await svc.clearData();

        expect(deleteCards).toHaveBeenCalledTimes(1);
        expect(deleteCards.mock.invocationCallOrder[0]).toBeLessThan(svc.entityService.clearDataIn.mock.invocationCallOrder[0]);
        deleteCards.mockRestore();
    });

    it('clears both backends and lands on Realm, starting from Realm', async () => {
        const svc = buildSyncService();

        await svc.clearData();

        expect(svc.wipedBackends.sort()).toEqual(['realm', 'sqlite']);
        expect(activeBackend).toBe('realm');
    });

    it('clears both backends and lands on Realm, starting from SQLite', async () => {
        activeBackend = 'sqlite';
        const svc = buildSyncService();

        await svc.clearData();

        expect(svc.wipedBackends.sort()).toEqual(['realm', 'sqlite']);
        expect(activeBackend).toBe('realm');
    });

    it('reseeds checkpoints on each backend it clears', async () => {
        const svc = buildSyncService();

        await svc.clearData();

        expect(svc.entitySyncStatusService.setup).toHaveBeenCalledTimes(2);
    });

    // #2196: labels and shared rules are read once in init(); after the wipe they must be
    // reread from the database the phone lands on, or the previous data stays on screen.
    it('reloads labels and shared rules from Realm after landing on it', async () => {
        activeBackend = 'sqlite';
        const svc = buildSyncService();
        const reloadedOn = [];
        ['ruleEvaluationService', 'messageService', 'ruleService'].forEach(name =>
            svc[name].init.mockImplementation(() => reloadedOn.push([name, activeBackend])));

        await svc.clearData();

        expect(reloadedOn).toEqual([
            ['ruleEvaluationService', 'realm'],
            ['messageService', 'realm'],
            ['ruleService', 'realm'],
        ]);
    });

    it('reloads every service before failing on the first that could not reload', async () => {
        const svc = buildSyncService();
        svc.messageService.init.mockImplementation(() => { throw new Error('translations unreadable'); });

        await expect(svc.clearData()).rejects.toThrow('translations unreadable');

        expect(svc.ruleEvaluationService.init).toHaveBeenCalledTimes(1);
        expect(svc.ruleService.init).toHaveBeenCalledTimes(1);
    });

    it('drops every migration record and the session username', async () => {
        const svc = buildSyncService();

        await svc.clearData();

        expect(AsyncStorage.__store.has(MIGRATION_KEY)).toBe(false);
        expect(AsyncStorage.__store.has(SESSION_KEY)).toBe(false);
    });

    // Landing on Realm fails when a reopen left no handle. The wipe still has to finish.
    it('finishes even when it cannot land on Realm', async () => {
        activeBackend = 'sqlite';
        const svc = buildSyncService();
        mockGlobalContext.switchBackend.mockImplementation((target) => {
            if (target === 'realm') throw new Error('Cannot switch to Realm — the database is not open');
            activeBackend = target;
        });

        await expect(svc.clearData()).resolves.toBeUndefined();

        expect(svc.wipedBackends).toContain('sqlite');
    });

    // A record outliving a half-finished run points the next launch at a backend that may
    // still hold the previous user's rows.
    it('drops the migration record before it starts wiping', async () => {
        const svc = buildSyncService();
        let recordPresentAtFirstWipe = null;
        svc.entityService.clearDataIn.mockImplementation(() => {
            if (recordPresentAtFirstWipe === null) {
                recordPresentAtFirstWipe = AsyncStorage.__store.has(MIGRATION_KEY);
            }
        });

        await svc.clearData();

        expect(recordPresentAtFirstWipe).toBe(false);
    });

    // Kept outside both databases, so it outlives the wipe unless dropped here. Left standing,
    // the next user can publish an empty, never-synced database as the catchment dump before
    // their first sync runs — a login with no network is enough (#2141).
    it('drops the last-sync-finished marker before it starts wiping', async () => {
        await LastSyncCompleted.set();
        const svc = buildSyncService();
        let markerPresentAtFirstWipe = null;
        svc.entityService.clearDataIn.mockImplementation(() => {
            if (markerPresentAtFirstWipe === null) {
                markerPresentAtFirstWipe = AsyncStorage.__store.has(LAST_SYNC_COMPLETED_KEY);
            }
        });

        await svc.clearData();

        expect(markerPresentAtFirstWipe).toBe(false);
        expect(await LastSyncCompleted.didComplete()).toBe(false);
    });

    // The next user, or this one on an empty phone, must not be sent the old database's counts.
    it('drops the kept SQLite observation and point counts', async () => {
        const {SQLITE_COUNTS_KEY} = require('../../src/service/SqliteCounts');
        await AsyncStorage.setItem(SQLITE_COUNTS_KEY, JSON.stringify({username: 'u', observations: 9, points: 1}));
        const svc = buildSyncService();

        await svc.clearData();

        expect(AsyncStorage.__store.has(SQLITE_COUNTS_KEY)).toBe(false);
    });

    // A wipe through a handle a failed reopen left closed clears nothing, and the reopen at
    // the end would then hand the unwiped database to the next user.
    it('reopens both databases before the first wipe', async () => {
        const svc = buildSyncService();

        await svc.clearData();

        const firstWipe = svc.entityService.clearDataIn.mock.invocationCallOrder[0];
        expect(mockGlobalContext.openRealmIfMissing.mock.invocationCallOrder[0]).toBeLessThan(firstWipe);
        expect(mockGlobalContext.openSqliteIfMissing.mock.invocationCallOrder[0]).toBeLessThan(firstWipe);
    });

    describe('one backend failing does not spare the other', () => {
        it('still clears SQLite when Realm cannot be cleared', async () => {
            const svc = buildSyncService({failOn: 'realm'});

            await svc.clearData();

            expect(svc.wipedBackends).toEqual(['sqlite']);
            expect(activeBackend).toBe('realm');
        });

        it('still clears Realm when SQLite cannot be cleared', async () => {
            activeBackend = 'sqlite';
            const svc = buildSyncService({failOn: 'sqlite'});

            await svc.clearData();

            expect(svc.wipedBackends).toEqual(['realm']);
            expect(activeBackend).toBe('realm');
        });

        it('names the backend the failure came from', async () => {
            const svc = buildSyncService({failOn: 'sqlite'});

            await svc.clearData();

            const messages = General.logError.mock.calls.map(([, message]) => message);
            expect(messages.some((m) => m.includes('sqlite') && !m.includes('realm'))).toBe(true);
        });

        it('clears the backend it can reach when the other will not open', async () => {
            const svc = buildSyncService();
            mockGlobalContext.switchBackend.mockImplementation((target) => {
                if (target === 'sqlite') throw new Error('sqliteDb not initialised');
                activeBackend = target;
            });

            await svc.clearData();

            expect(svc.wipedBackends).toEqual(['realm']);
        });
    });
});
