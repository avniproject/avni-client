import AbstractComponent from "../../framework/view/AbstractComponent";
import React from 'react';
import {View, TouchableOpacity, Text, StyleSheet, ToastAndroid, ScrollView, ActivityIndicator} from 'react-native';
import SubjectDashboardGeneralTab from "../individual/SubjectDashboardGeneralTab";
import PropTypes from 'prop-types';
import Colors from "../primitives/Colors";
import Styles from "../primitives/Styles";
import IndividualProfile from "../common/IndividualProfile";
import CHSContainer from "../common/CHSContainer";
import AppHeader from "../common/AppHeader";
import Reducers from "../../reducer";
import SubjectDashboardProfileTab from "../individual/SubjectDashboardProfileTab";
import SubjectDashboardProgramsTab from "./SubjectDashboardProgramsTab";
import CHSContent from "../common/CHSContent";
import General from "../../utility/General";
import Fonts from "../primitives/Fonts";
import {Names as Actions} from "../../action/program/SubjectDashboardViewActions";
import MCIcon from "react-native-vector-icons/MaterialCommunityIcons";
import OIcon from "react-native-vector-icons/Octicons";
import _ from "lodash";
import HiddenWhileKeyboardOpen from "../common/HiddenWhileKeyboardOpen";

class SubjectDashboardView extends AbstractComponent {
    static propTypes = {
        enrolmentUUID: PropTypes.string,
        individualUUID: PropTypes.string,
        message: PropTypes.string,
        backFunction: PropTypes.func,
        tab: PropTypes.number,
        messageDisplayed: PropTypes.bool,
        openConsent: PropTypes.bool
    };

    constructor(props, context) {
        super(props, context, Reducers.reducerKeys.subjectDashboardView);
    }

    // Deferred: this view's own entry work is ~200-700ms and it runs during the navigation slide,
    // which was visible as jank on device. Its heavy children (Programs/Profile/General tabs) defer
    // independently now, so this loader only ever covers this view's own work.
    // (avni-client#2054)
    loadData() {
        this.dispatchAction(Actions.ON_LOAD, this.props);
    }

    displayMessage(message) {
        if (message && this.state.messageDisplayed) {
            ToastAndroid.show(message, ToastAndroid.SHORT);
            this.dispatchAction(Actions.DISPLAY_MESSAGE)
        }

    }

    static iconStyle = {color: Colors.programEnrolmentBottomBarIconColor, opacity: 0.8, alignSelf: 'center', fontSize: 20};

    icon = (Icon, iconName, isSelected) => {
        return <Icon name={iconName}
                     style={[SubjectDashboardView.iconStyle, isSelected && {color: Colors.iconSelectedColor}]}/>
    };

    renderOptions = options => options.filter((option) => _.last(option)).map(([icon, name, onPress, isSelected], index) => {
        return (
            <View key={index} style={{
                flex: 1,
                flexDirection: 'column',
                borderBottomWidth: isSelected ? 4 : 0,
                borderColor: Colors.iconSelectedColor,
            }}>
                <TouchableOpacity onPress={onPress}
                                  style={{flex: 1, alignItems: 'center'}}>
                    <View key={index} style={{paddingTop: 5}}>
                        {icon}
                        <Text style={{
                            fontSize: Fonts.Small,
                            fontWeight: isSelected ? 'bold' : 'normal',
                            color: isSelected ? Colors.iconSelectedColor : Colors.programEnrolmentBottomBarIconColor
                        }}>{name}</Text>
                    </View>
                </TouchableOpacity>
            </View>
        );
    });

    // Header and back button stay on screen rather than the base class's full-area white. This view is
    // the container for all three tabs; blanking it blanks the whole dashboard, which on a large
    // database read as the app having died. backFunction comes from props, so back works while loading.
    renderLoading() {
        return (
            <CHSContainer>
                <CHSContent style={{backgroundColor: Colors.GreyContentBackground}}>
                    <View style={{backgroundColor: Styles.defaultBackground}}>
                        <AppHeader title={this.I18n.t('individualDashboard')} func={this.props.backFunction}/>
                    </View>
                    <View style={{minHeight: 200, justifyContent: 'center', alignItems: 'center',
                                  backgroundColor: Colors.WhiteContentBackground}}>
                        <ActivityIndicator size="large"/>
                    </View>
                </CHSContent>
            </CHSContainer>
        );
    }

    renderLoaded() {
        General.logDebug(this.viewName(), 'render');
        const {enrolmentUUID, individualUUID, backFunction} = this.state;
        const options = [
            [this.icon(MCIcon, 'face-agent', this.state.individualProfile), this.I18n.t('profile'), () => this.dispatchAction(Actions.ON_PROFILE_CLICK), this.state.individualProfile, true],
            [this.icon(OIcon, 'project', this.state.program), this.I18n.t('programs'), () => this.dispatchAction(Actions.ON_PROGRAM_CLICK), this.state.program, this.state.displayProgramTab],
            [this.icon(MCIcon, 'view-list', this.state.history), this.I18n.t('general'), () => this.dispatchAction(Actions.ON_HISTORY_CLICK), this.state.history, this.state.displayGeneralTab],
        ];
        this.displayMessage(this.props.message);
        return (
            <CHSContainer>
                <CHSContent style={{backgroundColor: Colors.GreyContentBackground}}>
                    <ScrollView style={{backgroundColor: Colors.WhiteContentBackground}}>
                    <View style={{backgroundColor: Styles.defaultBackground}}>
                        <AppHeader title={this.I18n.t('individualDashboard')} func={this.props.backFunction}/>
                        <IndividualProfile individual={this.state.individual}
                                           displayOnly={false}
                                           viewContext={IndividualProfile.viewContext.NonWizard}
                                           programsAvailable={this.state.programsAvailable}
                                           hideEnrol={this.state.hideEnrol}
                                           consent={this.state.consent}
                        />
                    </View>
                        {this.state.individualProfile && (
                            <SubjectDashboardProfileTab
                                params={{individualUUID: individualUUID, displayGeneralInfoInProfileTab: this.state.displayGeneralInfoInProfileTab,
                                    openConsentRequest: this.state.consentOpenRequest, consent: this.state.consent}}/>
                        )}
                        {this.state.program && (
                            <SubjectDashboardProgramsTab
                                enrolmentUUID={enrolmentUUID} individualUUID={individualUUID} backFunction={backFunction}/>
                        )}
                        {this.state.history && (
                            <SubjectDashboardGeneralTab params={{individualUUID: individualUUID}}/>
                        )}
                    </ScrollView>
                </CHSContent>
                {this.state.displayProgramTab &&
                <HiddenWhileKeyboardOpen>
                    <View style={styles.tabContainer}>
                        {this.renderOptions(options)}
                    </View>
                </HiddenWhileKeyboardOpen>}
            </CHSContainer>
        );
    }

}

export default SubjectDashboardView


const styles = StyleSheet.create({
    tabContainer: {
        flexDirection: 'row',
        justifyContent: 'space-around',
        height: 55,
        width: '100%',
        position: 'absolute',
        bottom: 0,
        backgroundColor: Colors.programEnrolmentBottomBarColor,
        elevation: 3,
        alignItems: 'center',
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: Colors.Separator
    }
});
