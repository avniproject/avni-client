import {EntityMetaData} from "avni-models";
import SyncService from "../service/SyncService";
import General from "../utility/General";
import BaseTask from "./BaseTask";
import ErrorHandler from "../utility/ErrorHandler";
import AuthenticationError, {NO_USER} from "../service/AuthenticationError";
import GlobalContext from "../GlobalContext";
import UserInfoService from "../service/UserInfoService";
import _ from "lodash";
import SettingsService from '../service/SettingsService';
import EnvironmentConfig from "../framework/EnvironmentConfig";
import {SyncActionNames as SyncActions} from '../action/SyncActions';
import {SyncTelemetryActionNames as SyncTelemetryActions} from '../action/SyncTelemetryActions';
import moment from 'moment';
import {getConnectionInfo} from "../utility/ConnectionInfo";

function dispatchAction(action, params) {
    const type = action instanceof Function ? action.Id : action;
    if (General.canLog(General.LogLevel.Debug))
        General.logDebug('BaseService', `Dispatching action: ${JSON.stringify(type)}`);
    return GlobalContext.getInstance().reduxStore.dispatch({type, ...params});
}

class Sync extends BaseTask {
    async execute() {
        try {
            General.logInfo("Sync", "Starting background sync");
            const globalContext = GlobalContext.getInstance();
            let settings = globalContext.beanRegistry.getService(SettingsService).getSettings();
            if (_.isNil(settings.userId)) {
                General.logInfo("Sync", "Skipping sync since idpType not set");
                return false;
            }
            let isAutoSyncDisabled = globalContext.beanRegistry.getService(UserInfoService).getUserSettingsObject().disableAutoSync;
            if (isAutoSyncDisabled || EnvironmentConfig.autoSyncDisabled) {
                General.logInfo("Sync", "Skipping auto-sync since it is disabled");
                return false;
            }
            await this.initDependencies();

            const migrationService = globalContext.beanRegistry.getService("sqliteMigrationService");
            if (migrationService && await migrationService.isMigrationPending()) {
                General.logInfo("Sync", "Skipping auto-sync since a backend migration is pending (desired != active)");
                return false;
            }

            if (await globalContext.beanRegistry.getService("clinicSpokeService").isInCamp()) {
                General.logInfo("Sync", "Skipping auto-sync since this phone is in a clinic sharing camp");
                return false;
            }

            if (!this.wasLastCompletedSyncDoneMoreThanHalfAnHourAgo(globalContext)) {
                General.logInfo("Sync", 'Skipping auto-sync since we had recently synced within the last half an hour');
                return false;
            }

            General.logInfo("Sync", "Starting SyncService");
            const syncService = globalContext.beanRegistry.getService("syncService");

            const lockId = syncService.acquireLock();
            if (!lockId) {
                General.logInfo("Sync", "Skipping auto-sync since manual sync is running");
                return false;
            }
            try {
                dispatchAction(SyncActions.ON_BACKGROUND_SYNC_STATUS_CHANGE, {backgroundSyncInProgress: true});
                General.logInfo("Sync", "Getting connection info");
                const connectionInfo = await getConnectionInfo();
                General.logInfo("Sync", "Calling syncService.sync");
                await syncService.sync(lockId, EntityMetaData.model(), (progress) => {
                      General.logInfo("Sync", progress);
                  },
                  (message) => {
                  }, connectionInfo, Date.now(), SyncService.syncSources.ONLY_UPLOAD_BACKGROUND_JOB, null)
                  .then(this.performPostBackgroundSyncActions(globalContext));
            } catch (e) {
                // Without this a background sync blocked by media leaves no row at all — the
                // failure is invisible until someone pulls the device log. #2097
                dispatchAction(SyncTelemetryActions.SYNC_FAILED, syncService.syncFailedTelemetry());
                ErrorHandler.postScheduledJobError(e);
            } finally {
                syncService.releaseLock(lockId);
            }

        } catch (e) {
            if (e instanceof AuthenticationError && e.authErrCode === NO_USER) {
                return;
            }
            ErrorHandler.postScheduledJobError(e);
        } finally {
            dispatchAction(SyncActions.ON_BACKGROUND_SYNC_STATUS_CHANGE, {backgroundSyncInProgress: false});
        }
    }

    wasLastCompletedSyncDoneMoreThanHalfAnHourAgo(globalContext) {
        const syncTelemetryService = globalContext.beanRegistry.getService("syncTelemetryService");
        const latestCompletedSync = syncTelemetryService.getLatestCompletedSync();
        return _.isEmpty(latestCompletedSync) || moment(latestCompletedSync.syncEndTime).add(30, 'minutes').isBefore(moment());
    }

    performPostBackgroundSyncActions(globalContext) {
        return (updatedSyncSource) => {
            General.logInfo("Sync", "Background Sync completed")
            globalContext.beanRegistry.getService(SyncService).resetServicesAfterFullSyncCompletion(updatedSyncSource);
        };
    }
}

export default new Sync();
