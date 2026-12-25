import PropTypes from 'prop-types';
import {TouchableNativeFeedback, TouchableOpacity, View, Alert, Linking} from "react-native";
import React from "react";
import AbstractComponent from "../../framework/view/AbstractComponent";
import {Text} from "native-base";
import {Actions, IndividualProfileActions} from "../../action/individual/IndividualProfileActions";
import Reducers from "../../reducer";
import Colors from "../primitives/Colors";
import Distances from "../primitives/Distances";
import Fonts from "../primitives/Fonts";
import CHSNavigator from "../../utility/CHSNavigator";
import General from "../../utility/General";
import DGS from "../primitives/DynamicGlobalStyles";
import Styles from "../primitives/Styles";
import ActionSelector from "./ActionSelector";
import _ from "lodash";
import {ProgramEnrolment, WorkItem, WorkList, WorkLists, SubjectLocation, Point} from "avni-models";
import DeviceLocation from "../../utility/DeviceLocation";
import GroupSubjectService from "../../service/GroupSubjectService";
import TypedTransition from "../../framework/routing/TypedTransition";
import GenericDashboardView from "../program/GenericDashboardView";
import MaterialIcon from 'react-native-vector-icons/MaterialIcons';
import {MessageIcon} from "./MessageIcon";
import CommentView from "../comment/CommentView";
import OrganisationConfigService from "../../service/OrganisationConfigService";
import SubjectProfilePicture from "./SubjectProfilePicture";
import PhoneCall from "../../model/PhoneCall";
import CustomActivityIndicator from "../CustomActivityIndicator";
import AvniIcon from "../common/AvniIcon";
import GlificScheduledAndSentMsgsView from '../glific/GlificScheduledAndSentMsgsView';
import deferPastInteractions from "../../utility/deferPastInteractions";
import Perf from "../../utility/perf";
import {profileHeadingSuffix, programProfileHeadingText} from "./IndividualProfileHeading";
import ConsentStatusButton from "../consent/ConsentStatusButton";
import {onConsentStatusPress} from "../consent/ConsentStepNavigation";
import {refuseIfWithdrawn} from "../../service/consent/ConsentGuard";
import {dataEntryDisabled} from "../consent/RegistrationEditAction";

class IndividualProfile extends AbstractComponent {
    static propTypes = {
        individual: PropTypes.object.isRequired,
        viewContext: PropTypes.string,
        programsAvailable: PropTypes.bool,
        hideEnrol: PropTypes.bool,
        textColor: PropTypes.string,
        displayOnly: PropTypes.bool.isRequired,
        // The person's consent as the subject dashboard read it (ConsentService.profileFor). Only that dashboard passes
        // it, so the beneficiary dashboard and the wizards never show Consent (#2286).
        consent: PropTypes.object
    };

    static viewContext = {
        Wizard: 'Wizard',
        NonWizard: 'NonWizard'
    };

    constructor(props, context) {
        super(props, context, props.displayOnly ? null : Reducers.reducerKeys.individualProfile);
    }

    getMobileNoFromObservation() {
        let i;
        for (i = 0; i < this.props.individual.observations.length; i++) {
            return this.props.individual.getMobileNo();
        }
    }

    renderCallButton() {
        const number = this.getMobileNoFromObservation();
        if (number) {
            return (
                <TouchableOpacity 
                    style={Styles.iconContainer}
                    onPress={() => this.makeCall(number)}
                >
                    <View style={Styles.iconCircle}>
                        <MaterialIcon name="call"
                              style={{color: Styles.accentColor, fontSize: 36}}/>
                    </View>
                    <Text style={Styles.iconLabel}>
                        {this.I18n.t('call')}
                    </Text>
                </TouchableOpacity>
            );
        } else {
            return null;
        }

    }

    // The status the dashboard read on load, focus or the end of a sync (#2286); drawing reads nothing.
    renderConsentButton() {
        const consent = this.props.consent;
        if (_.isNil(consent)) return null;
        return <ConsentStatusButton status={consent.statusResult.status} I18n={this.I18n}
                                    onPress={() => onConsentStatusPress(this, this.props.individual, consent)}/>;
    }

    renderWhatsappButton(individualUUID) {
        const number = this.getMobileNoFromObservation();
        const {enableMessaging} = this.getService(OrganisationConfigService).getSettings();

        if (number && enableMessaging) {
            return (
                <TouchableOpacity 
                    style={Styles.iconContainer}
                    onPress={() => this.showWhatsappMessages(individualUUID)}
                >
                    <View style={Styles.iconCircle}>
                        <AvniIcon type="MaterialCommunityIcons" name="whatsapp"
                                  style={{fontSize: 36}} color={Styles.accentColor}/>
                    </View>
                    <Text style={Styles.iconLabel}>
                        {this.I18n.t('whatsApp')}
                    </Text>
                </TouchableOpacity>
            );
        } else {
            return null;
        }
    }

    showWhatsappMessages(individualUUID) {
        TypedTransition.from(this).with({individualUUID}).to(GlificScheduledAndSentMsgsView, true);
    }

    makeCall(number) {
        PhoneCall.makeCall(number, this,
            (displayProgressIndicator) => this.dispatchAction(Actions.TOGGLE_PROGRESS_INDICATOR, {displayProgressIndicator}));
    }

    captureLocation = _.debounce(() => {
        // A person who withdrew consent gets no new location (#2288); refused before the phone looks for one.
        if (refuseIfWithdrawn(this.props.individual, (name) => this.context.getService(name))) return;
        this.dispatchAction(Actions.TOGGLE_PROGRESS_INDICATOR, {displayProgressIndicator: true});
        
        setTimeout(() => {
            DeviceLocation.getPosition(
                (position) => {
                    this.dispatchAction(Actions.TOGGLE_PROGRESS_INDICATOR, {displayProgressIndicator: false});
                    
                    try {
                        const latitude = position.coords.latitude;
                        const longitude = position.coords.longitude;
                        const accuracy = position.coords.accuracy;
                        
                        const pointPosition = Point.newInstance(longitude, latitude);
                        const subjectLocation = SubjectLocation.newInstance(pointPosition, accuracy);
                        
                        this.dispatchAction(Actions.SAVE_SUBJECT_LOCATION, {
                            individual: this.props.individual,
                            subjectLocation: subjectLocation
                        });
                        
                        Alert.alert(this.I18n.t('success'), this.I18n.t('subjectLocationSaved'));
                    } catch (error) {
                        Alert.alert(this.I18n.t('Error'), this.I18n.t('locationSaveError'));
                    }
                },
                false,
                () => {
                    this.dispatchAction(Actions.TOGGLE_PROGRESS_INDICATOR, {displayProgressIndicator: false});
                },
                this.context
            );
        }, 50);
    }, 1000, {leading: true, trailing: false});


    onViewDidMount() {
        if (this.props.displayOnly) return;

        const individual = this.props.individual;
        const programEnrolmentCallback = (program) => {
            const enrolment = ProgramEnrolment.createEmptyInstance({individual, program});
            CHSNavigator.navigateToProgramEnrolmentView(this, enrolment, new WorkLists(new WorkList('Enrol', [
                new WorkItem(General.randomUUID(), WorkItem.type.PROGRAM_ENROLMENT, {
                    programName: program.name,
                    subjectUUID: _.get(individual, 'uuid')
                })
            ])));
        };
        // A fixed 300ms timer used to fire into the tail of the navigation slide; wait for it to finish.
        // Still on the pre-#2054 trigger: deferPastInteractions settles when InteractionManager judges
        // interactions done, which is BEFORE the slide's final commit - the root cause #2054 replaced
        // with runAfterSceneTransition everywhere else. Comparing this sinceArmedMs against
        // sceneTrigger.fired's on the same transition is the evidence for that. (avni-client#2089)
        const _tArmed = Date.now();
        deferPastInteractions(() => {
            if (this._isUnmounted) return;
            Perf.mark("legacyDefer.fired", () => ({view: "IndividualProfile", sinceArmedMs: Date.now() - _tArmed}));
            Perf.time("IndividualProfile.individualSelected",
                () => this.dispatchAction(Actions.INDIVIDUAL_SELECTED, {individual, programEnrolmentCallback}));
        });
    }


    programProfileHeading() {
        const individualInfo = programProfileHeadingText(this.props.individual, this.I18n);

        return (
            <View style={{flexDirection: 'row', alignItems: 'center'}}>
                <Text style={Styles.programProfileSubheading}>
                    {individualInfo}
                </Text>
            </View>
        );
    }

    renderProfileActionButton(iconMode, displayTextMessageKey, onPress) {
        return (<TouchableNativeFeedback onPress={onPress}>
            <View style={{
                flexDirection: 'row',
                paddingHorizontal: DGS.resizeWidth(6),
                alignItems: 'center', justifyContent: 'flex-start', marginLeft: 16, backgroundColor: Styles.greyBackground,
                borderRadius: 5
            }}>
                <AvniIcon name={iconMode} style={{
                    fontSize: DGS.resizeWidth(Styles.programProfileButtonText.fontSize),
                    color: Colors.DarkPrimaryColor,
                    paddingRight: 4
                }} type='MaterialIcons'/>
                <Text style={Styles.programProfileButtonText}>{displayTextMessageKey}</Text>
            </View>
        </TouchableNativeFeedback>);
    }

    groupActions() {
        const groupSubjects = this.getService(GroupSubjectService).getAllGroups(this.props.individual);
        return groupSubjects.map(groupSubject => ({
            fn: () => {
                TypedTransition.from(this).resetStack([GenericDashboardView],
                    [TypedTransition.createRoute(GenericDashboardView, {
                        individualUUID: groupSubject.groupSubject.uuid,
                        tab: 1
                    }, true)])
            },
            label: groupSubject.groupSubject.firstName,
            isHousehold: groupSubject.groupSubject.isHousehold(),
        }))
    }

    onMessagePress() {
        const individualUUID = this.props.individual.uuid;
        const refreshCountActionName = Actions.REFRESH_MESSAGE_COUNTS;
        TypedTransition.from(this).with({individualUUID, refreshCountActionName}).to(CommentView, true);
    }

    renderGroupOptions() {
        const groupActions = this.groupActions();
        if (groupActions.length === 0) {
            return null
        } else {
            return groupActions.length === 1 ? this.renderGroupButton(groupActions[0]) : this.renderMenu(groupActions);
        }

    }

    renderGroupButton(groupAction) {
        const label = groupAction.isHousehold ? 'household' : 'group';
        return <TouchableOpacity onPress={groupAction.fn} style={{
            paddingVertical: 1,
            paddingHorizontal: 10,
            marginEnd: 16,
            alignItems: 'center',
            backgroundColor: Styles.greyBackground,
            borderRadius: 5
        }}>
            <Text style={{color: Styles.accentColor}}>{`${groupAction.label} ${this.I18n.t(label)}`}</Text>
        </TouchableOpacity>
    }

    renderMenu(groupActions) {
        return <View style={{ flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap',}}>
            {groupActions.map((groupAction) => {
                const label = groupAction.isHousehold ? 'household' : 'group';
                return (
                    <TouchableOpacity onPress={groupAction.fn} style={{
                        paddingVertical: 1,
                        paddingHorizontal: 7,
                        marginEnd: 10,
                        alignItems: 'center',
                        backgroundColor: Styles.greyBackground,
                        borderRadius: 5,
                        marginBottom: 5
                    }}>
                        <Text style={{color: Styles.accentColor}}>{`${groupAction.label} ${this.I18n.t(label)}`}</Text>
                    </TouchableOpacity>
                )
            })}
        </View>
    }

    renderCommentIcon() {
        const {enableComments} = this.getService(OrganisationConfigService).getSettings();
        return enableComments ?
            <TouchableOpacity 
                style={Styles.iconContainer}
                onPress={this.onMessagePress.bind(this)}
            >
                <View style={[Styles.iconCircle]}>
                    <MessageIcon messageCount={this.state.commentsCount} onPress={() => {}}/>
                </View>
                <Text style={Styles.iconLabel}>
                    {this.I18n.t('comments')}
                </Text>
            </TouchableOpacity> : null;
    }

    renderSubjectLocationIcon() {
        const hasLocation = this.displayedIndividual().subjectLocation != null;
        // A withdrawn person gets no new location (#2288): the capture button is greyed and does nothing. Viewing the
        // saved location is still open.
        const disabled = !hasLocation && dataEntryDisabled(this.props.individual, (name) => this.context.getService(name));
        const iconColor = disabled ? Colors.DisabledButtonColor : Styles.accentColor;

        return (
            <TouchableOpacity 
                disabled={disabled}
                style={Styles.iconContainer}
                onPress={hasLocation ? () => this.showLocationOptions() : () => this.captureLocation()}
            >
                <View style={Styles.iconCircle}>
                    <MaterialIcon
                        name={hasLocation ? "location-on" : "add-location-alt"}
                        style={{color: iconColor, fontSize: 36}}
                    />
                </View>
                <Text style={[Styles.iconLabel, disabled && {color: Colors.DisabledButtonColor}]}>
                    {this.I18n.t("location")}
                </Text>
            </TouchableOpacity>
        )
    }
    
    showLocationOptions() {
        this.dispatchAction(Actions.SHOW_LOCATION_OPTIONS);
    }

    renderProfileSection() {
        const allIcons = [
            this.renderSubjectLocationIcon(),
            this.renderCommentIcon(),
            this.renderCallButton(),
            this.renderWhatsappButton(this.props.individual.uuid),
            this.renderConsentButton()
        ];
        
        const icons = allIcons.filter(icon => icon !== null);

        const renderSubjectProfile = (size, style) => (
            <SubjectProfilePicture
                size={size}
                subjectType={this.props.individual.subjectType}
                style={style}
                round={true}
                allowEnlargementOnClick={true}
                individual={this.props.individual}
            />
        );

        const renderProfileText = (headingStyle) => (
            <>
                <Text style={headingStyle}>
                    {this.props.individual.getTranslatedNameString(this.I18n)} {this.props.individual.id}
                </Text>
                {this.programProfileHeading()}
            </>
        );

        if (icons.length <= 1) {
            return (
                <View style={{flexDirection: 'row', alignItems: 'center', paddingTop: 10, paddingBottom: 10, backgroundColor: Styles.greyBackground}}>
                    <View style={{paddingHorizontal: 20, justifyContent: 'center'}}>
                        {renderSubjectProfile(DGS.resizeWidth(75), {alignSelf: 'center'})}
                    </View>
                    <View style={{flex: 1, paddingHorizontal: 2}}>
                        {renderProfileText(Styles.programProfileHeading)}
                    </View>
                    <View style={{flexDirection: 'column', paddingRight: 15}}>
                        {icons}
                    </View>
                </View>
            );
        } else {
            return (
                <View style={{
                    flexDirection: 'column',
                    alignItems: 'center',
                    paddingTop: 5,
                    paddingBottom: 2,
                    paddingHorizontal: 12,
                    backgroundColor: Styles.whiteColor,
                    borderRadius: 16,
                    borderWidth: 2,
                    borderColor: Styles.greyBackground,
                    marginTop: 12,
                    marginRight: 12,
                    marginLeft: 12,
                    marginBottom: 2,
                    shadowColor: '#000',
                    shadowOffset: { width: 0, height: 2 },
                    shadowOpacity: 0.1,
                    shadowRadius: 8,
                }}>
                    <View style={{flexDirection: 'row', justifyContent: 'flex-start', alignItems: 'center', width: '100%', paddingVertical: 8}}>
                        <View style={{paddingRight: 16}}>
                            {renderSubjectProfile(DGS.resizeWidth(75), {alignSelf: 'center'})}
                        </View>
                        <View style={{flex: 1, justifyContent: 'center'}}>
                            {renderProfileText(Styles.programProfileHeading)}
                        </View>
                    </View>
                    <View style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-around',
                        width: '105%',
                        backgroundColor: Styles.greyBackground,
                        paddingVertical: 6,
                        paddingHorizontal: 2,
                        borderRadius: 12,
                        marginHorizontal: 2,
                        marginBottom: 2
                    }}>
                        {icons}
                    </View>
                </View>
            );
        }
    }
    
    // state holds the re-read subject after a location save; prop is stale under SQLite.
    displayedIndividual() {
        return IndividualProfileActions.displayedIndividual(this.state, this.props.individual);
    }

    navigateToLocation() {
        const subjectLocation = this.displayedIndividual().subjectLocation;
        if (_.isNil(subjectLocation)) return;
        const lat = subjectLocation.latitude;
        const lng = subjectLocation.longitude;
        const url = `geo:${lat},${lng}?q=${lat},${lng}(${this.props.individual.nameString})`;

        Linking.canOpenURL(url)
            .then(() => {
                    return Linking.openURL(url);
            })
            .catch(err => {
                Alert.alert(this.I18n.t('Error'), this.I18n.t('unableToOpenMapApplication'));
            });

    }

    renderNameDirectly(programAction) {
        return this.renderProfileActionButton('add', this.I18n.t('enrolIn', {program: this.I18n.t(programAction.label)}), () => programAction.fn())
    }

    renderTitle() {
        return this.renderProfileActionButton('add', this.I18n.t('enrolInProgram'), () => this.launchChooseProgram())
    }

    renderBasedOnProgramActions() {
        return _.size(this.state.programActions) === 1 ? this.renderNameDirectly(_.head(this.state.programActions)) : this.renderTitle();
    }

    // Subject keyed by uuid — Realm objects mutate in place, so same-subject updates come via state.
    shouldComponentUpdate(nextProps, nextState) {
        return nextProps.individual.uuid !== this.props.individual.uuid
            || nextProps.displayOnly !== this.props.displayOnly
            || nextProps.programsAvailable !== this.props.programsAvailable
            || nextProps.hideEnrol !== this.props.hideEnrol
            || nextProps.consent !== this.props.consent
            || !General.objectsShallowEquals(nextState, this.state);
    }

    render() {
        General.logDebug('IndividualProfile', 'render');
        let headingSuffix = profileHeadingSuffix(this.props.individual, this.I18n);
        return <View style={{backgroundColor: Styles.whiteColor}}>
            {(this.props.viewContext !== IndividualProfile.viewContext.Wizard) ?
                (
                    <>
                        <CustomActivityIndicator loading={this.state.displayProgressIndicator}/>
                        <View>
                            <ActionSelector
                                title={this.I18n.t("enrolInProgram")}
                                hide={() => this.dispatchAction(Actions.HIDE_ACTION_SELECTOR)}
                                visible={this.state.displayActionSelector}
                                actions={this.state.programActions}
                            />
                            <ActionSelector
                                title={""}
                                hide={() => this.dispatchAction(Actions.HIDE_LOCATION_OPTIONS)}
                                visible={this.state.displayLocationOptions}
                                actions={[
                                    {
                                        fn: () => this.navigateToLocation(),
                                        label: 'navigate',
                                        backgroundColor: Styles.accentColor,
                                        icon: 'map'
                                    },
                                    {
                                        fn: () => this.captureLocation(),
                                        label: 'editLocation',
                                        backgroundColor: Styles.accentColor,
                                        icon: 'edit-location'
                                    }
                                ]}
                            />
                            {this.renderProfileSection()}
                            <View
                                style={{
                                    flexDirection: 'row',
                                    justifyContent: 'space-between',
                                    flexWrap: 'wrap',
                                    paddingVertical: 8,
                                    alignItems: 'center',
                                    backgroundColor: Styles.whiteColor
                                }}>
                                {(!this.props.hideEnrol && !_.isEmpty(this.state.eligiblePrograms)) ? this.renderBasedOnProgramActions() :
                                    <View/>}
                                {this.renderGroupOptions()}
                            </View>
                        </View></>
                ) :
                (
                    <View style={this.appendedStyle({
                        flexDirection: 'column',
                        backgroundColor: Styles.greyBackground,
                        paddingHorizontal: Distances.ContentDistanceFromEdge,
                        paddingVertical: Distances.ContentDistanceFromEdge
                    })}>
                        <View style={{flexDirection: 'row', justifyContent: 'space-between'}}>
                            <Text style={[Fonts.LargeBold, {color: Styles.blackColor}]}>{this.props.individual.nameString}</Text>
                        </View>
                        <Text style={Styles.subjectProfileSubheading}>{headingSuffix}</Text>
                    </View>
                )}
        </View>;
    }

    launchChooseProgram() {
        this.dispatchAction(Actions.LAUNCH_ACTION_SELECTOR);
    }
}

export default IndividualProfile;
