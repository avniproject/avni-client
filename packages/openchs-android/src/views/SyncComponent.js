import AbstractComponent from "../framework/view/AbstractComponent";
import Colors from "./primitives/Colors";
import {SyncActionNames as SyncActions} from "../action/SyncActions";
import General from "../utility/General";
import {SyncTelemetryActionNames as SyncTelemetryActions} from "../action/SyncTelemetryActions";
import AuthenticationError, {HTTP_403, NETWORK_ERROR, requiresReLogin, UNREADABLE_AUTH_RESPONSE} from "../service/AuthenticationError";
import CHSNavigator from "../utility/CHSNavigator";
import ServerError, {getAvniError} from "../service/ServerError";
import {Text, ToastAndroid, TouchableNativeFeedback, View} from "react-native";
import Clipboard from "@react-native-clipboard/clipboard";
import NetInfo from "@react-native-community/netinfo";
import _ from "lodash";
import SyncService from "../service/SyncService";
import {EntityMetaData, SyncError} from "avni-models";
import EntitySyncStatusService from "../service/EntitySyncStatusService";
import React from "react";
import ProgressBarView from "./ProgressBarView";
import Reducers from "../reducer";
import AsyncAlert from "./common/AsyncAlert";
import AvniError from "../framework/errorHandling/AvniError";
import MediaUploadError from "../framework/errorHandling/MediaUploadError";
import ErrorUtil from "../framework/errorHandling/ErrorUtil";
import {IgnorableSyncError} from "openchs-models";
import IssueUploadUtil from "../utility/IssueUploadUtil";
import {getConnectionInfo} from "../utility/ConnectionInfo";
import CustomConfirmDialog from "./common/CustomConfirmDialog";
import {logForcedLoginPrompt} from "../utility/ForcedLoginPrompt";
import {syncFailureReason} from "../framework/errorHandling/SyncFailureReason";

class SyncComponent extends AbstractComponent {
    unsubscribe;

    constructor(props, context) {
        super(props, context, Reducers.reducerKeys.syncComponentAction);
        this.state = {
            ...this.state,
            uploadProgress: 0,
            uploadMessage: ""
        };
    }

    viewName() {
        return "SyncComponent";
    }

    _preSync() {
        this.dispatchAction(SyncActions.PRE_SYNC);
    }

    progressBarUpdate(progress, totalNumberOfPagesForCurrentEntity, numberOfPagesProcessedForCurrentEntity) {
        this.dispatchAction(SyncActions.ON_UPDATE, {progress, numberOfPagesProcessedForCurrentEntity, totalNumberOfPagesForCurrentEntity})
    }

    messageCallBack(message) {
        this.dispatchAction(SyncActions.ON_MESSAGE_CALLBACK, {message})
    }

    _postSync() {
        this.context.getService(SyncService).resetServicesAfterFullSyncCompletion(SyncService.syncSources.SYNC_BUTTON);
        this.dispatchAction(SyncActions.POST_SYNC);
        General.logInfo(this.viewName(), 'Sync completed dispatching reset');
    }

    _onError(error, ignoreBugsnag, syncStarted = true) {
        General.logError(`${this.viewName()}-Sync`, error);
        const isIgnorableSyncError = error instanceof IgnorableSyncError;
        const syncService = this.context.getService(SyncService);
        syncStarted && !isIgnorableSyncError &&
            this.dispatchAction(SyncTelemetryActions.SYNC_FAILED, syncService.syncFailedTelemetry());
        const isServerError = error instanceof ServerError;
        const isAvniError = error instanceof AvniError;
        const isMediaUploadError = error instanceof MediaUploadError;

        //Do not notify bugsnag if it's a server error since it would have been notified on server bugsnag already.
        //MediaQueueService already notified with the original underlying error.
        if (!ignoreBugsnag && !isServerError && !isIgnorableSyncError && !isAvniError && !isMediaUploadError) {
            ErrorUtil.notifyBugsnag(error, "SyncComponent");
        }

        // Offline, no sync ran, so the timer still holds the previous sync's phases - send none.
        this.dispatchAction(SyncActions.ON_ERROR, {
            errorCode: syncFailureReason(error),
            phaseParams: syncStarted ? syncService.syncFailureParams() : {}
        });
        if (isIgnorableSyncError) return;

        // First check if it's an AvniError - this should be handled first to ensure user-friendly messages
        if (isAvniError) {
            General.logDebug(this.viewName(), "Handling AvniError with user message: " + error.userMessage);
            this.ErrorAlert(error);
        } else if (error instanceof AuthenticationError && requiresReLogin(error)) {
            General.logError(this.viewName(), "Could not authenticate");
            General.logError(this.viewName(), error);
            General.logError(this.viewName(), "Redirecting to login view");
            logForcedLoginPrompt(this.context, {errorCode: error.authErrCode});
            CHSNavigator.navigateToLoginView(this, true, (source) => CHSNavigator.navigateToLandingView(source, true, {
                tabIndex: 1,
                menuProps: {startSync: true}
            }));
        } else if (error instanceof AuthenticationError && _.includes([NETWORK_ERROR, UNREADABLE_AUTH_RESPONSE], error.authErrCode)) {
            // Above the isConnected branch: NetInfo still reports connected when the refresh cannot reach Cognito.
            this.ErrorAlert(AvniError.create(this.I18n.t('internetConnectionError')));
        } else if (error instanceof AuthenticationError && error.authErrCode === HTTP_403) {
            this.ErrorAlert(AvniError.create(this.I18n.t('serverRefusedRequest')));
        } else if (!this.state.isConnected) {
            this.ErrorAlert(AvniError.create(this.I18n.t('internetConnectionError')));
        } else if (isMediaUploadError) {
            // Below the isConnected branch on purpose: a genuinely offline device keeps the
            // more accurate "No internet connection". Above the generic fallback, which is
            // what used to print the raw "syncTimeoutError" key. #2097
            this.ErrorAlert(AvniError.create(this.I18n.t('mediaUploadBlockedSync')));
        } else if (isServerError) {
            getAvniError(error, this.I18n).then((avniError) => this.ErrorAlert(avniError));
        } else if (error instanceof SyncError) {
            const userMessage = `Error Code : ${error.errorCode}\nMessage : ${error.errorText}`;
            this.ErrorAlert(AvniError.createFromUserMessageAndStackTrace(userMessage, ErrorUtil.getNavigableStackTraceSync(error)));
        } else if (!_.isNil(error)) {
            this.ErrorAlert(ErrorUtil.getAvniErrorSync(error));
        } else {
            const errorMessage = error.message || this.I18n.t("unknownError");
            this.ErrorAlert(AvniError.create(errorMessage));
        }
    }

    ErrorAlert(avniError) {
        const userMessage = avniError.userMessage || this.I18n.t("unknownError");
        const uploadIssueInfoButton = IssueUploadUtil.createUploadIssueInfoButton(
            this.context,
            this.I18n,
            avniError,
            "SyncComponent",
            () => this.setState({uploading: true}),
            () => this.setState({uploading: false}),
            (percentDone, message) => this.setState({uploadProgress: percentDone, uploadMessage: message})
        );
        CustomConfirmDialog.showActions({
            title: this.I18n.t("syncError"),
            message: userMessage,
            actions: [
                {label: this.I18n.t('tryAgain'), primary: true, onPress: () => this.sync()},
                {label: this.I18n.t('cancel'), onPress: _.noop},
                {label: uploadIssueInfoButton.text, onPress: uploadIssueInfoButton.onPress}
            ]
        });
    }

    UNSAFE_componentWillMount() {
        super.UNSAFE_componentWillMount();
    }

    onConnectionChange(isConnected) {
        if (!this.state.syncing) {
            this.dispatchAction(SyncActions.ON_CONNECTION_CHANGE, {isConnected})
        }
    }

    onViewDidMount() {
        if (this.props.startSync) {
            this.sync();
        }
        this.unsubscribe = NetInfo.addEventListener(this._handleConnectivityChange);
        getConnectionInfo().then((connection) => {
            this.onConnectionChange(connection.isConnected)
        });
    }

    _handleConnectivityChange = (state) => {
        this.onConnectionChange(state.isConnected);
    };

    componentWillUnmount() {
        this.unsubscribe && this.unsubscribe();
        super.componentWillUnmount();
    }

    sync() {
        if (this.state.backgroundSyncInProgress) {
            ToastAndroid.show(this.I18n.t('backgroundSyncInProgress'), ToastAndroid.SHORT);
            return;
        }
        this.startSync();
    }

    /**
     * As part of manual sync,
     * we'll first replace the "background-sync" job with a "dummy sync" job,
     * perform manual-sync and then,
     * replace the "dummy sync" job again with "background-sync" job.
     *
     * In react-native-background-worker, when we schedule a job with same jobKey(Name) as an existing job,
     * it replaces the old one with new one. Therefore, above specified steps are supposed to fulfill our need to NOT run
     * background-sync in parallel with manual-sync.
     *
     * This is done, as we do not have a way to cancel jobs by name directly in react-native-background-worker.
     * We could only cancel by id, but we do not want to store job id in db.
     * @returns {Promise<void>}
     */
    // In a camp the phone shares only through its hub, so the button syncs with the hub instead of the server.
    async syncInCamp(spoke) {
        if (spoke.joined) {
            ToastAndroid.show(this.I18n.t('clinicCampSyncingWithHub'), ToastAndroid.SHORT);
            const result = await spoke.syncNow();
            ToastAndroid.show(this.I18n.t(result && !result.error ? 'clinicCampSyncedWithHub' : 'clinicCampHubSyncFailed'), ToastAndroid.SHORT);
            return;
        }
        const isHub = await this.context.getService('clinicHubService').campActive();
        CustomConfirmDialog.showAlert({
            title: this.I18n.t('clinicSharing'),
            message: this.I18n.t(isHub ? 'clinicCampHubSyncInfo' : 'clinicCampNotJoined'),
            okLabel: this.I18n.t('ok')
        });
    }

    async startSync() {
        const spoke = this.context.getService('clinicSpokeService');
        if (await spoke.isInCamp()) {
            await this.syncInCamp(spoke);
            return;
        }
        const syncService = this.context.getService(SyncService);
        if (this.state.isConnected) {
            const lockId = syncService.acquireLock();
            General.logDebug('acquired lock', lockId);
            if (!lockId) {
                ToastAndroid.show(this.I18n.t('backgroundSyncInProgress'), ToastAndroid.SHORT);
                return;
            }
            let syncSucceeded = false;
            // Before anything that can throw, so an early failure can't report the previous sync's numbers.
            syncService.resetSyncMeasurements();
            try {
                this._preSync();
                //sending connection info like this because this returns promise and not possible in the action
                const connectionInfo = await getConnectionInfo();
                await syncService.sync(
                  lockId,
                  EntityMetaData.model(),
                  (progress, numberOfPagesProcessedForCurrentEntity, totalNumberOfPagesForCurrentEntity) => this.progressBarUpdate(progress, numberOfPagesProcessedForCurrentEntity, totalNumberOfPagesForCurrentEntity),
                  (message) => this.messageCallBack(message),
                  connectionInfo,
                  this.state.startTime,
                  SyncService.syncSources.SYNC_BUTTON,
                  () => AsyncAlert('resetSyncTitle', 'resetSyncDetails', this.I18n)
                );
                syncSucceeded = true;
            } catch (e) {
                this._onError(e);
            } finally {
                syncService.releaseLock(lockId);
            }
            // The OK button is surfaced explicitly, once the whole sync has resolved —
            // independent of the progress bar reaching 100%.
            if (syncSucceeded) {
                this.dispatchAction(SyncActions.SET_SHOW_OK_BUTTON, {show: true});
            }
        } else {
            const ignoreBugsnag = true;
            // No sync starts while offline, so there is no telemetry row to mark failed. #2097
            const syncStarted = false;
            this._onError(new Error('internetConnectionError'), ignoreBugsnag, syncStarted);
        }
    }

    renderSyncModal() {
        // Show upload progress bar if uploading issue info
        if (this.state.uploading) {
            return <ProgressBarView
                progress={this.state.uploadProgress / 100}
                message={this.state.uploadMessage}
                syncing={this.state.uploading}
                onPress={_.noop}
                notifyUserOnCompletion={false}
                showOkButton={false}
            />;
        }
        // Show sync progress bar during normal sync. The OK button is surfaced
        // explicitly via SET_SHOW_OK_BUTTON, decoupled from progress reaching 100%.
        return <ProgressBarView
            progress={this.state.progress}
            currentPageNumber={this.state.numberOfPagesProcessedForCurrentEntity}
            totalNumberOfPages={this.state.totalNumberOfPagesForCurrentEntity}
            message={this.state.message}
            syncing={this.state.syncing}
            onPress={this._postSync.bind(this)}
            notifyUserOnCompletion={true}
            showOkButton={!!this.state.showOkButton}
            contentDownloadWarning={this.state.contentDownloadWarning}
            resetWaitingWarning={this.state.resetWaitingWarning}
        />;
    }

    get syncIcon() {
        const icon = this.props.icon("sync", {
            color: Colors.headerIconColor,
            alignSelf: 'center',
            fontSize: 24
        });
        const syncDisabledIcon = this.props.icon("sync-off", {
            color: Colors.DisabledButtonColor,
            alignSelf: 'center',
            fontSize: 24
        });
        const entitySyncStatusService = this.context.getService(EntitySyncStatusService);
        const totalPending = entitySyncStatusService.getTotalEntitiesPending();
        if (this.state.backgroundSyncInProgress) {
            return syncDisabledIcon;
        } else {
            return !this.state.syncing && totalPending > 0 ? <Badge icon={icon} number={totalPending}/> : icon;
        }
    }

    render() {
        return (
            <View>
                {this.renderSyncModal()}
                <TouchableNativeFeedback
                    onPress={() => this.sync()}>
                    <View style={{
                        flexDirection: 'column',
                        justifyContent: 'center',
                        alignItems: 'flex-end',
                        height: 56,
                        width: 72,
                        paddingHorizontal: 16,
                    }}>
                        {this.syncIcon}
                    </View>
                </TouchableNativeFeedback>
            </View>
        );
    }

}

const Badge = ({number, icon}) => {
    const [height, width, fontSize] = number > 99 ? [17, 17, 9, 0] : [17, 17, 11, 6];
    return (
        <View style={{
            width: 50,
            height: 49,
            backgroundColor: Colors.headerBackgroundColor,
            flexDirection: 'row',
            justifyContent: 'center',
            alignSelf: 'center'
        }}>
            <View style={{
                height,
                width,
                position: 'absolute',
                top: 1,
                right: 0,
                backgroundColor: 'mediumvioletred',
                borderRadius: 14,
                justifyContent: 'center',
                alignItems: 'center'
            }}>
                <Text style={{
                    fontSize,
                    color: 'white',
                    textAlignVertical: 'center',
                    textAlign: 'center'
                }}>{number}</Text>
            </View>
            {icon}
        </View>
    );
};

export default SyncComponent
