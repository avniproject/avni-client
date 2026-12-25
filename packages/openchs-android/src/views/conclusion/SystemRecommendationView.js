import AbstractComponent from "../../framework/view/AbstractComponent";
import PropTypes from 'prop-types';
import React from "react";
import {Alert, View} from "react-native";
import Path from "../../framework/routing/Path";
import IndividualProfile from "../common/IndividualProfile";
import FamilyProfile from "../familyfolder/FamilyProfile";
import {Button, ScrollView, Text} from "native-base";
import TypedTransition from "../../framework/routing/TypedTransition";
import WizardButtons from "../common/WizardButtons";
import AppHeader from "../common/AppHeader";
import Colors from "../primitives/Colors";
import Fonts from "../primitives/Fonts";
import Distances from "../primitives/Distances";
import Observations from "../common/Observations";
import General from "../../utility/General";
import ConceptService from "../../service/ConceptService";
import CHSContainer from "../common/CHSContainer";
import CHSContent from "../common/CHSContent";
import {Individual, WorkItem} from 'avni-models';
import NextScheduledVisits from "../common/NextScheduledVisits";
import CHSNavigator from "../../utility/CHSNavigator";
import PersonRegisterView from "../individual/PersonRegisterView";
import PersonRegisterFormView from "../individual/PersonRegisterFormView";
import ProgramEncounterView from "../program/ProgramEncounterView";
import ProgramEncounterCancelView from "../program/ProgramEncounterCancelView";
import ProgramExitView from "../program/ProgramExitView";
import NewVisitPageView from "../program/NewVisitPageView";
import ProgramEnrolmentView from "../program/ProgramEnrolmentView";
import {AvniAlert} from "../common/AvniAlert";
import IndividualEncounterView from "../individual/IndividualEncounterView";
import ChecklistItemView from "../program/ChecklistItemView";
import SubjectRegisterView from "../subject/SubjectRegisterView";
import NextScheduledVisitsForOtherSubjects from "../common/NextScheduledVisitsForOtherSubjects";
import {ApprovalDialog} from "../approval/ApprovalDialog";
import {DecisionMessage} from "../approval/DecisionMessage";
import GroupAffiliationInformation from "../common/GroupAffiliationInformation";
import _ from 'lodash'
import AvniIcon from "../common/AvniIcon";
import {Actions as IGHActions} from "../../action/individual/IndividualGeneralHistoryActions";
import {ProgramEnrolmentDashboardActionsNames as PEDActions} from "../../action/program/ProgramEnrolmentDashboardActions";
import Perf from "../../utility/perf";
import ConsentSummaryBlock from "../consent/ConsentSummaryBlock";
import {discardConsentEvidenceIfUnkept} from "../consent/RegistrationEvidence";

@Path('/SystemRecommendationView')
class SystemRecommendationView extends AbstractComponent {
    static propTypes = {
        individual: PropTypes.object,
        saveActionName: PropTypes.string.isRequired,
        onSaveCallback: PropTypes.func.isRequired,
        onPreviousCallback: PropTypes.func,
        form: PropTypes.object.isRequired,
        decisions: PropTypes.object,
        validationErrors: PropTypes.array,
        observations: PropTypes.array,
        headerMessage: PropTypes.string,
        checklists: PropTypes.array,
        nextScheduledVisits: PropTypes.array,
        message: PropTypes.string,
        workListState: PropTypes.object,
        isSaveDraftOn: PropTypes.bool,
        isRejectedEntity: PropTypes.bool,
        entityApprovalStatus: PropTypes.object,
        affiliatedGroups: PropTypes.array,
        enrolmentUUID: PropTypes.string,
        // The consent a new registration carries (#2285), shown folded at the top and saved with the person.
        consentDraft: PropTypes.object
    };

    static defaultProps = {
        isSaveDraftOn: false,
        isRejectedEntity: false,
    };

    static styles = {
        rulesRowView: {backgroundColor: Colors.GreyContentBackground, paddingBottom: 19, paddingLeft: 10}
    };

    viewName() {
        return 'SystemRecommendationView';
    }

    constructor(props, context) {
        super(props, context);
        this.state = {showApprovalDialog: false, viewHeight: -1, bottom: -1};
        this.scrollRef = React.createRef();
    }

    get individual() {
        return this.props.individual;
    }

    get nextAndMore() {
        let workListState = this.props.workListState;
        if (_.isNil(workListState))
            return {};
        if (!workListState.peekNextWorkItem()) return {};

        const workItemLabel = workListState.saveAndProceedButtonLabel(this.I18n);
        return {
            label: workItemLabel,
            func: () => this.save(() => {
                CHSNavigator.performNextWorkItemFromRecommendationsView(this, this.props.workListState, this.context);
            }),
            visible: this.props.validationErrors.length === 0,
        };
    }

    save(cb) {
        if (_.get(this.props, 'individual.voided')) {
            Alert.alert(this.I18n.t("voidedIndividualAlertTitle"),
                this.I18n.t("voidedIndividualAlertMessage"));
        } else if (this.props.isRejectedEntity) {
            this.setState({showApprovalDialog: true});
        } else if (!_.isNil(this.props.consentDraft)) {
            // A new person and their consent are saved together (#2278), so the field worker confirms both (#2285).
            AvniAlert(this.I18n.t('consentSaveTitle'), this.I18n.t('consentSaveMessage'), () => this.dispatchSaveAction(cb), this.I18n, true);
        } else {
            this.dispatchSaveAction(cb);
        }
    }

    // The save's action calls cb, which opens the next screen, while the save is still running. After a tap that is
    // safe, because the touch batches the render until later. After the consent question's Yes (#2285) nothing batches
    // it, so the next screen renders and subscribes to the store inside the save, and Redux throws. So cb waits until
    // the save has returned; a cb called later, from an action's own promise, runs at once.
    dispatchSaveAction(cb, otherParams) {
        let saving = true;
        let savedArgs = null;
        const afterSave = (...args) => {
            if (saving) savedArgs = args;
            else cb(...args);
        };
        try {
            this.dispatchAction(this.props.saveActionName, {
                decisions: this.props.decisions,
                checklists: this.props.checklists,
                nextScheduledVisits: this.props.nextScheduledVisits,
                message: this.props.message,
                cb: afterSave,
                error: (messageKey) => this.showError(this.I18n.t(messageKey)),
                ...otherParams
            });
        } finally {
            saving = false;
        }
        if (savedArgs) cb(...savedArgs);
    }

    onYesPress(cb) {
        this.dispatchSaveAction(cb);
    }

    onNoPress(cb) {
        this.dispatchSaveAction(cb, {skipCreatingPendingStatus: true});
    }

    onClose() {
        this.setState({showApprovalDialog: false});
    }

    getDialogState() {
        return {
            title: this.I18n.t('changeStatusToPendingTitle'),
            message: this.I18n.t('changeStatusToPendingMsg'),
            openDialog: this.state.showApprovalDialog,
        }
    }

    previous() {
        TypedTransition.from(this).goBack();
    }

    profile() {
        return (this.props.individual instanceof Individual) ?
            <IndividualProfile viewContext={IndividualProfile.viewContext.Wizard}
                               displayOnly={true}
                               individual={this.props.individual} style={{
                backgroundColor: Colors.GreyContentBackground,
                paddingHorizontal: 24,
                paddingBottom: 12
            }}/> :
            <FamilyProfile viewContext={FamilyProfile.viewContext.Wizard}
                           family={this.props.individual} style={{
                backgroundColor: Colors.GreyContentBackground,
                paddingHorizontal: 24,
                paddingBottom: 12
            }}/>


    }

    onAppHeaderBack(isSaveDraftOn) {
        const wizardViews = [PersonRegisterView, PersonRegisterFormView, SystemRecommendationView, ProgramEncounterView, ProgramEncounterCancelView, ProgramExitView, NewVisitPageView,
            ProgramEnrolmentView, IndividualEncounterView, ChecklistItemView, SubjectRegisterView];
        const onYesPress = () => {
            this.discardUnkeptConsent();
            // Check if this is a program encounter based on saveActionName
            const isProgramEncounter = this.props.saveActionName.startsWith('PEncA');

            if (isProgramEncounter) {
                // For program encounters, use the enrolmentUUID if available
                if (this.props.enrolmentUUID) {
                    this.dispatchAction(PEDActions.ON_RENDER, {enrolmentUUID: this.props.enrolmentUUID});
                }
            } else {
                // For individual encounters, refresh individual drafts
                this.dispatchAction(IGHActions.ON_RENDER, {individualUUID: this.props.individual.uuid});
            }

            CHSNavigator.navigateToFirstPage(this, wizardViews);
        }
        isSaveDraftOn ? onYesPress() : AvniAlert(this.I18n.t('backPressTitle'), this.I18n.t('backPressMessage'), onYesPress, this.I18n);
    }

    // A new person's consent leaves with the registration: its files go unless a draft keeps them (#2285).
    discardUnkeptConsent() {
        discardConsentEvidenceIfUnkept(this, this.props.individual, this.props.consentDraft);
    }

    doDisplayScrollButton() {
        const {viewHeight, bottom} = this.state;
        if (viewHeight === -1 || bottom === -1) return false;
        return bottom > viewHeight;
    }

    // Only re-render on a real measurement change, so a wobbling child can't drive a render loop.
    setViewMeasurement(key, value) {
        if (Math.round(this.state[key]) !== Math.round(value)) {
            this.setState({[key]: value});
        }
    }

    // avni-client#2086 (C): this view renders four times over ~3.6s after arrival, recomputing decisions
    // each pass. Those renders are NOT store-driven - the constructor calls super(props, context) with
    // no reducer key, so it never subscribes and refreshState never fires for it (which is why the
    // #2054 refreshState instrumentation showed nothing). That leaves exactly two possibilities, and
    // this names which, per render, instead of inferring it:
    //   props=none state=none   -> a parent re-rendered and forced this one
    //   state=viewHeight|bottom -> the onLayout -> setViewMeasurement -> setState path
    // Prior: setViewMeasurement above is guarded on a rounded comparison, so the layout path can fire
    // at most twice (once per key) and cannot by itself account for four renders.
    componentDidUpdate(prevProps, prevState) {
        Perf.mark("SRV.update", () => ({
            props: Object.keys(this.props).filter(k => this.props[k] !== prevProps[k]).join(",") || "none",
            state: Object.keys(this.state).filter(k => this.state[k] !== prevState[k]).join(",") || "none"
        }));
    }

    render() {
        General.logDebug(this.viewName(), `render`);
        const displayScrollButton = this.doDisplayScrollButton();
        return (
            <CHSContainer>
                <CHSContent>
                    <AppHeader title={this.props.headerMessage}
                               func={() => this.onAppHeaderBack(this.props.isSaveDraftOn)}
                               displayHomePressWarning={!this.props.isSaveDraftOn}
                               beforeHome={() => this.discardUnkeptConsent()}/>
                    <DecisionMessage I18n={this.I18n} entityApprovalStatus={this.props.entityApprovalStatus}/>
                    {/* Measured here rather than on the container: doDisplayScrollButton compares this
                        against the y of a marker inside the scroll content, so it has to be the scroll
                        viewport. The container's height is the whole window — bigger by the header, the
                        rejection message and the reserved navigation bar strip — which made the prompt
                        appear later than the content actually needed it. */}
                    <ScrollView ref={this.scrollRef}
                                onLayout={(e) => this.setViewMeasurement('viewHeight', e.nativeEvent.layout.height)}>
                        <View style={{flexDirection: 'column'}}>
                            {!_.isNil(this.props.individual) && this.profile()}
                            <View style={{flexDirection: 'column', marginHorizontal: Distances.ContentDistanceFromEdge}}>
                                <ConsentSummaryBlock consentDraft={this.props.consentDraft} I18n={this.I18n}/>
                                {displayScrollButton &&
                                    <Button style={{alignSelf: "flex-end", backgroundColor: Colors.AccentColor}}
                                            leftIcon={<AvniIcon type="MaterialIcons" name="arrow-circle-down" color={Colors.TextOnPrimaryColor} style={{fontSize: 20}}/>}
                                            onPress={() => this.scrollToBottom()}>{this.I18n.t("scrollToBottomToSave")}</Button>}
                                <View style={this.scaleStyle({paddingVertical: 12, flexDirection: 'column'})}>
                                    {
                                        this.props.validationErrors.map((validationResult, index) => {
                                            return (
                                                <View style={this.scaleStyle(SystemRecommendationView.styles.rulesRowView)}
                                                      key={`error${index}`}>
                                                    <Text style={{
                                                        fontSize: Fonts.Medium,
                                                        color: Colors.ValidationError
                                                    }}>{this.I18n.t(validationResult.messageKey)}</Text>
                                                </View>
                                            );
                                        })
                                    }
                                    {/* Recomputed on every render - the RC1 "work in render()" pattern,
                                        and the `+ ConceptService decisions` seen on all four passes in
                                        #2086. Timed so (C)'s COST is separable from its COUNT. */}
                                    <Observations highlight
                                                  observations={Perf.time("SRV.decisionsFromRender",
                                                      () => this.context.getService(ConceptService).getObservationsFromDecisions(this.props.decisions))}
                                                  title={this.I18n.t('systemRecommendations')}/>
                                </View>
                                <NextScheduledVisits nextScheduledVisits={this.props.nextScheduledVisits.filter(nsv => _.isNil(nsv.subject))}
                                                     title={this.I18n.t('visitsBeingScheduled')}/>
                                <NextScheduledVisitsForOtherSubjects nextScheduledVisits={this.props.nextScheduledVisits.filter(nsv => !_.isNil(nsv.subject))}
                                                                     title={this.I18n.t('visitsBeingScheduledForOthers')}/>
                                {!_.isNil(this.props.individual) &&
                                    <GroupAffiliationInformation individual={this.props.individual} affiliatedGroups={this.props.affiliatedGroups} I18n={this.I18n}/>}
                                <Observations observations={this.props.observations} form={this.props.form}
                                              title={this.I18n.t('observationSummary')}/>
                                <WizardButtons previous={{
                                    func: () => !_.isUndefined(this.props.onPreviousCallback) ? this.props.onPreviousCallback(this.context) : this.previous(),
                                    label: this.I18n.t('previous')
                                }}
                                               next={{
                                                   func: () => this.save(() => {
                                                       const ws = this.props.workListState;
                                                       const next = ws && ws.peekNextWorkItem();
                                                       if (next && next.type === WorkItem.type.SHARE) {
                                                           CHSNavigator.performNextWorkItemFromRecommendationsView(this, ws, this.context);
                                                       } else {
                                                           this.props.onSaveCallback(this);
                                                       }
                                                   }),
                                                   visible: this.props.validationErrors.length === 0,
                                                   label: this.I18n.t('save')
                                               }}
                                               nextAndMore={this.nextAndMore}
                                               style={{marginHorizontal: 24}}/>

                            </View>
                            <View onLayout={(e) => this.setViewMeasurement('bottom', e.nativeEvent.layout.y)}/>
                            <ApprovalDialog
                                primaryButton={this.I18n.t('yes')}
                                secondaryButton={this.I18n.t('no')}
                                onPrimaryPress={() => this.onYesPress(() => this.props.onSaveCallback(this))}
                                onSecondaryPress={() => this.onNoPress(() => this.props.onSaveCallback(this))}
                                onClose={() => this.onClose()}
                                state={this.getDialogState()}
                                I18n={this.I18n}/>
                        </View>
                    </ScrollView>
                </CHSContent>
            </CHSContainer>
        );
    }
}

export default SystemRecommendationView;

