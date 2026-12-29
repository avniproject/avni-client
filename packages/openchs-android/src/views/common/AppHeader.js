import PropTypes from 'prop-types';
import React from "react";
import AbstractComponent from "../../framework/view/AbstractComponent";
import TypedTransition from "../../framework/routing/TypedTransition";
import MCIIcon from "react-native-vector-icons/MaterialCommunityIcons";
import {Platform, Text, TouchableNativeFeedback, View} from "react-native";
import _ from "lodash";
import Colors from "../primitives/Colors";
import {edgeToEdgeStatusBarInset} from "../primitives/Distances";
import {SafeAreaInsetsContext} from "react-native-safe-area-context";
import CHSNavigator from "../../utility/CHSNavigator";
import {LandingViewActionsNames} from "../../action/LandingViewActions";
import SyncComponent from "../SyncComponent";
import ExitBeneficiaryModeButton from "../beneficiaryMode/ExitBeneficiaryModeButton";
import {MyDashboardActionNames} from "../../action/mydashboard/MyDashboardActions";
import UserInfoService from "../../service/UserInfoService";
import {AvniAlert} from "./AvniAlert";
import CommentResolveButton from "../comment/CommentResolveButton";

class AppHeader extends AbstractComponent {
    static propTypes = {
        displayHomePressWarning: PropTypes.bool,
        // Runs as Home is taken, after any warning, so a page can tidy up first (#2285: a consent's files nothing keeps).
        beforeHome: PropTypes.func,
        func: PropTypes.func,
        hideBackButton: PropTypes.bool,
        hideIcon: PropTypes.bool,
        icons: PropTypes.array,
        renderExitBeneficiaryMode: PropTypes.bool,
        renderSync: PropTypes.bool,
        title: PropTypes.string.isRequired,
        renderSearch: PropTypes.bool,
        onSearch: PropTypes.func,
        subtitle: PropTypes.string
    };

    static defaultProps = {
        icons: [],
        renderSearch: false,
        onSearch: _.noop
    };

    constructor(props, context) {
        super(props, context);
    }

    onBack() {
        if (_.isNil(this.props.func))
            TypedTransition.from(this).goBack();
        else
            this.props.func();
    }

    onHome() {
        if (this.props.displayHomePressWarning) {
            AvniAlert(this.I18n.t('homePressTitle'), this.I18n.t('homePressMessage'), this.goToHome.bind(this), this.I18n);
        } else {
            this.goToHome();
        }
    }

    goToHome() {
        if (_.isFunction(this.props.beforeHome)) this.props.beforeHome();
        CHSNavigator.goHome(this);
        this.dispatchAction(LandingViewActionsNames.ON_HOME_CLICK);
        this.dispatchAction(MyDashboardActionNames.ON_LOAD, {fetchFromDB: !this.getService(UserInfoService).getUserSettings().disableAutoRefresh});
    }

    background() {
        return TouchableNativeFeedback.SelectableBackgroundBorderless();
    }

    renderHomeIcon() {
        return <TouchableNativeFeedback
            onPress={() => (_.isNil(this.props.iconFunc) ? this.onHome() : this.props.iconFunc())}
            background={this.background()}>
            <View style={{
                flexDirection: 'column',
                justifyContent: 'center',
                alignItems: 'flex-end',
                height: 56,
                width: 72,
                paddingHorizontal: 16,
            }}>
                {_.isNil(this.props.icon) ? (this.props.hideIcon ? <View/> :
                        <MCIIcon style={{fontSize: 24, color: Colors.headerIconColor}} name='home-outline'/>) :
                    <MCIIcon style={{fontSize: 24, color: Colors.headerIconColor}} name={this.props.icon}/>}
            </View>
        </TouchableNativeFeedback>;
    }

    renderSyncIcon() {
        return <SyncComponent startSync={this.props.startSync} icon={this.props.icon}/>
    }

    renderExitBeneficiaryMode() {
        return <ExitBeneficiaryModeButton/>;
    }

    render() {
        const {renderSync, renderExitBeneficiaryMode, renderCommentResolve, hideBackButton, title, subtitle, renderSearch, iconFunc, onSearch} = this.props;

        return (
            <SafeAreaInsetsContext.Consumer>
                {(insets) => (
            <View style={{
                backgroundColor: Colors.headerBackgroundColor,
                flexDirection: 'row',
                minHeight: 56,
                elevation: 3,
                // Padding rather than a margin, so the bar's own colour still fills the status bar area.
                paddingTop: edgeToEdgeStatusBarInset(insets),
            }}>
                {hideBackButton ? <View/> :
                    <TouchableNativeFeedback onPress={() => this.onBack()}
                                             background={this.background()}>
                        <View style={{
                            flexDirection: 'column',
                            justifyContent: 'center',
                            alignItems: 'flex-start',
                            height: 56,
                            width: 72,
                            paddingHorizontal: 16
                        }}>
                            <MCIIcon style={{fontSize: 24, color: Colors.headerIconColor}} name='arrow-left'/>
                        </View>
                    </TouchableNativeFeedback>}

                <View style={{flex: 1, flexDirection: 'column', justifyContent: 'center', paddingVertical: subtitle ? 8 : 0}}>
                    <Text style={[{
                        color: Colors.headerTextColor,
                        fontSize: 18,
                        fontWeight: subtitle ? 'bold' : 'normal'
                    }, hideBackButton && {marginLeft: 20}]}>{title}</Text>
                    {!_.isNil(subtitle) &&
                        <Text style={[{
                            color: Colors.headerTextColor,
                            fontSize: 13,
                            opacity: 0.85,
                            marginTop: 2
                        }, hideBackButton && {marginLeft: 20}]}>{subtitle}</Text>}
                </View>
                {renderSearch && <TouchableNativeFeedback onPress={() => onSearch()} background={this.background()}>
                    <View style={{
                        flexDirection: 'column',
                        justifyContent: 'center',
                        alignItems: 'flex-end',
                        height: 56,
                        width: 72
                    }}>
                        <MCIIcon style={{fontSize: 24, color: Colors.headerIconColor}} name='magnify'/>
                    </View></TouchableNativeFeedback>}
                {renderSync && this.renderSyncIcon()}
                {renderExitBeneficiaryMode && this.renderExitBeneficiaryMode()}
                {renderCommentResolve && <CommentResolveButton onResolveComment={iconFunc}/>}

                {!renderSync && !renderExitBeneficiaryMode && !renderCommentResolve && this.renderHomeIcon()}
            </View>
                )}
            </SafeAreaInsetsContext.Consumer>
        );
    }
}

export default AppHeader;
