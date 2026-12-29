import moment from "moment";
import _ from "lodash";
import {firebaseEvents, formatLocalTimestamp, logEvent} from "../utility/Analytics";
import AppFlavour from "../utility/AppFlavour";

class SyncActions {

    static getInitialState() {
        return {
            syncing: false,
            isConnected: true,
            progress: 0,
            message: '',
            syncMessage: '',
            startSync: false,
            backgroundSyncInProgress: false,
            showOkButton: false,
            contentDownloadWarning: false,
            resetWaitingWarning: false
        };
    }

    static preSync(state) {
        const startTime = Date.now();
        return {...state, syncing: true, syncMessage: "syncingData", startTime, showOkButton: false, contentDownloadWarning: false, resetWaitingWarning: false};
    }

    static postSync(state) {
        return {...state, syncing: false, startSync: false, showOkButton: false};
    }

    // NOTE: setShowOkButton and POST_SYNC must stay paired.
    // The OK button is decoupled from progress=100%: SyncComponent.startSync dispatches
    // SET_SHOW_OK_BUTTON only after syncService.sync resolves, including any backend switch
    // inside it; the user then taps OK, which dispatches POST_SYNC and clears the flag here.
    // If either side is refactored in isolation, the OK button can reappear mid-flight or
    // never appear at all.
    static setShowOkButton(state, action) {
        return {...state, showOkButton: !!action.show};
    }

    static onError(state, action) {
        const errorTime = Date.now();
        const syncTime = errorTime - state.startTime;
        const dateTimeFormat = "DD MMM YYYY hh:mm:ss a";
        const params = AppFlavour.isTanuh() ? {
            // Only the manual sync button dispatches ON_ERROR; background sync does not.
            trigger: 'manual',
            duration_ms: syncTime,
            sync_start_time: formatLocalTimestamp(state.startTime),
            error_time: formatLocalTimestamp(errorTime),
            ..._.get(action, 'phaseParams')
        } : {
            time_taken: syncTime,
            sync_start_time: moment(state.startTime).format(dateTimeFormat),
            error_time: moment(errorTime).format(dateTimeFormat)
        };
        const errorCode = _.get(action, 'errorCode');
        if (!_.isNil(errorCode) && errorCode !== '') params.error_code = String(errorCode);
        logEvent(firebaseEvents.SYNC_FAILED, params);
        return {...state, syncing: false};
    }

    static onConnectionChange(state, action) {
        return {...state, isConnected: action.isConnected}
    }

    static onUpdate(state, action, context) {
        return {
            ...state,
            progress: action.progress,
            numberOfPagesProcessedForCurrentEntity: action.numberOfPagesProcessedForCurrentEntity,
            totalNumberOfPagesForCurrentEntity: action.totalNumberOfPagesForCurrentEntity,
        }
    }

    static onBackgroundSyncStatusChange(state, action, context) {
        return {
            ...state,
            backgroundSyncInProgress: action.backgroundSyncInProgress
        }
    }

    static onMessageCallback(state, action, context) {
        return {
            ...state,
            message: action.message,
            // A content-download failure is signalled by this transient status message, which the completion
            // state then overwrites. Latch a flag (reset at preSync) so the "sync complete" modal can surface it.
            contentDownloadWarning: state.contentDownloadWarning || action.message === "contentNotDownloaded",
            resetWaitingWarning: state.resetWaitingWarning || action.message === "resetWaitingOnUploads"
        }
    }
}

const ActionPrefix = "SYNC";

const SyncActionNames = {
    PRE_SYNC: `${ActionPrefix}.PRE_SYNC`,
    POST_SYNC: `${ActionPrefix}.POST_SYNC`,
    ON_ERROR: `${ActionPrefix}.ON_ERROR`,
    ON_CONNECTION_CHANGE: `${ActionPrefix}.ON_CONNECTION_CHANGE`,
    ON_UPDATE: `${ActionPrefix}.ON_UPDATE`,
    ON_MESSAGE_CALLBACK: `${ActionPrefix}.ON_MESSAGE_CALLBACK`,
    ON_BACKGROUND_SYNC_STATUS_CHANGE: `${ActionPrefix}.ON_BACKGROUND_SYNC_STATUS_CHANGE`,
    SET_SHOW_OK_BUTTON: `${ActionPrefix}.SET_SHOW_OK_BUTTON`,
};

const SyncActionMap = new Map([
    [SyncActionNames.PRE_SYNC, SyncActions.preSync],
    [SyncActionNames.POST_SYNC, SyncActions.postSync],
    [SyncActionNames.ON_ERROR, SyncActions.onError],
    [SyncActionNames.ON_CONNECTION_CHANGE, SyncActions.onConnectionChange],
    [SyncActionNames.ON_UPDATE, SyncActions.onUpdate],
    [SyncActionNames.ON_MESSAGE_CALLBACK, SyncActions.onMessageCallback],
    [SyncActionNames.ON_BACKGROUND_SYNC_STATUS_CHANGE, SyncActions.onBackgroundSyncStatusChange],
    [SyncActionNames.SET_SHOW_OK_BUTTON, SyncActions.setShowOkButton],
]);

export {
    SyncActions,
    SyncActionMap,
    SyncActionNames
}
