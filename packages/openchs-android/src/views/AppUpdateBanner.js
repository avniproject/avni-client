import PropTypes from "prop-types";
import React from "react";
import {StyleSheet, Text, TouchableOpacity, View} from "react-native";
import _ from "lodash";
import AbstractComponent from "../framework/view/AbstractComponent";
import Reducers from "../reducer";
import Colors from "./primitives/Colors";
import Styles from "./primitives/Styles";

// The strip above the dashboards' bottom bar that offers a newer app version from Play (avni-client#2279).
export const APP_UPDATE_BANNER_HEIGHT = 48;

// Only on the dashboard tabs, and not while the Register walkthrough is up.
export const showAppUpdateBanner = ({home, secondaryDashboardSelected, appUpdateState, showGuide}) =>
    !!(home || secondaryDashboardSelected) && !_.isNil(appUpdateState) && appUpdateState !== 'none' && !showGuide;

const downloadingText = (I18n, progress) =>
    _.isNil(progress) ? I18n.t('appUpdateDownloading') : `${I18n.t('appUpdateDownloading')} ${Math.round(progress * 100)}%`;

// No close button, by design: the strip stays until the update is installed.
export const AppUpdateStrip = ({appUpdateState, appUpdateProgress, syncInProgress, I18n, onUpdate, onRestart, style}) => {
    if (_.isNil(appUpdateState) || appUpdateState === 'none') return null;
    let message, buttonLabel, onPress, disabled = false;
    switch (appUpdateState) {
        case 'available':
            message = I18n.t('appUpdateAvailable');
            buttonLabel = I18n.t('appUpdateButton');
            onPress = onUpdate;
            break;
        case 'downloading':
            message = downloadingText(I18n, appUpdateProgress);
            break;
        case 'downloaded':
            message = I18n.t('appUpdateDownloaded');
            buttonLabel = I18n.t(syncInProgress ? 'appUpdateWaitForSync' : 'appUpdateRestart');
            onPress = onRestart;
            disabled = !!syncInProgress;
            break;
        default:
            return null;
    }
    return (
        <View style={[styles.strip, style]}>
            <Text style={styles.message} numberOfLines={2}>{message}</Text>
            {buttonLabel &&
                <TouchableOpacity onPress={onPress} disabled={disabled} style={[styles.button, disabled && styles.buttonDisabled]}>
                    <Text style={styles.buttonText}>{buttonLabel}</Text>
                </TouchableOpacity>}
        </View>
    );
};

AppUpdateStrip.propTypes = {
    appUpdateState: PropTypes.string,
    appUpdateProgress: PropTypes.number,
    syncInProgress: PropTypes.bool,
    I18n: PropTypes.object.isRequired,
    onUpdate: PropTypes.func,
    onRestart: PropTypes.func,
    style: PropTypes.any,
};

// Reads the sync slice itself: the landing view re-renders only on its own slice, so it would not see a sync start or end.
class AppUpdateBanner extends AbstractComponent {
    static propTypes = {
        appUpdateState: PropTypes.string,
        appUpdateProgress: PropTypes.number,
        style: PropTypes.any,
    };

    constructor(props, context) {
        super(props, context);
        this.state = {syncInProgress: this._syncInProgress()};
    }

    viewName() {
        return "AppUpdateBanner";
    }

    _syncInProgress() {
        const syncState = this.getContextState(Reducers.reducerKeys.syncComponentAction);
        return !!(syncState && (syncState.syncing || syncState.backgroundSyncInProgress));
    }

    UNSAFE_componentWillMount() {
        this.unsubscribeSync = this.context.getStore().subscribe(() => {
            const syncInProgress = this._syncInProgress();
            if (syncInProgress !== this.state.syncInProgress) this.setState({syncInProgress});
        });
    }

    // Mounted only where the strip shows, so this is the moment it is actually visible.
    onViewDidMount() {
        this.getService("appUpdateService").logShown();
    }

    componentWillUnmount() {
        if (this.unsubscribeSync) this.unsubscribeSync();
        super.componentWillUnmount();
    }

    render() {
        const appUpdateService = this.getService("appUpdateService");
        return (
            <AppUpdateStrip appUpdateState={this.props.appUpdateState}
                            appUpdateProgress={this.props.appUpdateProgress}
                            syncInProgress={this.state.syncInProgress}
                            I18n={this.I18n}
                            onUpdate={() => appUpdateService.update()}
                            onRestart={() => appUpdateService.restart()}
                            style={this.props.style}/>
        );
    }
}

const styles = StyleSheet.create({
    strip: {
        height: APP_UPDATE_BANNER_HEIGHT,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 12,
        backgroundColor: Colors.bottomBarColor,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: Colors.Separator,
        elevation: 3,
    },
    message: {
        flex: 1,
        color: Colors.bottomBarIconColor,
        fontSize: Styles.smallerTextSize,
        marginRight: 8,
    },
    button: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 4,
        backgroundColor: Colors.iconSelectedColor,
    },
    buttonDisabled: {
        backgroundColor: Colors.SecondaryActionButtonColor,
    },
    buttonText: {
        color: 'white',
        fontSize: Styles.smallerTextSize,
    },
});

export default AppUpdateBanner;
