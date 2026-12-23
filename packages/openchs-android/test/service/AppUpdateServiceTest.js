/**
 * AppUpdateService unit tests (avniproject/avni-client#2279).
 *
 * The native Play in-app update module is mocked; these tests cover the state each Play answer leads to,
 * the hold on restart while a sync runs, the 30-minute spacing of checks, and that a failed or empty check
 * stays quiet.
 */

const mockAppStateListeners = [];
const mockDeviceListeners = {};
jest.mock('react-native', () => ({
    NativeModules: {
        AppUpdateModule: {
            checkForUpdate: jest.fn(),
            startFlexibleUpdate: jest.fn(),
            completeUpdate: jest.fn(),
            openStoreListing: jest.fn(() => Promise.resolve(true)),
        },
    },
    AppState: {
        addEventListener: jest.fn((event, listener) => {
            mockAppStateListeners.push(listener);
            return {remove: jest.fn()};
        }),
    },
    DeviceEventEmitter: {
        addListener: jest.fn((event, listener) => {
            mockDeviceListeners[event] = listener;
            return {remove: jest.fn()};
        }),
    },
}));

jest.mock('../../src/utility/Analytics', () => ({
    logEvent: jest.fn(),
    firebaseEvents: {
        APP_UPDATE_SHOWN: 'app_update_shown',
        APP_UPDATE_TAPPED: 'app_update_tapped',
        APP_UPDATE_DOWNLOADED: 'app_update_downloaded',
        APP_UPDATE_RESTART: 'app_update_restart',
        APP_UPDATE_FAILED: 'app_update_failed',
    },
}));

// The @Service decorator needs a no-op so the module loads outside the app container.
jest.mock('../../src/framework/bean/Service', () => () => (target) => target);

import {NativeModules} from 'react-native';
import {logEvent} from '../../src/utility/Analytics';
import AppUpdateService, {mapInfo, AppUpdateStates, CHECK_INTERVAL_MS} from '../../src/service/AppUpdateService';
import {LandingViewActionsNames} from '../../src/action/LandingViewActions';
import General from '../../src/utility/General';

const native = NativeModules.AppUpdateModule;
const AVAILABLE = {updateAvailability: 2, installStatus: 0, flexibleAllowed: true, bytesDownloaded: 0, totalBytes: 0};
const NOT_AVAILABLE = {updateAvailability: 1, installStatus: 0, flexibleAllowed: false, bytesDownloaded: 0, totalBytes: 0};

const makeService = (syncLock) => {
    const syncService = {
        syncLock,
        acquireLock: jest.fn(() => {
            if (syncService.syncLock) return undefined;
            syncService.syncLock = 'update-lock';
            return syncService.syncLock;
        }),
        releaseLock: jest.fn((id) => {
            if (syncService.syncLock === id) syncService.syncLock = undefined;
        }),
    };
    const service = new AppUpdateService(null, {getService: () => syncService});
    const dispatched = [];
    service.setReduxStore({dispatch: (action) => dispatched.push(action)});
    return {service, dispatched, syncService};
};

const lastState = (dispatched) => {
    const updates = dispatched.filter((a) => a.type === LandingViewActionsNames.ON_APP_UPDATE_STATE_CHANGE);
    return updates.length ? updates[updates.length - 1].appUpdateState : undefined;
};

// The stall timer must never run for real: it would keep the test process open for ten minutes.
beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockAppStateListeners.length = 0;
    native.checkForUpdate.mockResolvedValue(NOT_AVAILABLE);
});

describe('mapInfo', () => {
    it('maps a finished download to downloaded, even when an update is also offered', () => {
        expect(mapInfo({installStatus: 11, updateAvailability: 2}).state).toBe(AppUpdateStates.downloaded);
    });

    it('maps a download with no known size to downloading with no progress', () => {
        expect(mapInfo({installStatus: 2, updateAvailability: 3, bytesDownloaded: 10, totalBytes: 0}))
            .toEqual({state: AppUpdateStates.downloading, progress: null});
    });

    it('maps a download with a known size to downloading with its progress', () => {
        expect(mapInfo({installStatus: 2, bytesDownloaded: 25, totalBytes: 100}))
            .toEqual({state: AppUpdateStates.downloading, progress: 0.25});
    });

    it('maps a pending download to downloading', () => {
        expect(mapInfo({installStatus: 1}).state).toBe(AppUpdateStates.downloading);
    });

    it('maps an offered update with nothing installing to available', () => {
        expect(mapInfo({installStatus: 0, updateAvailability: 2}).state).toBe(AppUpdateStates.available);
    });

    it('maps no update to none', () => {
        expect(mapInfo({updateAvailability: 1}).state).toBe(AppUpdateStates.none);
        expect(mapInfo(null).state).toBe(AppUpdateStates.none);
    });
});

describe('check', () => {
    it('leaves the state none when no update is offered, and reports nothing', async () => {
        const errorSpy = jest.spyOn(General, 'logError');
        const {service, dispatched} = makeService();
        await service.check();
        expect(lastState(dispatched)).toBe(AppUpdateStates.none);
        expect(logEvent).not.toHaveBeenCalled();
        expect(errorSpy).not.toHaveBeenCalled();
        errorSpy.mockRestore();
    });

    it('stays quiet when the native check throws', async () => {
        const errorSpy = jest.spyOn(General, 'logError');
        native.checkForUpdate.mockRejectedValue(new Error('no Play'));
        const {service, dispatched} = makeService();
        await service.check();
        expect(lastState(dispatched)).not.toBe(AppUpdateStates.available);
        expect(errorSpy).not.toHaveBeenCalled();
        errorSpy.mockRestore();
    });

    it('moves to available when an update is offered', async () => {
        native.checkForUpdate.mockResolvedValue(AVAILABLE);
        const {service, dispatched} = makeService();
        await service.check({force: true});
        expect(lastState(dispatched)).toBe(AppUpdateStates.available);
    });

    it('makes one native call for two checks from the app coming back within 30 minutes', async () => {
        const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
        const {service} = makeService();
        service.init();
        mockAppStateListeners.forEach((l) => l('active'));
        await Promise.resolve();
        nowSpy.mockReturnValue(1_000_000 + CHECK_INTERVAL_MS - 1);
        mockAppStateListeners.forEach((l) => l('active'));
        await Promise.resolve();
        expect(native.checkForUpdate).toHaveBeenCalledTimes(1);

        nowSpy.mockReturnValue(1_000_000 + CHECK_INTERVAL_MS + 1);
        mockAppStateListeners.forEach((l) => l('active'));
        await Promise.resolve();
        expect(native.checkForUpdate).toHaveBeenCalledTimes(2);
        nowSpy.mockRestore();
    });
});

describe('update', () => {
    it('stays on available when the person declines Play\'s prompt', async () => {
        native.checkForUpdate.mockResolvedValue(AVAILABLE);
        native.startFlexibleUpdate.mockResolvedValue('CANCELED');
        const {service, dispatched} = makeService();
        await service.check();
        await service.update();
        expect(lastState(dispatched)).toBe(AppUpdateStates.available);
    });

    it('moves to downloading when the person accepts Play\'s prompt', async () => {
        native.checkForUpdate.mockResolvedValue(AVAILABLE);
        native.startFlexibleUpdate.mockResolvedValue('OK');
        const {service, dispatched} = makeService();
        await service.check();
        await service.update();
        expect(lastState(dispatched)).toBe(AppUpdateStates.downloading);
        expect(logEvent).toHaveBeenCalledWith('app_update_tapped', expect.anything());
    });

    it('logs failed and stays on available when Play cannot start the update', async () => {
        native.checkForUpdate.mockResolvedValue(AVAILABLE);
        native.startFlexibleUpdate.mockResolvedValue('FAILED');
        const {service, dispatched} = makeService();
        await service.check();
        await service.update();
        expect(lastState(dispatched)).toBe(AppUpdateStates.available);
        expect(logEvent).toHaveBeenCalledWith('app_update_failed', expect.anything());
    });

    it('opens the store page instead when the app cannot update from inside itself', async () => {
        native.checkForUpdate.mockResolvedValue({...AVAILABLE, flexibleAllowed: false});
        const {service} = makeService();
        await service.check();
        await service.update();
        expect(native.openStoreListing).toHaveBeenCalledTimes(1);
        expect(native.startFlexibleUpdate).not.toHaveBeenCalled();
    });
});

describe('download progress events', () => {
    it('moves to downloaded and logs it once when Play finishes the download', async () => {
        const {service, dispatched} = makeService();
        service.init();
        mockDeviceListeners.AppUpdateStatus({status: 'DOWNLOADING', bytesDownloaded: 5, totalBytes: 10});
        expect(dispatched[dispatched.length - 1]).toMatchObject({appUpdateState: AppUpdateStates.downloading, appUpdateProgress: 0.5});
        mockDeviceListeners.AppUpdateStatus({status: 'DOWNLOADED', bytesDownloaded: 10, totalBytes: 10});
        mockDeviceListeners.AppUpdateStatus({status: 'DOWNLOADED', bytesDownloaded: 10, totalBytes: 10});
        expect(lastState(dispatched)).toBe(AppUpdateStates.downloaded);
        expect(logEvent.mock.calls.filter(([name]) => name === 'app_update_downloaded')).toHaveLength(1);
    });

    it('goes back to available and logs failed when the download fails', async () => {
        const {service, dispatched} = makeService();
        service.init();
        mockDeviceListeners.AppUpdateStatus({status: 'DOWNLOADING', bytesDownloaded: 5, totalBytes: 10});
        mockDeviceListeners.AppUpdateStatus({status: 'FAILED', bytesDownloaded: 5, totalBytes: 10});
        expect(lastState(dispatched)).toBe(AppUpdateStates.available);
        expect(logEvent).toHaveBeenCalledWith('app_update_failed', expect.anything());
    });
});

describe('restart', () => {
    it('does nothing while a sync holds the lock', async () => {
        const {service} = makeService('lock-id');
        expect(await service.restart()).toBe(false);
        expect(native.completeUpdate).not.toHaveBeenCalled();
        expect(logEvent).not.toHaveBeenCalled();
    });

    it('asks Play to install once when no sync is running', async () => {
        native.completeUpdate.mockResolvedValue(true);
        const {service} = makeService(undefined);
        expect(await service.restart()).toBe(true);
        expect(native.completeUpdate).toHaveBeenCalledTimes(1);
        expect(logEvent).toHaveBeenCalledWith('app_update_restart', expect.anything());
    });

    it('checks again when Play refuses to install', async () => {
        native.completeUpdate.mockResolvedValue(false);
        const {service} = makeService(undefined);
        await service.restart();
        expect(native.checkForUpdate).toHaveBeenCalledTimes(1);
    });
});

const updates = (dispatched) => dispatched.filter((a) => a.type === LandingViewActionsNames.ON_APP_UPDATE_STATE_CHANGE);

describe('a phone that is not on Play', () => {
    it('shows nothing and never opens the Play page when the native side says no update', async () => {
        native.checkForUpdate.mockResolvedValue({...NOT_AVAILABLE, flexibleAllowed: false});
        const {service, dispatched} = makeService();
        await service.check();
        await service.update();
        expect(lastState(dispatched)).toBe(AppUpdateStates.none);
        expect(native.openStoreListing).not.toHaveBeenCalled();
        expect(native.startFlexibleUpdate).not.toHaveBeenCalled();
    });
});

describe('progress publishing', () => {
    it('publishes once for three downloading events inside the same whole percent', () => {
        const {service, dispatched} = makeService();
        service.init();
        mockDeviceListeners.AppUpdateStatus({status: 'DOWNLOADING', bytesDownloaded: 1000, totalBytes: 100000});
        mockDeviceListeners.AppUpdateStatus({status: 'DOWNLOADING', bytesDownloaded: 1100, totalBytes: 100000});
        mockDeviceListeners.AppUpdateStatus({status: 'DOWNLOADING', bytesDownloaded: 1200, totalBytes: 100000});
        expect(updates(dispatched)).toHaveLength(1);
        mockDeviceListeners.AppUpdateStatus({status: 'DOWNLOADING', bytesDownloaded: 2100, totalBytes: 100000});
        expect(updates(dispatched)).toHaveLength(2);
        mockDeviceListeners.AppUpdateStatus({status: 'DOWNLOADED', bytesDownloaded: 100000, totalBytes: 100000});
        expect(updates(dispatched)).toHaveLength(3);
    });
});

describe('restart and the sync lock', () => {
    it('holds the lock while the update completes, so a background sync cannot start', async () => {
        let resolveComplete;
        native.completeUpdate.mockReturnValue(new Promise((r) => { resolveComplete = r; }));
        const {service, syncService} = makeService(undefined);
        const pending = service.restart();
        expect(syncService.acquireLock).toHaveBeenCalledTimes(1);
        expect(syncService.acquireLock()).toBeUndefined();
        resolveComplete(true);
        expect(await pending).toBe(true);
    });

    it('releases the lock when completing the update fails', async () => {
        native.completeUpdate.mockRejectedValue(new Error('no'));
        const {service, syncService} = makeService(undefined);
        await service.restart();
        expect(syncService.syncLock).toBeUndefined();
    });

    it('releases the lock when Play refuses to install', async () => {
        native.completeUpdate.mockResolvedValue(false);
        const {service, syncService} = makeService(undefined);
        await service.restart();
        expect(syncService.syncLock).toBeUndefined();
    });
});

describe('a download that never moves', () => {
    it('puts the Update button back when no progress arrives within 10 minutes', () => {
        const {service, dispatched} = makeService();
        service.init();
        service.flexibleAllowed = true;
        mockDeviceListeners.AppUpdateStatus({status: 'PENDING', bytesDownloaded: 0, totalBytes: 0});
        expect(lastState(dispatched)).toBe(AppUpdateStates.downloading);
        jest.advanceTimersByTime(10 * 60 * 1000 + 1);
        expect(lastState(dispatched)).toBe(AppUpdateStates.available);
    });

    it('does not put it back while progress keeps arriving', () => {
        const {service, dispatched} = makeService();
        service.init();
        mockDeviceListeners.AppUpdateStatus({status: 'DOWNLOADING', bytesDownloaded: 1, totalBytes: 100});
        jest.advanceTimersByTime(9 * 60 * 1000);
        mockDeviceListeners.AppUpdateStatus({status: 'DOWNLOADING', bytesDownloaded: 2, totalBytes: 100});
        jest.advanceTimersByTime(9 * 60 * 1000);
        expect(lastState(dispatched)).toBe(AppUpdateStates.downloading);
    });

    it('puts the Update button back when a re-check shows the same stalled progress', async () => {
        native.checkForUpdate.mockResolvedValue({updateAvailability: 3, installStatus: 1, flexibleAllowed: true, bytesDownloaded: 0, totalBytes: 0});
        const {service, dispatched} = makeService();
        await service.check({force: true});
        expect(lastState(dispatched)).toBe(AppUpdateStates.downloading);
        await service.check({force: true});
        expect(lastState(dispatched)).toBe(AppUpdateStates.available);
    });
});

describe('analytics', () => {
    it('does not log shown just because an update is offered', async () => {
        native.checkForUpdate.mockResolvedValue(AVAILABLE);
        const {service} = makeService();
        await service.check({force: true});
        expect(logEvent.mock.calls.filter(([name]) => name === 'app_update_shown')).toHaveLength(0);
    });

    it('logs shown once per session when the strip reports it is visible', async () => {
        native.checkForUpdate.mockResolvedValue(AVAILABLE);
        const {service} = makeService();
        await service.check({force: true});
        service.logShown();
        service.logShown();
        expect(logEvent.mock.calls.filter(([name]) => name === 'app_update_shown')).toHaveLength(1);
    });

    it('does not log shown when there is no update', () => {
        const {service} = makeService();
        service.logShown();
        expect(logEvent).not.toHaveBeenCalled();
    });

    it('logs download finished once when a check maps straight to downloaded', async () => {
        native.checkForUpdate.mockResolvedValue({updateAvailability: 3, installStatus: 11, flexibleAllowed: true, bytesDownloaded: 10, totalBytes: 10});
        const {service} = makeService();
        await service.check({force: true});
        await service.check({force: true});
        expect(logEvent.mock.calls.filter(([name]) => name === 'app_update_downloaded')).toHaveLength(1);
    });
});
