import {ActivityIndicator, ScrollView, TouchableOpacity, View} from "react-native";
import PropTypes from 'prop-types';
import React from "react";
import AbstractComponent from "../../framework/view/AbstractComponent";
import Reducers from "../../reducer";
import {ProgramEnrolmentDashboardActionsNames as Actions} from "../../action/program/ProgramEnrolmentDashboardActions";
import Observations from "../common/Observations";
import {Text} from "native-base";
import ProgramList from "./ProgramList";
import moment from "moment";
import PreviousEncounters from "../common/PreviousEncounters";
import Colors from "../primitives/Colors";
import DGS from "../primitives/DynamicGlobalStyles";
import CHSNavigator from "../../utility/CHSNavigator";
import ContextAction from "../viewmodel/ContextAction";
import Fonts from '../primitives/Fonts';
import General from "../../utility/General";
import ProgramActionsView from './ProgramActionsView';
import Styles from "../primitives/Styles";
import FormMappingService from "../../service/FormMappingService";
import PrivilegeService from "../../service/PrivilegeService";
import {Form, Privilege} from 'avni-models';
import _ from "lodash";
import Distances from "../primitives/Distances";
import ObservationsSectionOptions from "../common/ObservationsSectionOptions";
import CustomConfirmDialog from "../common/CustomConfirmDialog";
import Icon from 'react-native-vector-icons/SimpleLineIcons'
import UserInfoService from "../../service/UserInfoService";
import AvniToast from "../common/AvniToast";
import {SubjectType} from "openchs-models";
import ProgramEnrolmentService from "../../service/ProgramEnrolmentService";
import FormShareService from "../../service/FormShareService";
import FormShareActionSheetController from "../common/FormShareActionSheetController";
import {refuseIfWithdrawn} from "../../service/consent/ConsentGuard";

class SubjectDashboardProgramsTab extends AbstractComponent {
    static propTypes = {
        enrolmentUUID: PropTypes.string,
        individualUUID: PropTypes.string.isRequired,
        backFunction: PropTypes.func
    };

    constructor(props, context) {
        super(props, context, Reducers.reducerKeys.programEnrolmentDashboard);
        this.getForm = this.getForm.bind(this);
        this.getExitForm = this.getExitForm.bind(this);
        this.privilegeService = context.getService(PrivilegeService);
    }

    // Deferred out of willMount so the subject card and Enrol in Program above stay on screen while this
    // section loads, rather than the whole dashboard waiting. The base class holds renderLoading() until
    // this returns. (avni-client#2054)
    loadData() {
        this.dispatchAction(Actions.ON_LANDING, this.props);
    }

    onViewDidMount() {
        // Wait for the scene transition to have PAINTED, not just for InteractionManager to settle -
        // the latter fires before the slide's final commit, and ON_LOAD blocks for seconds on a large
        // database (~2.5s measured on the JSCS realm).
        this.runAfterSceneTransition(() => {
            if (this._isUnmounted) return;
            this.dispatchOnLoad();
        });
    }

    // A throwing rule/privilege eval must not strand the tab on the loader — fall through to render
    // whatever ON_LANDING produced, via _loadFailed in isDataLoaded() below. ON_LANDING is dispatched
    // from loadData(), which the base class already wraps in its own try/catch (#1892 + #2054).
    // didFocus() is kept as inherited but does not fire on this component: Router.didFocus() only
    // calls route-mapped elements, and this tab is rendered as a child of SubjectDashboardView.
    safeDispatch(actionName) {
        try {
            this.dispatchAction(actionName, this.props);
        } catch (e) {
            General.logError(this.viewName(), e);
            this._loadFailed = true;
            if (!this._isUnmounted) this.forceUpdate();
        }
    }

    dispatchOnLoad() {
        this.safeDispatch(Actions.ON_LOAD);
    }

    componentWillReceiveProps() {
        if (this.state.possibleExternalStateChange) {
            this.dispatchOnLoad();
        }
    }

    didFocus() {
        super.didFocus();
        this.safeDispatch(Actions.ON_FOCUS);
    }

    editEnrolment(pageNumber) {
        this.dispatchAction(Actions.ON_EDIT_ENROLMENT, {
            continueEnrolmentEdit: (enrolment, workLists) => CHSNavigator.navigateToProgramEnrolmentView(this, enrolment, workLists, true, pageNumber)
        });
    }

    editExit(pageNumber) {
        this.dispatchAction(Actions.ON_EDIT_ENROLMENT_EXIT, {
            continueEditExit: (enrolment, workLists) => CHSNavigator.navigateToExitProgram(this, enrolment, workLists, true, pageNumber)
        });
    }

    exitProgram() {
        this.dispatchAction(Actions.ON_EXIT_ENROLMENT, {
            cb: (enrolment, workLists) => CHSNavigator.navigateToExitProgram(this, enrolment, workLists)
        });
    }

    enrolmentSelect(enrolmentUUID) {
        this.dispatchAction(Actions.ON_ENROLMENT_CHANGE, {enrolmentUUID: enrolmentUUID});
    }

    deleteDraft(programEncounterUUID) {
        this.dispatchAction(Actions.DELETE_DRAFT, {programEncounterUUID});
    }

    renderDraftVisits() {
        const drafts = this.state.draftUnScheduledProgramEncounters;
        const programEnrolment = this.state.enrolment;
        return (<PreviousEncounters encounters={drafts}
                                    allowedEncounterTypeUuidsForCancelVisit={[]}
                                    allowedEncounterTypeUuidsForPerformVisit={[]}
                                    formType={Form.formTypes.ProgramEncounter}
                                    style={{marginBottom: 21}}
                                    showPartial={false}
                                    showCount={this.state.showCount}
                                    title={this.I18n.t('drafts')}
                                    emptyTitle={this.I18n.t('noDrafts')}
                                    expandCollapseView={true}
                                    onToggleAction={Actions.ON_TOGGLE_DRAFT}
                                    containsDrafts={true}
                                    deleteDraft={(programEncounterUUID) => this.deleteDraft(programEncounterUUID)}
                                    hideIfEmpty={true}
                                    subjectInfo={`${programEnrolment.individual.name}, ${programEnrolment.program.displayName}`}
        />);
    }

    getHeaderMessage(enrolment) {
        return (
            <View>
                {!_.isNil(this.state.enrolment.programExitDateTime) &&
                    <Text>{`${this.I18n.t("exitedOn")} ${moment(enrolment.programExitDateTime).format("DD-MM-YYYY")}`}</Text>}
                <Text>{`${this.I18n.t("programName")} ${this.I18n.t(_.get(enrolment, 'program.displayName'))}`}</Text>
            </View>
        )
    }

    getExitHeaderMessage(enrolment) {
        return `${this.I18n.t("exitedOn")} ${moment(enrolment.programExitDateTime).format("DD-MM-YYYY")}`;
    }

    getForm() {
        const formMappingService = this.context.getService(FormMappingService);
        return formMappingService.findFormForProgramEnrolment(this.state.enrolment.program, this.state.enrolment.individual.subjectType);
    }

    getExitForm() {
        const formMappingService = this.context.getService(FormMappingService);
        return formMappingService.findFormForProgramExit(this.state.enrolment.program, this.state.enrolment.individual.subjectType);
    }

    getEnrolmentContextActions(isExit, hasEditPrivilege, hasSharePrivilege) {
        const actions = hasEditPrivilege ?
            [new ContextAction('edit', () => isExit ? this.editExit() : this.editEnrolment())] : [];
        if (hasSharePrivilege)
            actions.push(new ContextAction('share', () => this._shareSheet && this._shareSheet.open(isExit)));
        return actions;
    }

    _shareEnrolmentAs(format, isExit) {
        this.getService(FormShareService).shareEnrolmentForm(this.state.enrolment, {isExit: !!isExit}, format);
    }

    joinProgram() {
        // Undoing an exit saves at once, with no form, so it is refused here for a person who withdrew consent (#2288).
        if (refuseIfWithdrawn(this.state.enrolment, (name) => this.context.getService(name))) return;
        const isAlreadyEnrolledInSameProgram = _.includes(this.context.getService(ProgramEnrolmentService).getAllNonExitedEnrolmentsForSubject(this.state.enrolment.individual.uuid).map(enr => enr.program.uuid), this.state.enrolment.program.uuid);
        const areMultipleEnrolmentsAllowedForProgram = this.state.enrolment.program.allowMultipleEnrolments;
        if (isAlreadyEnrolledInSameProgram && !areMultipleEnrolmentsAllowedForProgram) {
            CustomConfirmDialog.showAlert({
                title: this.I18n.t('undoExitProgramTitle'),
                message: this.I18n.t('alreadyEnrolledInProgram', {programName: this.I18n.t(this.state.enrolment.program.displayName)}),
                okLabel: this.I18n.t('ok'),
                onOk: _.noop
            });
        } else {
            CustomConfirmDialog.show({
                title: this.I18n.t('undoExitProgramTitle'),
                message: this.I18n.t('undoExitProgramConfirmationMessage'),
                yesLabel: this.I18n.t('yes'),
                noLabel: this.I18n.t('no'),
                onYes: () => {
                    this.dispatchAction(Actions.ON_PROGRAM_REJOIN);
                    CHSNavigator.navigateToBeneficiaryDashboard(this, this.props);
                },
                onNo: _.noop
            });
        }
    }

    getPrimaryEnrolmentContextAction(hasExitPrivilege) {
        if (!this.state.hideExit && hasExitPrivilege) {
            return _.isNil(this.state.enrolment.programExitDateTime) ?
                new ContextAction('exitProgram', () => this.exitProgram()) :
                new ContextAction('undoExit', () => this.joinProgram());
        }
    }

    enrolments() {
        const nonVoidedEnrolments = this.state.enrolment.individual.nonVoidedEnrolments();
        return _.isEmpty(nonVoidedEnrolments) ? [] : nonVoidedEnrolments;
    }

    renderPlannedVisits(allowedEncounterTypeUuids) {
        if (this.state.enrolment.individual.subjectType.getSetting(SubjectType.settingKeys.displayPlannedEncounters) !== false) {
            const cancelEncounterCriteria = `privilege.name = '${Privilege.privilegeName.cancelVisit}' AND privilege.entityType = '${Privilege.privilegeEntityType.encounter}' AND subjectTypeUuid = '${this.state.enrolment.individual.subjectType.uuid}' AND programUuid = '${this.state.enrolment.program.uuid}'`;
            const allowedEncounterTypeUuidsForCancelVisit = this.privilegeService.allowedEntityTypeUUIDListForCriteria(cancelEncounterCriteria, 'programEncounterTypeUuid');
            const programEnrolment = this.state.enrolment;
            const scheduledEncounters = _.filter(programEnrolment.nonVoidedEncounters(), (encounter) => !encounter.encounterDateTime && !encounter.cancelDateTime);
            return (<PreviousEncounters encounters={scheduledEncounters}
                                        allowedEncounterTypeUuidsForCancelVisit={allowedEncounterTypeUuidsForCancelVisit}
                                        allowedEncounterTypeUuidsForPerformVisit={allowedEncounterTypeUuids}
                                        formType={Form.formTypes.ProgramEncounter}
                                        showCount={this.state.showCount}
                                        showPartial={false}
                                        title={this.I18n.t('visitsPlanned')}
                                        emptyTitle={this.I18n.t('noPlannedEncounters')}
                                        subjectInfo={`${programEnrolment.individual.name}, ${programEnrolment.program.displayName}`}
                                        expandCollapseView={false}
            />);
        }
    }

    renderCompletedVisits() {
        const programEnrolment = this.state.enrolment;
        const actualEncounters = this.state.completedEncounters;
        const visitEditCriteria = `privilege.name = '${Privilege.privilegeName.editVisit}' AND privilege.entityType = '${Privilege.privilegeEntityType.encounter}' AND programUuid = '${this.state.enrolment.program.uuid}' AND subjectTypeUuid = '${this.state.enrolment.individual.subjectType.uuid}'`;
        const visitShareCriteria = `privilege.name = '${Privilege.privilegeName.shareEncounter}' AND privilege.entityType = '${Privilege.privilegeEntityType.encounter}' AND programUuid = '${this.state.enrolment.program.uuid}' AND subjectTypeUuid = '${this.state.enrolment.individual.subjectType.uuid}'`;
        const allowedEncounterTypeUuidsForEditVisit = this.privilegeService.allowedEntityTypeUUIDListForCriteria(visitEditCriteria, 'programEncounterTypeUuid');
        const allowedEncounterTypeUuidsForShareEncounter = this.privilegeService.allowedEntityTypeUUIDListForCriteria(visitShareCriteria, 'programEncounterTypeUuid');
        return (<PreviousEncounters encounters={actualEncounters}
                                    allowedEncounterTypeUuidsForEditVisit={allowedEncounterTypeUuidsForEditVisit}
                                    allowedEncounterTypeUuidsForShareEncounter={allowedEncounterTypeUuidsForShareEncounter}
                                    formType={Form.formTypes.ProgramEncounter}
                                    cancelFormType={Form.formTypes.ProgramEncounterCancellation}
                                    showCount={this.state.showCount}
                                    showPartial={true}
                                    title={this.I18n.t('visitsCompleted')}
                                    emptyTitle={this.I18n.t('noCompletedEncounters')}
                                    expandCollapseView={true}
                                    onToggleAction={Actions.ON_ENCOUNTER_TOGGLE}
                                    subjectInfo={`${programEnrolment.individual.name}, ${programEnrolment.program.displayName}`}
                                    onEditEncounterActionName={Actions.ON_EDIT_PROGRAM_ENCOUNTER}
        />);
    }

    renderExitObservations() {
        const editPrivilegeCriteria = `privilege.name = '${Privilege.privilegeName.editEnrolmentDetails}' AND privilege.entityType = '${Privilege.privilegeEntityType.enrolment}' AND subjectTypeUuid = '${this.state.enrolment.individual.subjectType.uuid}' AND programUuid = '${this.state.enrolment.program.uuid}'`;
        const sharePrivilegeCriteria = `privilege.name = '${Privilege.privilegeName.shareEnrolment}' AND privilege.entityType = '${Privilege.privilegeEntityType.enrolment}' AND subjectTypeUuid = '${this.state.enrolment.individual.subjectType.uuid}' AND programUuid = '${this.state.enrolment.program.uuid}'`;
        const hasEditPrivilege = this.privilegeService.hasActionPrivilegeForCriteria(editPrivilegeCriteria, 'programUuid');
        const hasSharePrivilege = this.privilegeService.hasActionPrivilegeForCriteria(sharePrivilegeCriteria, 'programUuid');
        const enrolmentIsActive = this.state.enrolment.isActive;
        return enrolmentIsActive ? (<View/>) :
            (<View style={{
                padding: Distances.ScaledContentDistanceFromEdge,
                margin: 4,
                backgroundColor: Styles.greyBackground,
                marginVertical: 16,
                borderRadius: 10
            }}>
                <Text style={[Fonts.MediumBold]}>{this.getExitHeaderMessage(this.state.enrolment)}</Text>
                <Observations form={this.getExitForm()}
                              observations={_.defaultTo(this.state.enrolment.programExitObservations, [])}
                              style={{marginVertical: DGS.resizeHeight(8)}}
                              quickFormEdit={hasEditPrivilege}
                              onFormElementGroupEdit={(pageNumber) => this.editExit(pageNumber)}
                />
                <ObservationsSectionOptions contextActions={this.getEnrolmentContextActions(true, hasEditPrivilege, hasSharePrivilege)}/>
            </View>);
    }

    renderSummary() {
        return <View style={{
            marginVertical: 16,
            borderRadius: 10
        }}>
            <Text style={[Styles.dashboardSubsectionTitleText, {paddingLeft: 10}]}>{this.I18n.t('summary')}</Text>
            <View style={{backgroundColor: Styles.greyBackground, paddingVertical: 5, paddingHorizontal: 7}}>
                {this.getHeaderMessage(this.state.enrolment)}
            </View>
            <View style={{backgroundColor: Styles.greyBackground, paddingHorizontal: 7}}>
                <Observations observations={_.defaultTo(this.state.enrolmentSummary, [])}
                              style={{marginVertical: DGS.resizeHeight(8)}}/>
            </View>
        </View>
    }

    renderEnrolmentDetails() {
        const {enrolment} = this.state;

        const exitPrivilegeCriteria = `privilege.name = '${Privilege.privilegeName.exitEnrolment}' AND privilege.entityType = '${Privilege.privilegeEntityType.enrolment}' AND subjectTypeUuid = '${this.state.enrolment.individual.subjectType.uuid}' AND programUuid = '${enrolment.program.uuid}'`;
        const editPrivilegeCriteria = `privilege.name = '${Privilege.privilegeName.editEnrolmentDetails}' AND privilege.entityType = '${Privilege.privilegeEntityType.enrolment}' AND subjectTypeUuid = '${this.state.enrolment.individual.subjectType.uuid}' AND programUuid = '${enrolment.program.uuid}'`;
        const sharePrivilegeCriteria = `privilege.name = '${Privilege.privilegeName.shareEnrolment}' AND privilege.entityType = '${Privilege.privilegeEntityType.enrolment}' AND subjectTypeUuid = '${this.state.enrolment.individual.subjectType.uuid}' AND programUuid = '${enrolment.program.uuid}'`;
        const hasExitPrivilege = this.privilegeService.hasActionPrivilegeForCriteria(exitPrivilegeCriteria, 'programUuid');
        const hasEditPrivilege = this.privilegeService.hasActionPrivilegeForCriteria(editPrivilegeCriteria, 'programUuid');
        const hasSharePrivilege = this.privilegeService.hasActionPrivilegeForCriteria(sharePrivilegeCriteria, 'programUuid');

        const createdBy = this.getService(UserInfoService).getCreatedBy(enrolment, this.I18n);
        const createdByMessage = _.isEmpty(createdBy) ? "" : this.I18n.t("by", {user: createdBy});

        return (<View style={{marginTop: 10}}>
            {/* No paddingLeft override here - PreviousEncounters.js's "Visits Planned"/"Completed
                Visits" headers use Styles.dashboardSubsectionTitleText as-is, so this needs to
                match rather than add its own indent, to line up with them vertically. */}
            <Text style={Styles.dashboardSubsectionTitleText}>{this.I18n.t('enrolmentDetails')}</Text>

            {/* Matches PreviousEncounters.js's card styling (Visits Planned/Completed Visits) -
                white background, bordered, same vertical-only margin so all three sections line
                up flush against the screen's own left/right inset instead of adding their own. */}
            <View style={{
                padding: 16,
                marginVertical: 8,
                backgroundColor: Colors.WhiteContentBackground,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: Colors.BorderDefault
            }}>
                <TouchableOpacity onPress={() => this.dispatchAction(Actions.ON_ENROLMENT_TOGGLE)}>

                    <View style={{flexDirection: 'column'}}>
                        <Text style={{fontSize: Fonts.Normal}}>{`${this.I18n.t(_.get(enrolment, 'program.displayName'))}`}</Text>
                        <View style={{flexDirection: 'row', alignItems: 'center'}}>
                            <Text style={{fontSize: Fonts.Small, color: Colors.SecondaryText}}>{this.I18n.t("enrolledOn")}</Text>
                            <Text style={{fontSize: Fonts.Small, color: Colors.BrandPrimary, marginLeft: 4}}>{General.toDisplayDate(enrolment.enrolmentDateTime)}</Text>
                        </View>
                        {!_.isEmpty(createdByMessage) &&
                        <Text style={{fontSize: Fonts.Small, color: Colors.SecondaryText}}>{createdByMessage}</Text>}
                    </View>
                    <View style={{right: 2, position: 'absolute', alignSelf: 'center'}}>
                        {this.state.expandEnrolmentInfo === false ?
                            <Icon name={'arrow-down'} size={12}/> :
                            <Icon name={'arrow-up'} size={12}/>}
                    </View>
                </TouchableOpacity>
                {this.state.expandEnrolmentInfo === true ?
                    <View>
                        <Observations form={this.getForm()}
                                      observations={this.state.enrolment.observations}
                                      style={{marginVertical: DGS.resizeHeight(8)}}
                                      quickFormEdit={hasEditPrivilege}
                                      onFormElementGroupEdit={(pageNumber) => this.editEnrolment(pageNumber)}
                        />
                    </View> : <View/>}
                <TouchableOpacity onPress={() => this.dispatchAction(Actions.ON_ENROLMENT_TOGGLE)}>
                    <View style={{paddingTop: 20}}>
                        <ObservationsSectionOptions
                            contextActions={this.getEnrolmentContextActions(false, hasEditPrivilege, hasSharePrivilege)}
                            primaryAction={this.getPrimaryEnrolmentContextAction(hasExitPrivilege)}/>
                    </View>
                </TouchableOpacity>
                {this.state.editFormRuleResponse.isDisallowed() &&
                    <AvniToast message={this.I18n.t(this.state.editFormRuleResponse.getMessage())}
                               onAutoClose={() => this.dispatchAction(Actions.ON_EDIT_ERROR_SHOWN)}/>}
            </View></View>);
    }

    // The base gate alone is not enough here. super.isDataLoaded() flips as soon as loadData()
    // (ON_LANDING) returns, but onLanding() deliberately zeroes the visits, summary and buttons — the
    // slice is shared across subjects, so without that clear the next subject renders the previous
    // one's data. Rendering between ON_LANDING and ON_LOAD would therefore paint a fully built but
    // empty Programs section for as long as ON_LOAD takes (~2.5s on the JSCS database) and then pop,
    // and would run every privilege query twice. state.loaded is set by ON_LOAD (#1892).
    // This holds only this tab's own 160px loader below the subject card, not the whole dashboard, so
    // it does not reinstate the wait #2054 removed. _loadFailed is the escape: a throwing ON_LOAD
    // caught by safeDispatch renders whatever ON_LANDING produced rather than sticking on the loader.
    isDataLoaded() {
        return super.isDataLoaded() && (this.state.loaded === true || this._loadFailed === true);
    }

    // Localized loader: this section sits below the subject card, which is already on screen. Keeps the
    // same container so nothing shifts when the content arrives.
    renderLoading() {
        return (
            <View style={{backgroundColor: Colors.WhiteContentBackground}}>
                <View style={{minHeight: 160, justifyContent: 'center', alignItems: 'center'}}>
                    <ActivityIndicator size="small"/>
                </View>
            </View>
        );
    }

    renderLoaded() {
        General.logDebug(this.viewName(), 'render');
        let enrolments = _.reverse(_.sortBy(this.enrolments(), (enrolment) => enrolment.enrolmentDateTime));
        const dashboardButtons = this.state.dashboardButtons || [];
        const performVisitCriteria = this.state.enrolment.program && `privilege.name = '${Privilege.privilegeName.performVisit}' AND privilege.entityType = '${Privilege.privilegeEntityType.encounter}' AND subjectTypeUuid = '${this.state.enrolment.individual.subjectType.uuid}' AND programUuid = '${this.state.enrolment.program.uuid}'` || '';
        const allowedEncounterTypeUuids = this.privilegeService.allowedEntityTypeUUIDListForCriteria(performVisitCriteria, 'programEncounterTypeUuid');
        return (
            <View style={{backgroundColor: Colors.GreyContentBackground}}>
                <View style={{backgroundColor: Styles.WhiteContentBackground}}>
                </View>
                <ScrollView style={{
                    flexDirection: 'column',
                    borderRadius: 5,
                    marginHorizontal: 16,
                    backgroundColor: Colors.GreyContentBackground
                }}>
                    <View style={{backgroundColor: Styles.whiteColor, borderRadius: 10, paddingBottom: 10}}>
                        {this.state.enrolment.individual.voided &&
                            <Text style={{
                                fontSize: Fonts.Large,
                                color: Styles.redColor
                            }}>{this.I18n.t("thisIndividualHasBeenVoided")}</Text>
                        }
                        <Text
                            style={[Styles.dashboardSubsectionTitleText, {paddingLeft: 10}]}>{this.I18n.t('programList')}</Text>
                        <View style={{
                            flex: 2,
                            flexDirection: 'row',
                            justifyContent: 'space-between',
                            alignItems: 'stretch',
                            borderRadius: 10,
                            paddingHorizontal: 10
                        }}>
                            <View style={{justifyContent: 'flex-start', flex: 1}}>
                                <ProgramList enrolments={enrolments}
                                             selectedEnrolment={this.state.enrolment}
                                             onProgramSelect={(enrolment) => this.enrolmentSelect(enrolment.uuid)}/>
                            </View>
                            <ProgramActionsView programDashboardButtons={dashboardButtons}
                                                enrolment={this.state.enrolment}
                                                onOpenChecklist={() => this.openChecklist()}
                                                allowedEncounterTypeUuids={allowedEncounterTypeUuids}
                            />
                        </View>
                    </View>
                    {enrolments.length > 0 ? (
                        <View>
                            {this.renderSummary()}
                            {this.renderExitObservations()}
                            {this.renderDraftVisits()}
                            {this.renderPlannedVisits(allowedEncounterTypeUuids)}
                            {this.renderEnrolmentDetails()}
                            {this.renderCompletedVisits()}
                        </View>
                    ) : (
                        <View/>
                    )}
                </ScrollView>
                <FormShareActionSheetController
                    ref={r => this._shareSheet = r}
                    onSharePdf={(isExit) => this._shareEnrolmentAs("pdf", isExit)}
                    onShareText={(isExit) => this._shareEnrolmentAs("text", isExit)}
                />
            </View>
        );
    }
}

export default SubjectDashboardProgramsTab;
