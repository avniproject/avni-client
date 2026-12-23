import Path from "../../framework/routing/Path";
import AbstractComponent from "../../framework/view/AbstractComponent";
import PropTypes from "prop-types";
import React from "react";
import General from "../../utility/General";
import CHSContent from "../common/CHSContent";
import AppHeader from "../common/AppHeader";
import {StyleSheet, Text, View} from "react-native";
import Distances from "../primitives/Distances";
import Observations from "../common/Observations";
import CHSContainer from "../common/CHSContainer";
import Colors from "../primitives/Colors";
import Styles from "../primitives/Styles";
import CHSNavigator from "../../utility/CHSNavigator";
import {
    ChecklistItem,
    Encounter,
    Individual,
    ProgramEncounter,
    ProgramEnrolment,
    WorkItem,
    WorkList,
    WorkLists,
} from 'avni-models';
import Reducers from "../../reducer";
import {ApprovalActionNames as Actions} from "../../action/approval/ApprovalActions";
import {ApprovalButton} from "./ApprovalButton";
import ApprovalFormView from "./ApprovalFormView";
import TypedTransition from "../../framework/routing/TypedTransition";
import {ApprovalStatus} from 'avni-models';
import {ApprovalDialog} from "./ApprovalDialog";
import {DecisionMessage} from "./DecisionMessage";
import _ from 'lodash';
import Fonts from "../primitives/Fonts";
import FormMappingService from "../../service/FormMappingService";
import {ScrollView} from "native-base";
import UserInfoService from "../../service/UserInfoService";
import {refuseIfWithdrawn} from "../../service/consent/ConsentGuard";

@Path('/approvalDetailsView')
class ApprovalDetailsView extends AbstractComponent {
    static propTypes = {
        entity: PropTypes.object.isRequired
    };

    constructor(props, context) {
        super(props, context, Reducers.reducerKeys.approval);
        this.scrollRef = React.createRef();
    }

    viewName() {
        return 'ApprovalDetailsView';
    }

    UNSAFE_componentWillMount() {
        this.dispatchAction(Actions.ON_LOAD,{entity: this.props.entity, schema: this.props.entity.getSchemaName()});
        super.UNSAFE_componentWillMount();
    }

    renderDetails(entity) {
        const onDetailPress = () => CHSNavigator.navigateToIndividualRegistrationDetails(this, entity.individual.uuid, this.goBack.bind(this));
        return (
            <View style={styles.headerContainer}>
                <Text style={styles.headerTextStyle}>{entity.individual.nameString}</Text>
                <ApprovalButton
                    name={this.I18n.t('viewDetails')}
                    textColor={Colors.DarkPrimaryColor}
                    buttonColor={Colors.cardBackgroundColor}
                    onPress={onDetailPress}
                />
            </View>
        )
    }

    renderEntityDate(entity, I18n) {
        const createdBy = this.getService(UserInfoService).getCreatedBy(entity, this.I18n);
        const createdByMessage = _.isNil(createdBy) ? "" : I18n.t("by", {user: createdBy});
        const schemaToDatePropertyMap = {
            [Individual.schema.name]: {messageKey: I18n.t('registeredOn'), dateProperty: 'registrationDate'},
            [ProgramEnrolment.schema.name]: {messageKey: `${I18n.t('enrolmentDate')}: `, dateProperty: 'enrolmentDateTime'},
            [Encounter.schema.name]: {messageKey: `${I18n.t('encounterDate')}: `, dateProperty: 'encounterDateTime'},
            [ProgramEncounter.schema.name]: {messageKey: `${I18n.t('encounterDate')}: `, dateProperty: 'encounterDateTime'},
            [ChecklistItem.schema.name]: {messageKey: `${I18n.t('encounterDate')}: `, dateProperty: 'completionDate'}
        };
        const {messageKey, dateProperty} = schemaToDatePropertyMap[entity.getSchemaName()];

        return <Text
            style={styles.entityDateStyle}>{`${I18n.t(messageKey)} ${General.toDisplayDate(entity[dateProperty])} ${createdByMessage}`}</Text>;
    }

    renderEditButton(entity) {
        const clonedEntity = entity.cloneForEdit();
        const schemaToActionMap = {
            [Individual.schema.name]: () => this.getNavigateToRegisterView(clonedEntity),
            [ProgramEnrolment.schema.name]: () => this.getNavigateToProgramEnrolmentView(clonedEntity),
            [Encounter.schema.name]: () => this.getNavigateToEncounterView(clonedEntity),
            [ProgramEncounter.schema.name]: () => this.getNavigateToEncounterView(clonedEntity),
            [ChecklistItem.schema.name]: () => CHSNavigator.navigateToChecklistItemView(this, clonedEntity)
        };
        return <View style={[styles.footerContainer, {alignSelf: 'flex-end'}]}>
            <ApprovalButton
                name={this.I18n.t('edit')}
                textColor={Colors.TextOnPrimaryColor}
                buttonColor={Colors.DarkPrimaryColor}
                onPress={schemaToActionMap[entity.getSchemaName()]}
                extraStyle={{paddingHorizontal: 50}}/>
        </View>
    }

    getNavigateToEncounterView(clonedEntity) {
        CHSNavigator.navigateToEncounterView(this, {
            encounter: clonedEntity,
            editing: true
        });
    }

    getNavigateToProgramEnrolmentView(clonedEntity) {
        CHSNavigator.navigateToProgramEnrolmentView(this, clonedEntity,
            new WorkLists(new WorkList('Enrolment', [new WorkItem(General.randomUUID(), WorkItem.type.PROGRAM_ENROLMENT,
                {subjectUUID: clonedEntity.individual.uuid, programName: clonedEntity.program.name,})])),
            true);
    }

    getNavigateToRegisterView(clonedEntity) {
        CHSNavigator.navigateToRegisterView(this,
            {
                workLists: new WorkLists(new WorkList(`${clonedEntity.subjectType.name} `,
                    [new WorkItem(General.randomUUID(),
                        WorkItem.type.REGISTRATION,
                        {uuid: clonedEntity.uuid, subjectTypeName: clonedEntity.subjectType.name})]))
            });
    }

    // An approval or rejection form records answers about the person, so it does not open for a person who
    // withdrew consent (#2288). Approving or rejecting with no form mapped opens no form and is not asked here.
    refusedForWithdrawn(entity) {
        return refuseIfWithdrawn(entity, (name) => this.context.getService(name));
    }

    /**
     * Handed to the press actions so a mapped Approval or Rejection form can be opened. Navigation cannot
     * live in the reducer, so the reducer decides and calls back here - the same shape onApprove/onReject
     * already use with their `cb`. When no form is mapped the callback is never invoked and the reducer
     * falls through to the comment box exactly as before.
     *
     * Both trailing calls matter, and TaskStatusPicker makes the same pair:
     *
     * - `to(..., true)` is isTyped. Router spreads queryParams onto the view only when it is set, and
     *   otherwise nests them under a `params` prop - so without it ApprovalFormView receives no entity,
     *   schema or form at all, and onFormLoad dereferences undefined.
     * - `bookmark()` records where to come back to. ApprovalFormView#next pops to the bookmark once the
     *   decision is saved, and popToBookmark does nothing when none was set, stranding the approver on
     *   the form - or pops to a stale bookmark left by another screen.
     */
    navigateToApprovalForm(entity, status, titleKey) {
        return (form) => this.refusedForWithdrawn(entity) || TypedTransition.from(this).with({
            entity,
            schema: entity.getSchemaName(),
            form,
            status,
            title: titleKey
        }).bookmark().to(ApprovalFormView, true);
    }

    /**
     * Reopens the form a recorded decision was answered on, so the approver can correct what they put
     * there (avniproject/avni-client#2093). The decision itself is not remade - ApprovalFormActions
     * replaces the answers on this row.
     *
     * pageNumber is the page an Edit link on a heading named, and is left undefined by the single Edit
     * button under the answers, which opens at the beginning.
     *
     * Nothing happens when the form the answers were given on is no longer attached: there is no form to
     * open, and the answers stay readable. Silently doing nothing on a tap is poor, but it is only
     * reachable by detaching a form from a combination that already has answers against it.
     */
    editDecisionAnswers(entity, pageNumber) {
        if (this.refusedForWithdrawn(entity)) return;
        const decision = entity.latestEntityApprovalStatus;
        const form = this.getService(FormMappingService).findFormForDecision(decision);
        if (_.isNil(form)) return;
        TypedTransition.from(this).with({
            entity,
            schema: entity.getSchemaName(),
            form,
            status: decision.approvalStatus.status,
            title: 'editDecisionAnswers',
            existingDecision: decision,
            pageNumber
        }).bookmark().to(ApprovalFormView, true);
    }

    renderApproveAndRejectButtons(entity, I18n) {
        return (<View style={styles.footerContainer}>
            <ApprovalButton
                name={I18n.t('reject')}
                textColor={Colors.TextOnPrimaryColor}
                buttonColor={Colors.NegativeActionButtonColor}
                onPress={() => this.dispatchAction(Actions.ON_REJECT_PRESS, {
                    entity, I18n,
                    navigateToForm: this.navigateToApprovalForm(entity, ApprovalStatus.statuses.Rejected, 'reject')
                })}
                extraStyle={{paddingHorizontal: 20}}/>
            <ApprovalButton
                name={I18n.t('approve')}
                textColor={Colors.TextOnPrimaryColor}
                buttonColor={Colors.DarkPrimaryColor}
                onPress={() => this.dispatchAction(Actions.ON_APPROVE_PRESS, {
                    entity, I18n,
                    navigateToForm: this.navigateToApprovalForm(entity, ApprovalStatus.statuses.Approved, 'approve')
                })}
                extraStyle={{paddingHorizontal: 20}}/>
        </View>)
    }

    getCancelOrExitObs(entity) {
        return _.isEmpty(entity.cancelObservations) ? entity.programExitObservations : entity.cancelObservations;
    }

    // TODO: the value for conditions in this method are interchanged. As for now, it has not caused issues since we are not doing much with the form. But need to fix it to avoid confusion.
    findForm(entity) {
        const service = this.getService(FormMappingService);
        const get = property => _.get(entity, property);
        switch (entity.getSchemaName()) {
            case(Individual.schema.name) :
                return service.findRegistrationForm(get('subjectType'));
            case(ProgramEnrolment.schema.name) :
                return _.isEmpty(entity.observations) ?
                    service.findFormForProgramEnrolment(get('program'), get('individual.subjectType')) :
                    service.findFormForProgramExit(get('program'), get('individual.subjectType'));
            case(Encounter.schema.name) :
                return _.isEmpty(entity.observations) ?
                    service.getIndividualEncounterForm(get('encounterType'), get('individual.subjectType')) :
                    service.getIndividualEncounterCancellationForm(get('encounterType'), get('individual.subjectType'));
            case(ProgramEncounter.schema.name) :
                return _.isEmpty(entity.observations) ?
                    service.getProgramEncounterForm(get('encounterType'), get('programEnrolment.program'), get('individual.subjectType')) :
                    service.findFormForCancellingEncounterType(get('encounterType'), get('programEnrolment.program'), get('individual.subjectType'));
            default :
                return null;
        }
    }

    render() {
        General.logDebug(this.viewName(), 'render');
        const entity = this.props.entity;
        const title = this.I18n.t('approvalDetailsTitle', {
            subjectName: entity.individual.nameString,
            entityName: entity.getName()
        });
        const approvalStatus = entity.latestEntityApprovalStatus.approvalStatus;
        const showApproveReject = approvalStatus.isPending && this.state.showApprovalButtons;
        const showEdit = approvalStatus.isRejected && this.state.showEditButton;
        const confirmActionName = this.state.showInputBox ? Actions.ON_REJECT : Actions.ON_APPROVE;
        const observations = _.isEmpty(entity.observations) ? this.getCancelOrExitObs(entity) : entity.observations;
        // Correcting the answers is an approver's action, so it is gated on the same approve privilege the
        // Approve and Reject buttons are. The record's own Edit button below is a different thing entirely
        // - that is the field worker fixing the record that was sent back.
        const canEditDecisionAnswers = this.state.showApprovalButtons;
        return (
            <CHSContainer>
                <CHSContent>
                    <ScrollView ref={this.scrollRef} keyboardShouldPersistTaps="handled">
                        <AppHeader title={title} hideIcon={true}/>
                        <DecisionMessage I18n={this.I18n}
                                         entityApprovalStatus={entity.latestEntityApprovalStatus}
                                         onEditPage={canEditDecisionAnswers ? (pageNumber) => this.editDecisionAnswers(entity, pageNumber) : undefined}
                                         onEdit={canEditDecisionAnswers ? () => this.editDecisionAnswers(entity) : undefined}/>
                        <View style={styles.container}>
                            <View style={{flexDirection: 'column', marginHorizontal: Distances.ContentDistanceFromEdge}}>
                                {this.renderDetails(entity)}
                                {this.renderEntityDate(entity, this.I18n)}
                                <Observations
                                    observations={_.defaultTo(observations, [])}
                                    form={this.findForm(entity)}
                                />
                                {showApproveReject && this.renderApproveAndRejectButtons(entity, this.I18n)}
                                {showEdit && this.renderEditButton(entity)}
                            </View>
                        </View>
                    </ScrollView>
                    <ApprovalDialog
                      primaryButton={this.I18n.t('confirm')}
                      secondaryButton={this.I18n.t('cancel')}
                      onPrimaryPress={() => this.dispatchAction(confirmActionName, {
                          entity,
                          schema: entity.getSchemaName(),
                          cb: this.goBack.bind(this)
                      })}
                      onSecondaryPress={() => this.dispatchAction(Actions.ON_DIALOG_CLOSE)}
                      onClose={() => this.dispatchAction(Actions.ON_DIALOG_CLOSE)}
                      onInputChange={(value) => this.dispatchAction(Actions.ON_INPUT_CHANGE, {value})}
                      state={this.state}
                      I18n={this.I18n}/>
                </CHSContent>
            </CHSContainer>
        )
    }
}

const styles = StyleSheet.create({
    container: {
        marginHorizontal: Styles.ContainerHorizontalDistanceFromEdge,
        marginTop: 10
    },
    headerContainer: {
        display: "flex",
        flexDirection: 'row',
        justifyContent: 'space-around',
        alignItems: 'center',
        marginVertical: 10,
    },
    footerContainer: {
        display: "flex",
        flexDirection: 'row',
        justifyContent: 'space-around',
        marginVertical: 20,
    },
    headerTextStyle: {
        flex: 1,
        fontSize: Styles.titleSize,
        fontStyle: 'normal',
        color: Styles.blackColor,
        marginRight: 10
    },
    buttonContainer: {
        elevation: 2,
        paddingVertical: 8,
        paddingHorizontal: 12,
        borderRadius: 5,
    },
    entityDateStyle: {
        fontSize: Fonts.Medium,
        color: Colors.DefaultPrimaryColor
    }
});

export default ApprovalDetailsView;
