import {ActivityIndicator, StyleSheet, Text, ToastAndroid, TouchableOpacity, View} from "react-native";
import PropTypes from 'prop-types';
import React from "react";
import AbstractComponent from "../../framework/view/AbstractComponent";
import Reducers from "../../reducer";
import Observations from "../common/Observations";
import {
    IndividualRegistrationDetailsActionsNames as Actions
} from "../../action/individual/IndividualRegistrationDetailsActions";
import {Actions as GeneralEncounterActions} from "../../action/individual/IndividualGeneralHistoryActions";
import General from "../../utility/General";
import Styles from "../primitives/Styles";
import Fonts from "../primitives/Fonts";
import ObservationsSectionTitle from '../common/ObservationsSectionTitle';
import Relatives from "../common/Relatives";
import ContextAction from "../viewmodel/ContextAction";
import DGS from "../primitives/DynamicGlobalStyles";
import CHSNavigator from "../../utility/CHSNavigator";
import TypedTransition from "../../framework/routing/TypedTransition";
import IndividualAddRelativeView from "../individual/IndividualAddRelativeView";
import Colors from "../primitives/Colors";
import {Privilege, WorkItem, WorkList, WorkLists} from "avni-models";
import ObservationsSectionOptions from "../common/ObservationsSectionOptions";
import Separator from "../primitives/Separator";
import Distances from "../primitives/Distances";
import CustomConfirmDialog from "../common/CustomConfirmDialog";
import Icon from 'react-native-vector-icons/SimpleLineIcons';
import GenericDashboardView from "../program/GenericDashboardView";
import FormMappingService from "../../service/FormMappingService";
import PrivilegeService from "../../service/PrivilegeService";
import Members from "../groupSubject/Members";
import AddNewMemberView from "../groupSubject/AddNewMemberView";
import RemoveMemberView from "../groupSubject/RemoveMemberView";
import AttendanceSheetView from "../attendance/AttendanceSheetView";
import AttendanceTypeService from "../../service/AttendanceTypeService";
import {AvniAlert} from "../common/AvniAlert";
import _ from "lodash";
import {firebaseEvents, logEvent, logUserAction} from "../../utility/Analytics";
import SubjectDashboardGeneralTab from "./SubjectDashboardGeneralTab";
import SubjectProgramEligibilityWidget from "./SubjectProgramEligibilityWidget";
import CustomActivityIndicator from "../CustomActivityIndicator";
import GroupSubjectService from "../../service/GroupSubjectService";
import ConceptService from "../../service/ConceptService";
import {visibleObservations} from "../../utility/HiddenObservations";
import UserInfoService from "../../service/UserInfoService";
import AvniToast from "../common/AvniToast";
import {SubjectType} from "openchs-models";
import FormShareService from "../../service/FormShareService";
import FormShareActionSheetController from "../common/FormShareActionSheetController";
import ConsentSection from "../consent/ConsentSection";
import ConsentStatusBanner from "../consent/ConsentStatusBanner";
import {consentProfileProps} from "../consent/ConsentProfile";
import {refuseIfWithdrawn} from "../../service/consent/ConsentGuard";
import {dataEntryDisabled, registrationEditAction} from "../consent/RegistrationEditAction";
import {Names as SubjectDashboardActions} from "../../action/program/SubjectDashboardViewActions";
import {ConsentStatus} from "openchs-models";

class SubjectDashboardProfileTab extends AbstractComponent {
    static propTypes = {
        params: PropTypes.object.isRequired
    };

    constructor(props, context) {
        super(props, context, Reducers.reducerKeys.individualRegistrationDetails);
        this.formMappingService = context.getService(FormMappingService);
        this.privilegeService = context.getService(PrivilegeService);
    }

    // Deferred out of willMount: this dispatch runs the dashboard's entry work and blocks the JS
    // thread, which starved the navigation slide (avni-client#2054). Nothing deferred it at all
    // before. The base class runs it once the scene transition has painted and holds
    // renderLoading() until then. Same rules, same order, same result - only the timing changes.
    loadData() {
        const newEncounterCallback = (encounter) => {
            CHSNavigator.navigateToEncounterView(this, {
                individualUUID: this.props.params.individualUUID,
                encounter: encounter,
            });
        };
        this.dispatchAction(Actions.ON_LOAD, {individualUUID: this.props.params.individualUUID});
        this.dispatchAction(GeneralEncounterActions.ON_LOAD, {
            individualUUID: this.props.params.individualUUID,
            newEncounterCallback
        });
    }

    getRelativeActions() {
        return [new ContextAction(this.I18n.t('addRelative'), () => {
            CHSNavigator.navigateToAddRelativeView(this, this.state.individual,
                (source) => TypedTransition.from(source)
                    .resetStack([IndividualAddRelativeView], [
                        TypedTransition.createRoute(GenericDashboardView, {
                            individualUUID: this.state.individual.uuid,
                            message: this.I18n.t('newRelativeAddedMsg'),
                            tab: 1
                        })
                    ])
            )
        })];
    }

    addMemberActions() {
        const addMemberCriteria = `privilege.name = '${Privilege.privilegeName.addMember}' AND privilege.entityType = '${Privilege.privilegeEntityType.subject}'`;
        const allowedSubjectTypesForAddMember = this.privilegeService.allowedEntityTypeUUIDListForCriteria(addMemberCriteria, 'subjectTypeUuid');
        if (this.privilegeService.hasAllPrivileges() || _.includes(allowedSubjectTypesForAddMember, this.state.individual.subjectType.uuid)) {
            return [new ContextAction(this.I18n.t('addMember'), () => {
                const groupRoles = this.context.getService(GroupSubjectService).getGroupRoles(this.state.individual.subjectType)
                if (_.isEmpty(groupRoles))
                    CustomConfirmDialog.showAlert({
                        title: this.I18n.t("rolesNotConfigured"),
                        message: this.I18n.t("rolesNotConfiguredDescription"),
                        okLabel: this.I18n.t('ok'),
                        onOk: _.noop
                    });
                else
                    CHSNavigator.navigateToAddMemberView(this, this.state.individual)
            })];
        } else return []
    }

    // A membership changes both the group's data and the member's, so either one's withdrawal refuses it (#2288).
    membershipRefused(groupSubject) {
        const getService = (name) => this.context.getService(name);
        return refuseIfWithdrawn(groupSubject.groupSubject, getService) || refuseIfWithdrawn(groupSubject.memberSubject, getService);
    }

    onMemberEdit(groupSubject) {
        if (this.membershipRefused(groupSubject)) return;
        TypedTransition.from(this).with({groupSubject}).to(AddNewMemberView)
    }

    onMemberRemove(groupSubject) {
        if (this.membershipRefused(groupSubject)) return;
        TypedTransition.from(this).with({groupSubject}).to(RemoveMemberView);
    }

    alert(title, message, onYesPress) {
        CustomConfirmDialog.show({
            title,
            message,
            yesLabel: this.I18n.t('yes'),
            noLabel: this.I18n.t('no'),
            onYes: onYesPress,
            onNo: () => {
            }
        });
    }

    // Deleting a relative is allowed for a person who withdrew consent (#2288): it removes a link and records
    // nothing new about them.
    onRelativeDeletePress(individualRelative) {
        AvniAlert(this.I18n.t('deleteRelativeNoticeTitle'), this.I18n.t('deleteRelativeConfirmationMessage', {
            individualA: individualRelative.individual.name,
            individualB: individualRelative.relative.name
        }), () => {
            logUserAction('delete', 'individual_relative');
            this.dispatchAction(Actions.ON_DELETE_RELATIVE, {individualRelative: individualRelative});
        }, this.I18n, true)
    }

    editProfile() {
        logEvent(firebaseEvents.EDIT_SUBJECT);
        this.dispatchAction(Actions.ON_EDIT_START, {
            continueRegistrationEdit: () => {
                CHSNavigator.navigateToRegisterView(this, {
                    workLists: new WorkLists(
                        new WorkList(`${this.state.individual.subjectType.name} `,
                            [new WorkItem(General.randomUUID(), WorkItem.type.REGISTRATION,
                                {
                                    uuid: this.state.individual.uuid,
                                    subjectTypeName: this.state.individual.subjectType.name
                                })]))
                });
            }
        });
    }

    editSubjectByFEG(pageNumber) {
        logEvent(firebaseEvents.EDIT_SUBJECT);
        const canMoveToNextView = _.get(this.state.individual.validateRegistrationDate(), "success");
        this.dispatchAction(Actions.ON_EDIT_START, {
            continueRegistrationEdit: () => {
                CHSNavigator.navigateToRegisterView(this, {
                    workLists: new WorkLists(
                        new WorkList(`${this.state.individual.subjectType.name} `,
                            [new WorkItem(General.randomUUID(), WorkItem.type.REGISTRATION,
                                {
                                    uuid: this.state.individual.uuid,
                                    subjectTypeName: this.state.individual.subjectType.name,
                                })]))
                }, pageNumber, canMoveToNextView);
            }
        });
    }

    onSubjectSelection(individualUUID) {
        TypedTransition.from(this).resetStack([GenericDashboardView],
            [TypedTransition.createRoute(GenericDashboardView, {individualUUID, tab: 1}, true)])
    }

    renderRelatives() {
        return (
            <View style={{marginTop: 20}}>
                <View style={{paddingLeft: 10}}>
                    <ObservationsSectionTitle contextActions={this.getRelativeActions()}
                                              title={this.I18n.t('Relatives')}
                                              titleStyle={Styles.dashboardSubsectionTitleText}/>
                </View>
                <Relatives relatives={this.state.relatives}
                           style={{marginVertical: DGS.resizeHeight(8)}}
                           onRelativeSelection={(source, individual) => this.onSubjectSelection(individual.uuid)}
                           onRelativeDeletion={this.onRelativeDeletePress.bind(this)}/>
            </View>
        );
    }

    renderAttendance() {
        const subjectType = this.state.individual.subjectType;
        if (!subjectType.attendanceEnabled) return <View/>;

        const editSubjectCriteria = `privilege.name = '${Privilege.privilegeName.editSubject}' AND privilege.entityType = '${Privilege.privilegeEntityType.subject}'`;
        const allowedForEditSubject = this.privilegeService.allowedEntityTypeUUIDListForCriteria(editSubjectCriteria, 'subjectTypeUuid');
        const hasEditPrivilege = this.privilegeService.hasAllPrivileges()
            || _.includes(allowedForEditSubject, subjectType.uuid);
        if (!hasEditPrivilege) return <View/>;

        const attendanceTypes = this.getService(AttendanceTypeService).findActiveForSubjectType(subjectType.uuid);
        // Hide the entry point until at least one AttendanceType has been
        // configured for this subject type — otherwise the card leads to an
        // empty sheet with no marking action.
        if (_.isEmpty(attendanceTypes)) return <View/>;
        const navigateToAttendance = () =>
            TypedTransition.from(this).with({groupSubject: this.state.individual}).to(AttendanceSheetView, true);

        return (
            <View style={styles.container}>
                <TouchableOpacity onPress={navigateToAttendance} style={styles.attendanceCard}>
                    <View style={{flex: 1}}>
                        <Text style={Styles.cardTitle}>{this.I18n.t("attendance")}</Text>
                        <Text style={{fontSize: Styles.smallTextSize, color: Colors.SubheaderColor, marginTop: 4}}>
                            {this.I18n.t("attendanceCardCaption", {typeCount: attendanceTypes.length})}
                        </Text>
                    </View>
                    <Text style={{fontSize: Fonts.Medium, color: Colors.ActionButtonColor}}>
                        {this.I18n.t("attendanceCardCta")} →
                    </Text>
                </TouchableOpacity>
            </View>
        );
    }

    renderMembers() {
        const groupSubjects = this.state.groupSubjects;
        const applicableActions = [];
        const editMemberCriteria = `privilege.name = '${Privilege.privilegeName.editMember}' AND privilege.entityType = '${Privilege.privilegeEntityType.subject}'`;
        const removeMemberCriteria = `privilege.name = '${Privilege.privilegeName.removeMember}' AND privilege.entityType = '${Privilege.privilegeEntityType.subject}'`;
        const allowedSubjectTypesForEditMember = this.privilegeService.allowedEntityTypeUUIDListForCriteria(editMemberCriteria, 'subjectTypeUuid');
        const allowedSubjectTypesForRemoveMember = this.privilegeService.allowedEntityTypeUUIDListForCriteria(removeMemberCriteria, 'subjectTypeUuid');
        const editAllowed = this.checkPrivilege(allowedSubjectTypesForEditMember, applicableActions, {
            label: 'edit',
            fn: (groupSubject) => this.onMemberEdit(groupSubject)
        });
        const removeAllowed = this.checkPrivilege(allowedSubjectTypesForRemoveMember, applicableActions, {
            label: 'remove',
            color: Colors.CancelledVisitColor,
            fn: (groupSubject) => this.onMemberRemove(groupSubject)
        });
        const nonVoidedMembersGroupSubjects = _.filter(groupSubjects, (groupSubject) => !groupSubject.memberSubject.voided);
        return (
            <View style={styles.container}>
                <TouchableOpacity
                    onPress={() => this.dispatchAction(Actions.ON_TOGGLE, {keyName: 'expandMembers'})}>
                    <ObservationsSectionTitle contextActions={this.addMemberActions()}
                                              title={`${this.I18n.t('members')} (${nonVoidedMembersGroupSubjects.length})`}
                                              titleStyle={Styles.cardTitle}/>
                    <View style={{right: 2, position: 'absolute', alignSelf: 'center'}}>
                        {this.state.expandMembers === false ?
                            <Icon name={'arrow-down'} size={12}/> :
                            <Icon name={'arrow-up'} size={12}/>}
                    </View>
                </TouchableOpacity>
                <View style={{marginTop: 3}}>
                    {this.state.expandMembers === true && nonVoidedMembersGroupSubjects.length > 0 ?
                        <View style={styles.memberCard}>
                            <Members groupSubjects={nonVoidedMembersGroupSubjects}
                                     onMemberSelection={(memberSubjectUUID) => this.onSubjectSelection(memberSubjectUUID)}
                                     actions={applicableActions}
                                     editAllowed={editAllowed}
                                     removeAllowed={removeAllowed}/>
                        </View> : <View/>}
                </View>
            </View>
        );
    }


    checkPrivilege(allowedSubjectTypes, applicableActions, action) {
        if (this.privilegeService.hasAllPrivileges() || _.includes(allowedSubjectTypes, this.state.individual.subjectType.uuid)) {
            applicableActions.push(action);
            return true;
        }
        return false;
    }

    renderVoided() {
        return (
            <View>
                <Text style={{fontSize: Fonts.Large, color: Styles.redColor}}>
                    {this.I18n.t("thisIndividualHasBeenVoided")}
                </Text>
                <ObservationsSectionOptions
                    contextActions={[new ContextAction('unVoid', () => this.unVoidIndividual())]}/>
            </View>
        );
    }

    voidUnVoidAlert(title, message, setVoided) {
        CustomConfirmDialog.show({
            title: this.I18n.t(title),
            message: this.I18n.t(message),
            yesLabel: this.I18n.t('yes'),
            noLabel: this.I18n.t('no'),
            onYes: () => {
                this.dispatchAction(Actions.VOID_UN_VOID_INDIVIDUAL,
                    {
                        individualUUID: this.props.params.individualUUID,
                        setVoided: setVoided,
                        cb: () => {
                        }
                    },
                );
            },
            onNo: () => {
            }
        });
    }

    voidIndividual() {
        this.voidUnVoidAlert('voidIndividualConfirmationTitle', 'voidIndividualConfirmationMessage', true)
    }

    unVoidIndividual() {
        this.voidUnVoidAlert('unVoidIndividualConfirmationTitle', 'unVoidIndividualConfirmationMessage', false)
    }

    renderSelectionOptions(hasEditPrivilege, hasVoidPrivilege, hasSharePrivilege) {
        const form = this.formMappingService.findRegistrationForm(this.state.individual.subjectType);
        const requiredActions = [];
        if (hasVoidPrivilege)
            requiredActions.push(new ContextAction('void', () => this.voidIndividual(), Colors.ValidationError));
        if (hasEditPrivilege) {
            const editAction = registrationEditAction(this.state.individual, (name) => this.context.getService(name), () => this.editProfile());
            editAction.color = Colors.BrandPrimary;
            requiredActions.push(editAction);
        }
        if (hasSharePrivilege)
            requiredActions.push(new ContextAction('share', () => this._shareSheet && this._shareSheet.open()));
        return _.isEmpty(form) ? <View/> :
            <TouchableOpacity onPress={() => this.dispatchAction(Actions.ON_TOGGLE, {keyName: 'expand'})}>
                <ObservationsSectionOptions
                    contextActions={requiredActions}/>
            </TouchableOpacity>
    }

    renderProfile() {
        const formMappingService = this.getService(FormMappingService);
        const registrationForm = formMappingService.findRegistrationForm(this.state.individual.subjectType);
        const createdBy = this.getService(UserInfoService).getCreatedBy(this.state.individual, this.I18n);
        const createdByMessage = _.isEmpty(createdBy) ? "" : this.I18n.t("by", {user: createdBy});

        const editProfileCriteria = `privilege.name = '${Privilege.privilegeName.editSubject}' AND privilege.entityType = '${Privilege.privilegeEntityType.subject}' AND subjectTypeUuid = '${this.state.individual.subjectType.uuid}'`;
        const voidProfileCriteria = `privilege.name = '${Privilege.privilegeName.voidSubject}' AND privilege.entityType = '${Privilege.privilegeEntityType.subject}' AND subjectTypeUuid = '${this.state.individual.subjectType.uuid}'`;
        const shareSubjectCriteria = `privilege.name = '${Privilege.privilegeName.shareSubject}' AND privilege.entityType = '${Privilege.privilegeEntityType.subject}' AND subjectTypeUuid = '${this.state.individual.subjectType.uuid}'`;
        const hasEditPrivilege = this.privilegeService.hasActionPrivilegeForCriteria(editProfileCriteria, 'subjectTypeUuid');
        const hasVoidPrivilege = this.privilegeService.hasActionPrivilegeForCriteria(voidProfileCriteria, 'subjectTypeUuid');
        const hasSharePrivilege = this.privilegeService.hasActionPrivilegeForCriteria(shareSubjectCriteria, 'subjectTypeUuid');
        return registrationForm ? (<View>
            <TouchableOpacity onPress={() => this.dispatchAction(Actions.ON_TOGGLE, {keyName: 'expand'})}>
                <View style={{flexDirection: 'column', paddingRight: 20}}>
                    <View style={{flexDirection: 'row', alignItems: 'center'}}>
                        <Text style={{fontSize: Styles.smallerTextSize, color: Colors.TextSecondary}}>
                            {this.I18n.t("registration")}
                        </Text>
                        <View style={{flex: 1, alignItems: 'flex-end'}}>
                            <Text style={{fontSize: Styles.smallerTextSize, color: Colors.BrandPrimary}}>
                                {General.toDisplayDate(this.state.individual.registrationDate)}
                            </Text>
                        </View>
                    </View>
                    {!_.isEmpty(createdByMessage) &&
                    <Text style={{fontSize: Styles.smallTextSize, color: Colors.TextPrimaryDark, marginTop: 4}}>
                        {createdByMessage}
                    </Text>}
                </View>
                <View style={{right: 2, position: 'absolute', alignSelf: 'center'}}>
                    {this.state.expand === false ? <Icon name={'arrow-down'} size={12}/> :
                        <Icon name={'arrow-up'} size={12}/>}
                </View>
            </TouchableOpacity>
            <View style={{marginTop: 3}}>
                {this.state.expand === true ? <View style={{paddingHorizontal: 10}}>
                    <Observations form={registrationForm}
                                  observations={this.state.individual.observations}
                                  style={{marginVertical: 3}}
                                  quickFormEdit={hasEditPrivilege}
                                  quickFormEditDisabled={dataEntryDisabled(this.state.individual, (name) => this.context.getService(name))}
                                  onFormElementGroupEdit={(pageNumber) => this.editSubjectByFEG(pageNumber)}
                    />
                </View> : <View/>}
                {this.renderSelectionOptions(hasEditPrivilege, hasVoidPrivilege, hasSharePrivilege)}
            </View>
        </View>) : (<View style={{flexDirection: 'column'}}>
            <View style={{flexDirection: 'row', alignItems: 'center'}}>
                <Text style={{fontSize: Styles.smallerTextSize, color: Colors.TextSecondary}}>
                    {this.I18n.t("registration")}
                </Text>
                <View style={{flex: 1, alignItems: 'flex-end'}}>
                    <Text style={{fontSize: Styles.smallerTextSize, color: Colors.BrandPrimary}}>
                        {General.toDisplayDate(this.state.individual.registrationDate)}
                    </Text>
                </View>
            </View>
            {!_.isEmpty(createdByMessage) &&
            <Text style={{fontSize: Styles.smallTextSize, color: Colors.TextPrimaryDark, marginTop: 4}}>
                {createdByMessage}
            </Text>}
        </View>);
    }

    renderProfileOrVoided(individual) {
        if (individual.subjectType.getSetting(SubjectType.settingKeys.displayRegistrationDetails) !== false) {
            return <View>
                <Text style={Styles.dashboardSubsectionTitleText}>
                    {this.I18n.t("registrationInformation")}
                </Text>
                <View style={[styles.container, this.state.expand && {backgroundColor: Colors.BrandLight}]}>
                    {individual.voided ? this.renderVoided() : this.renderProfile()}
                </View>
            </View>
        }
    }

    // The Consent section (#2286), only on a subject type with consent on.
    renderConsent(consent) {
        if (consent.statusResult.status === ConsentStatus.statuses.NotApplicable) return null;
        return (
            <View style={styles.container}>
                <ConsentSection {...consent.section} I18n={this.I18n}
                                openRequest={this.props.params.openConsentRequest}
                                onOpened={() => this.dispatchAction(SubjectDashboardActions.ON_CONSENT_OPENED)}/>
            </View>
        );
    }

    renderSummary() {
        return <View>
            <View>
                <Text style={Styles.dashboardSubsectionTitleText}>{this.I18n.t('subjectSummary')}</Text>
            </View>

            <View style={{
                padding: 16,
                backgroundColor: Styles.greyBackground,
                marginVertical: 16,
                borderWidth: 2,
                borderColor: Styles.greyBackground,
                borderRadius: 10
            }}>
                <Observations observations={_.defaultTo(this.state.subjectSummary, [])}
                              style={{marginVertical: DGS.resizeHeight(8)}}/>
            </View>
        </View>
    }

    // Localized loader, not the base class's full-area one: these tabs render inside a dashboard the
    // user is already looking at, so blanking the whole area to white would be a bigger visual change
    // than the wait it covers. Keeps the tab's own container and background so nothing shifts when the
    // content arrives. (avni-client#2054)
    renderLoading() {
        return (
            <View style={{backgroundColor: Colors.WhiteContentBackground, marginTop: 10}}>
                <View style={{minHeight: 120, justifyContent: 'center', alignItems: 'center'}}>
                    <ActivityIndicator size="small"/>
                </View>
            </View>
        );
    }

    renderLoaded() {
        General.logDebug(this.viewName(), 'render');
        const displayGeneralEncounterInfo = this.props.params.displayGeneralInfoInProfileTab;
        const {individual, editFormRuleResponse, isRelationshipTypePresent, displayIndicator, subjectProgramEligibilityStatuses} = this.state;
        const relativesFeatureToggle = individual.isPerson() && isRelationshipTypePresent;
        const groupSubjectToggle = individual.subjectType.isGroup();
        const consent = consentProfileProps(this, individual, this.props.params.consent);
        return (
            <View style={{backgroundColor: Colors.GreyContentBackground, marginTop: 10}}>
                <View style={{marginHorizontal: 15}}>
                    <ConsentStatusBanner message={consent.banner}/>
                    <CustomActivityIndicator loading={displayIndicator}/>
                    <SubjectProgramEligibilityWidget
                        subject={individual}
                        subjectProgramEligibilityStatuses={subjectProgramEligibilityStatuses}
                        onSubjectProgramEligibilityPress={(subjectProgramEligibilityStatuses) => this.dispatchAsyncAction(Actions.ON_SUBJECT_PROGRAM_ELIGIBILITY_CHECK, {subjectProgramEligibilityStatuses})}
                        onManualProgramEligibilityPress={_.noop}
                        onDisplayIndicatorToggle={(display) => this.dispatchAction(Actions.ON_DISPLAY_INDICATOR_TOGGLE, {display})}
                    />
                    {!_.isEmpty(visibleObservations(this.state.subjectSummary, this.getService(ConceptService))) && this.renderSummary()}
                    {this.renderProfileOrVoided(individual)}
                    {this.renderConsent(consent)}
                    {relativesFeatureToggle ? this.renderRelatives() : <View/>}
                    {groupSubjectToggle ? this.renderAttendance() : <View/>}
                    {groupSubjectToggle ? this.renderMembers() : <View/>}
                </View>
                {displayGeneralEncounterInfo && <SubjectDashboardGeneralTab {...this.props}/>}
                <Separator height={110} backgroundColor={Colors.GreyContentBackground}/>
                {editFormRuleResponse.isDisallowed() &&
                    <AvniToast message={this.I18n.t(editFormRuleResponse.getMessage())} onAutoClose={() => this.dispatchAction(Actions.ON_EDIT_ERROR_SHOWN)}/>}
                <FormShareActionSheetController
                    ref={r => this._shareSheet = r}
                    onSharePdf={() => this.getService(FormShareService).shareSubjectForm(this.state.individual, "pdf")}
                    onShareText={() => this.getService(FormShareService).shareSubjectForm(this.state.individual, "text")}
                />
            </View>
        );
    }
}

export default SubjectDashboardProfileTab;


const styles = StyleSheet.create({
    container: {
        // Card-internal content inset - fixed, independent of the outer edge-margin constant.
        // Matches PreviousEncounters.js's equivalent card style for the same reasoning.
        padding: 16,
        backgroundColor: Colors.WhiteContentBackground,
        marginVertical: 8,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: Colors.BorderDefault,
    },
    memberCard: {
        marginTop: 5,
        marginHorizontal: 6,
        paddingVertical: 10,
        borderBottomLeftRadius: 1.5,
        borderBottomRightRadius: 1.5,
        borderTopLeftRadius: 1.5,
        borderTopRightRadius: 1.5,
        shadowOffset: {width: 10, height: 10},
        shadowColor: Styles.greyBackground,
        shadowOpacity: 1,
        elevation: 1,
    },
    attendanceCard: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 14,
        paddingHorizontal: 4,
    }
});
