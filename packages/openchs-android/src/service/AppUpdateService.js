import {AppState, DeviceEventEmitter, NativeModules} from 'react-native';
import _ from 'lodash';
import BaseService from './BaseService';
import Service from '../framework/bean/Service';
import General from '../utility/General';
import {firebaseEvents, logEvent} from '../utility/Analytics';
import {LandingViewActionsNames} from '../action/LandingViewActions';

// Play's in-app update, flexible flow: the strip above the dashboard's bottom bar (avni-client#2279).
// Every failure here is quiet. An app not installed from Play cannot update itself, and that is not an error.

export const AppUpdateStates = {
    none: 'none',
    available: 'available',
    downloading: 'downloading',
    downloaded: 'downloaded',
};

export const CHECK_INTERVAL_MS = 30 * 60 * 1000;
// A download that shows no progress for this long gives the Update button back.
export const STALL_TIMEOUT_MS = 10 * 60 * 1000;

// Play's constants: UpdateAvailability and InstallStatus.
const UPDATE_AVAILABLE = 2;
const INSTALL_PENDING = 1;
const INSTALL_DOWNLOADING = 2;
const INSTALL_DOWNLOADED = 11;

const progressOf = (bytesDownloaded, totalBytes) => totalBytes > 0 ? bytesDownloaded / totalBytes : null;

export const mapInfo = (info) => {
    if (_.isNil(info)) return {state: AppUpdateStates.none, progress: null};
    const {installStatus, updateAvailability, bytesDownloaded, totalBytes} = info;
    if (installStatus === INSTALL_DOWNLOADED) return {state: AppUpdateStates.downloaded, progress: null};
    if (installStatus === INSTALL_PENDING || installStatus === INSTALL_DOWNLOADING)
        return {state: AppUpdateStates.downloading, progress: progressOf(bytesDownloaded, totalBytes)};
    if (updateAvailability === UPDATE_AVAILABLE) return {state: AppUpdateStates.available, progress: null};
    return {state: AppUpdateStates.none, progress: null};
};

const STATUS_EVENT = 'AppUpdateStatus';

@Service("appUpdateService")
class AppUpdateService extends BaseService {
    constructor(db, context) {
        super(db, context);
        this.state = AppUpdateStates.none;
        this.progress = null;
        this.flexibleAllowed = false;
        this.lastCheckedAt = null;
        this.shownLogged = false;
        this.downloadedLogged = false;
        this.stallTimer = null;
        this.published = false;
    }

    init() {
        if (!this._native()) return;
        this.statusSubscription = DeviceEventEmitter.addListener(STATUS_EVENT, (event) => this._onStatus(event));
        this.appStateSubscription = AppState.addEventListener('change', (appState) => {
            if (appState === 'active') this.check();
        });
    }

    _native() {
        return NativeModules.AppUpdateModule;
    }

    // Spaced 30 minutes apart, so coming back to the app does not ask Play every time; force skips the spacing.
    async check({force = false} = {}) {
        const native = this._native();
        if (!native) return;
        const now = Date.now();
        if (!force && !_.isNil(this.lastCheckedAt) && now - this.lastCheckedAt < CHECK_INTERVAL_MS) {
            this._publish();
            return;
        }
        this.lastCheckedAt = now;
        try {
            const info = await native.checkForUpdate();
            this.flexibleAllowed = !!(info && info.flexibleAllowed);
            const {state, progress} = mapInfo(info);
            // The same download, no further on than at the last check, has stalled: offer Update again.
            const stalled = state === AppUpdateStates.downloading && this.state === AppUpdateStates.downloading
                && this._percent(progress) === this._percent(this.progress);
            if (stalled) this._setState(AppUpdateStates.available, null);
            else this._setState(state, progress);
        } catch (e) {
            General.logDebug('AppUpdateService', `Update check failed: ${e && e.message}`);
            this._setState(AppUpdateStates.none, null);
        }
    }

    async update() {
        const native = this._native();
        if (!native) return;
        // Only an offered update can be started; anything else (not from Play, nothing newer) shows no button.
        if (this.state !== AppUpdateStates.available) return;
        this._log(firebaseEvents.APP_UPDATE_TAPPED);
        try {
            if (!this.flexibleAllowed) {
                await native.openStoreListing();
                return;
            }
            const result = await native.startFlexibleUpdate();
            if (result === 'OK') {
                // Play's own events then report progress; this only keeps the strip off Update meanwhile.
                if (this.state !== AppUpdateStates.downloaded) this._setState(AppUpdateStates.downloading, this.progress);
            } else if (result === 'FAILED') {
                this._log(firebaseEvents.APP_UPDATE_FAILED);
                this._setState(AppUpdateStates.available, null);
            } else {
                this._setState(AppUpdateStates.available, null);
            }
        } catch (e) {
            General.logDebug('AppUpdateService', `Update could not start: ${e && e.message}`);
            this._setState(AppUpdateStates.available, null);
        }
    }

    // Returns false without doing anything while a sync runs: the restart would cut it off.
    async restart() {
        const native = this._native();
        if (!native) return false;
        // Held through completeUpdate, so a background sync cannot start between the check and the restart.
        const syncService = this.getService('syncService');
        const lockId = syncService.acquireLock();
        if (!lockId) return false;
        this._log(firebaseEvents.APP_UPDATE_RESTART);
        try {
            const completed = await native.completeUpdate();
            if (!completed) {
                syncService.releaseLock(lockId);
                await this.check({force: true});
            }
            return true;
        } catch (e) {
            General.logDebug('AppUpdateService', `Restart failed: ${e && e.message}`);
            syncService.releaseLock(lockId);
            return true;
        }
    }

    _onStatus(event) {
        const status = event && event.status;
        switch (status) {
            case 'PENDING':
            case 'DOWNLOADING':
                this._setState(AppUpdateStates.downloading, progressOf(event.bytesDownloaded, event.totalBytes));
                break;
            case 'DOWNLOADED':
                this._setState(AppUpdateStates.downloaded, null);
                break;
            case 'FAILED':
                this._log(firebaseEvents.APP_UPDATE_FAILED);
                this._setState(AppUpdateStates.available, null);
                break;
            case 'CANCELED':
                this._setState(AppUpdateStates.available, null);
                break;
            default:
                break;
        }
    }

    _percent(progress) {
        return _.isNil(progress) ? null : Math.floor(progress * 100);
    }

    // Publishes only when the state or the whole percent changes: a download event arrives many times a second,
    // and each publish re-renders the landing view, which may sit under an open form.
    _setState(state, progress) {
        const changed = !this.published || state !== this.state || this._percent(progress) !== this._percent(this.progress);
        this.state = state;
        this.progress = progress;
        if (state === AppUpdateStates.downloaded && !this.downloadedLogged) {
            this.downloadedLogged = true;
            this._log(firebaseEvents.APP_UPDATE_DOWNLOADED);
        }
        if (changed) this._watchForStall();
        if (changed) this._publish();
    }

    _watchForStall() {
        if (this.stallTimer) clearTimeout(this.stallTimer);
        this.stallTimer = null;
        if (this.state !== AppUpdateStates.downloading) return;
        this.stallTimer = setTimeout(() => {
            this.stallTimer = null;
            if (this.state === AppUpdateStates.downloading) this._setState(AppUpdateStates.available, null);
        }, STALL_TIMEOUT_MS);
    }

    // Called by the strip when it is on screen; once per session, and only while there is something to show.
    logShown() {
        if (this.shownLogged || this.state === AppUpdateStates.none) return;
        this.shownLogged = true;
        this._log(firebaseEvents.APP_UPDATE_SHOWN);
    }

    _publish() {
        if (!this.reduxStore) return;
        this.published = true;
        try {
            this.dispatchAction(LandingViewActionsNames.ON_APP_UPDATE_STATE_CHANGE, {
                appUpdateState: this.state,
                appUpdateProgress: this.progress
            });
        } catch (e) {
            General.logDebug('AppUpdateService', `Could not publish update state: ${e && e.message}`);
        }
    }

    _log(eventName) {
        try {
            logEvent(eventName, {});
        } catch (e) {
            General.logDebug('AppUpdateService', `Could not log ${eventName}: ${e && e.message}`);
        }
    }
}

export default AppUpdateService;
