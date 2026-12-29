import {ScrollView, StyleSheet, Vibration, View} from "react-native";
import moment from "moment";
import PropTypes from 'prop-types';
import React from "react";
import AbstractComponent from "../../framework/view/AbstractComponent";
import Path from "../../framework/routing/Path";
import TypedTransition from "../../framework/routing/TypedTransition";
import FormElementGroup from "../form/FormElementGroup";
import AppHeader from "../common/AppHeader";
import WizardButtons from "../common/WizardButtons";
import Reducers from "../../reducer";
import {IndividualEncounterViewActions as Actions} from "../../action/individual/EncounterActions";
import _ from "lodash";
import General from "../../utility/General";
import {getCurrentPageValidationResults} from "../../utility/FormPageReadiness";
import {AbstractEncounter, Encounter, Form, ObservationsHolder, PrimitiveValue, ValidationResult} from 'openchs-models';
import CHSNavigator from "../../utility/CHSNavigator";
import StaticFormElement from "../viewmodel/StaticFormElement";
import DateFormElement from "../form/formElement/DateFormElement";
import Distances from "../primitives/Distances";
import CHSContent from "../common/CHSContent";
import CHSContainer from "../common/CHSContainer";
import EncounterSubjectHeader from "../common/EncounterSubjectHeader";
import Colors from "../primitives/Colors";
import CustomActivityIndicator from "../CustomActivityIndicator";
import FormMappingService from "../../service/FormMappingService";
import GeolocationFormElement from "../form/formElement/GeolocationFormElement";
import AbstractDataEntryState from "../../state/AbstractDataEntryState";
import EncounterService from "../../service/EncounterService";
import OrganisationConfigService from "../../service/OrganisationConfigService";
import {AvniAlert} from "../common/AvniAlert";
import SummaryButton from "../common/SummaryButton";
import Timer from "../common/Timer";
import BackgroundTimer from "react-native-background-timer";
import {Actions as IGHActions} from "../../action/individual/IndividualGeneralHistoryActions";
import PreviousEncounters from "../common/PreviousEncounters";
import {logScreeningStarted, logTaskDuration, logTaskStarted} from "../../utility/Analytics";
import FullScreenLoader from "../common/FullScreenLoader";
import BackgroundDraftSaver from "../common/BackgroundDraftSaver";

@Path('/IndividualEncounterView')
class IndividualEncounterView extends AbstractComponent {
    static propTypes = {
        encounter: PropTypes.object,
        individualUUID: PropTypes.string,
        onSaveCallback: PropTypes.func
    };

    constructor(props, context) {
        super(props, context, Reducers.reducerKeys.encounter);
        this.scrollRef = React.createRef();
    }

    viewName() {
        return 'IndividualEncounterView';
    }

    onViewDidMount() {
        this.backgroundDraftSaver = new BackgroundDraftSaver(this, Actions.ON_APP_BACKGROUND);
        this.backgroundDraftSaver.start();
    }

    componentWillUnmount() {
        this.backgroundDraftSaver && this.backgroundDraftSaver.stop();
        super.componentWillUnmount();
    }

    loadData() {
        const {encounterType, individualUUID, encounter, workLists, pageNumber, editing} = this.props;
        if (encounter) {
            // When the visit date is hidden org-wide the user can't set it, so auto-capture today
            // for encounters that arrive without one (e.g. scheduled/planned encounters).
            let encounterToLoad = encounter;
            if (_.isNil(encounter.encounterDateTime) && this.context.getService(OrganisationConfigService).isVisitDateHidden()) {
                encounterToLoad = encounter.cloneForEdit();
                encounterToLoad.encounterDateTime = new Date();
            }
            // Same started/completed/abandoned task telemetry ProgramEncounterView emits, so a
            // general (non-program) encounter is also identified by its real encounter type -
            // logTaskStarted also makes it the active_task_* stamped on events fired meanwhile.
            logTaskStarted('encounter', encounterToLoad.name || _.get(encounterToLoad, 'encounterType.displayName'));
            if (!editing) logScreeningStarted(encounterToLoad);
            this.dispatchAction(Actions.ON_ENCOUNTER_LANDING_LOAD, {encounter: encounterToLoad, workLists, pageNumber, editing});
        } else {
            const encounterByType = this.context.getService(EncounterService)
                .findDueEncounter({encounterTypeName: encounterType, individualUUID})
                .cloneForEdit();
            encounterByType.encounterDateTime = moment().toDate();
            logTaskStarted('encounter', encounterByType.name || _.get(encounterByType, 'encounterType.displayName'));
            if (!editing) logScreeningStarted(encounterByType);
            this.dispatchAction(Actions.ON_ENCOUNTER_LANDING_LOAD, {encounter: encounterByType, editing});
        }
        // Dispatched here (not only didFocus): didFocus fires before this deferred load resolves, so
        // its isDataLoaded() guard is false on first entry. onFocus is idempotent, so a re-dispatch is fine.
        this.dispatchAction(Actions.ON_FOCUS);
    }

    isDataLoaded() {
        return super.isDataLoaded() && !_.isNil(this.state.encounter) && !_.isNil(this.state.wizard);
    }

    didFocus() {
        super.didFocus();
        if (this.isDataLoaded()) this.dispatchAction(Actions.ON_FOCUS);
    }

    shouldComponentUpdate(nextProps, state) {
        return !_.isNil(state.encounter);
    }

    getNextParams(popVerificationVew, fromSDV) {
        const phoneNumberObservation = _.find(this.state.encounter.observations, obs => obs.isPhoneNumberVerificationRequired(this.state.filteredFormElements));
        return {
            completed: (newState, encounterDecisions, ruleValidationErrors, checklists, nextScheduledVisits, fromSDV) => {
                if (this.screenRenderStartTime) {
                    const {encounter} = this.state;
                    logTaskDuration('encounter', encounter.name || _.get(encounter, 'encounterType.displayName'), Date.now() - this.screenRenderStartTime);
                }
                const headerMessage = `${this.I18n.t(this.state.encounter.encounterType.displayName)} - ${this.I18n.t('summaryAndRecommendations')}`;
                const formMappingService = this.context.getService(FormMappingService);
                const form = formMappingService.findFormForEncounterType(this.state.encounter.encounterType, Form.formTypes.Encounter, this.state.encounter.individual.subjectType);
                const message = this.I18n.t('encounterSavedMsg', {encounterName: this.I18n.t(this.state.encounter.encounterType.displayName)});
                CHSNavigator.navigateToSystemRecommendationViewFromEncounterWizard(this,
                    encounterDecisions,
                    ruleValidationErrors,
                    newState.encounter,
                    Actions.SAVE,
                    headerMessage,
                    form,
                    newState.workListState,
                    message,
                    nextScheduledVisits,
                    popVerificationVew,
                    this.state.encounter.isRejectedEntity(),
                    this.state.encounter.latestEntityApprovalStatus,
                    fromSDV,
                    newState.saveDrafts,
                    this.props.onSaveCallback
                );
            },
            popVerificationVewFunc: () => TypedTransition.from(this).popToBookmark(),
            phoneNumberObservation,
            popVerificationVew,
            verifyPhoneNumber: (observation) => CHSNavigator.navigateToPhoneNumberVerificationView(this, this.next.bind(this), observation, () => this.dispatchAction(Actions.ON_SUCCESS_OTP_VERIFICATION, {observation}), () => this.dispatchAction(Actions.ON_SKIP_VERIFICATION, {
                observation,
                skipVerification: true
            })),
            movedNext: this.scrollToTop,
            validationFailed: this.scrollToStaticFieldError,
            settleCompletion: (newState) => this.dispatchAction(Actions.USE_THIS_STATE, {state: newState}),
            fromSDV
        }
    }

    next(popVerificationVew) {
        this.dispatchAction(Actions.NEXT, this.getNextParams(popVerificationVew));
    }

    onGoToSummary(fromSDV = false) {
        const params = this.getNextParams(false, fromSDV);
        this.dispatchAction(Actions.SUMMARY_PAGE, params)
    }

    // An immutable, fully-filled encounter always shows the summary. In componentDidUpdate, not
    // render, so the summary-page push doesn't land mid-slide (the stuck-half-transition bug).
    componentDidUpdate() {
        if (this.state.allElementsFilledForImmutableEncounter && !this.state.wizardCompletionInProgress) {
            this.onGoToSummary(true);
        }
    }

    onHardwareBackPress() {
        if (!this.isDataLoaded()) {
            TypedTransition.from(this).goBack();
            return true;
        }
        if (!this.state.wizard.isFirstPage()) {
            this.dispatchAction(Actions.PREVIOUS, {cb: this.scrollToTop});
            return true;
        }
        this.onAppHeaderBack(this.state.saveDrafts);
        return true;
    }

    previous() {
        this.state.wizard.isFirstPage() ? this.goBack() : this.dispatchAction(Actions.PREVIOUS, {cb: this.scrollToTop});
    }

    onAppHeaderBack(saveDraftOn) {
        const onYesPress = () => {
            if (this.screenRenderStartTime) {
                const {encounter} = this.state;
                logTaskDuration('encounter', encounter && (encounter.name || _.get(encounter, 'encounterType.displayName')), Date.now() - this.screenRenderStartTime, 'abandoned');
            }
            this.dispatchAction(IGHActions.ON_RENDER, {
                individualUUID: this.props.individualUUID || this.props.encounter.individual.uuid
            });
            CHSNavigator.navigateToFirstPage(this, [IndividualEncounterView]);
        }
        AvniAlert(this.I18n.t('backPressTitle'), this.I18n.t(saveDraftOn ? 'backPressMessageSinglePage' : 'backPressMessage'), onYesPress, this.I18n, undefined, undefined, {screen: this.viewName()});
    }

    onStartTimer() {
        this.dispatchAction(Actions.ON_START_TIMER,
            {
                cb: () => BackgroundTimer.runBackgroundTimer(
                    () => this.dispatchAction(Actions.ON_TIMED_FORM,
                        {
                            vibrate: (pattern) => Vibration.vibrate(pattern),
                            nextParams: this.getNextParams(false),
                            //https://github.com/ocetnik/react-native-background-timer/issues/310#issuecomment-1169621884
                            stopTimer: () => setTimeout(() => BackgroundTimer.stopBackgroundTimer(), 0)
                        }),
                    1000
                )
            })
    }

    renderLoading() {
        return <FullScreenLoader title={this.I18n.t('enterData')}/>;
    }

    renderLoaded() {
        const displayTimer = this.state.timerState && this.state.timerState.displayTimer(this.state.formElementGroup);
        General.logDebug(this.viewName(), `render with IndividualUUID=${this.props.individualUUID} and EncounterTypeUUID=${this.state.encounter.encounterType.uuid}`);
        const title = this.I18n.t(this.state.encounter.encounterType.displayName);
        const hideVisitDate = this.context.getService(OrganisationConfigService).isVisitDateHidden() && !_.isNil(this.state.encounter.encounterDateTime);
        const observationHolder = new ObservationsHolder(this.state.encounter.observations);
        const filteredFormElements = this.state.filteredFormElements || this.state.formElementGroup.getFormElements();
        // Mirrors the checks state.validateEntity() runs on Next-press (minus the GPS location check,
        // which needs reducer context) so the button colour reflects page completeness without
        // duplicating side-effecting validation here.
        const currentPageValidationResults = [
            ...(this.state.wizard.isFirstFormPage() ? this.state.encounter.validate() : []),
            ...getCurrentPageValidationResults(this.state.formElementGroup, filteredFormElements, observationHolder)
        ];
        const isCurrentPageComplete = _.every(currentPageValidationResults, validationResult => validationResult.success);
        return (
            <CHSContainer>
                <CHSContent>
                    <AppHeader title={title} func={() => this.onAppHeaderBack(this.state.saveDrafts)} displayHomePressWarning={!this.state.saveDrafts}/>
                    <ScrollView ref={this.scrollRef} style={{flex: 1}} keyboardShouldPersistTaps="handled">
                    {displayTimer ?
                        <Timer timerState={this.state.timerState} onStartTimer={() => this.onStartTimer()} group={this.state.formElementGroup}/> : null}
                    {this.state.wizard.isFirstFormPage() ?
                        <View>
                            <View style={{
                                backgroundColor: '#ffffff',
                                borderRadius: 12,
                                marginHorizontal: Distances.ScaledContainerHorizontalDistanceFromEdge,
                                marginBottom: Distances.VerticalSpacingBetweenFormElements,
                                overflow: 'hidden'
                            }}>
                                <EncounterSubjectHeader individual={this.state.encounter.individual}
                                                         expanded={this.state.previousEncountersDisplayed}
                                                         onToggleExpand={() => this.dispatchAction(Actions.TOGGLE_SHOWING_PREVIOUS_ENCOUNTER)}/>
                                {this.state.loadPullDownView && this.state.previousEncountersDisplayed &&
                                <PreviousEncounters encounters={this.state.previousEncounters}
                                                     formType={Form.formTypes.Encounter}
                                                     style={{paddingHorizontal: Distances.ScaledContentDistanceFromEdge}}
                                                     showPartial={false}/>}
                            </View>
                            <View style={styles.container}>
                                <SummaryButton onPress={() => this.onGoToSummary()}/>
                                <GeolocationFormElement
                                    location={this.state.encounter.encounterLocation}
                                    editing={this.props.editing}
                                    actionName={Actions.SET_ENCOUNTER_LOCATION}
                                    errorActionName={Actions.SET_LOCATION_ERROR}
                                    validationResult={AbstractDataEntryState.getValidationError(this.state, Encounter.validationKeys.ENCOUNTER_LOCATION)}
                                />
                                {!hideVisitDate &&
                                <DateFormElement actionName={Actions.ENCOUNTER_DATE_TIME_CHANGE}
                                                 element={Object.assign(new StaticFormElement(AbstractEncounter.fieldKeys.ENCOUNTER_DATE_TIME), {styles: {color: Colors.BrandPrimary}})}
                                                 dateValue={new PrimitiveValue(this.state.encounter.encounterDateTime)}
                                                 validationResult={ValidationResult.findByFormIdentifier(this.state.validationResults, AbstractEncounter.fieldKeys.ENCOUNTER_DATE_TIME)}
                                                 style={{paddingTop: 0}}/>}
                            </View>
                        </View> : <View/>}
                    <View style={styles.container}>
                        {!this.state.wizard.isFirstFormPage() &&
                        <SummaryButton onPress={() => this.onGoToSummary()}/>}
                    </View>
                    <View style={{backgroundColor: '#ffffff', flexDirection: 'column'}}>
                        {_.get(this.state, 'timerState.displayQuestions', true) &&
                        <FormElementGroup group={this.state.formElementGroup}
                                          observationHolder={observationHolder}
                                          actions={Actions}
                                          validationResults={this.state.validationResults}
                                          filteredFormElements={this.state.filteredFormElements}
                                          formElementsUserState={this.state.formElementsUserState}
                                          dataEntryDate={this.state.encounter.encounterDateTime}
                                          onValidationError={(x, y) => this.scrollToPosition(x, y)}
                                          subjectUUID={this.state.encounter.individual.uuid}
                                          newEntityUUID={this.state.isNewEntity ? this.state.encounter.uuid : undefined}
                        />}
                    </View>
                    </ScrollView>
                    {!displayTimer &&
                    <View style={styles.fixedButtonBar}>
                        <WizardButtons
                            containerStyle={{paddingHorizontal: Distances.ScaledContentDistanceFromEdge}}
                            buttonHeight={56}
                            previous={{
                                visible: !this.state.wizard.isFirstPage(),
                                func: () => this.previous(),
                                label: this.I18n.t('previous')
                            }}
                            next={{
                                func: () => this.next(),
                                label: this.I18n.t('next'),
                                ready: isCurrentPageComplete
                            }}
                        />
                    </View>}
                </CHSContent>
                <CustomActivityIndicator loading={!!this.state.wizardCompletionInProgress}/>
            </CHSContainer>
        );
    }
}

const styles = StyleSheet.create({
    container: {
        backgroundColor: '#ffffff',
        paddingHorizontal: Distances.ScaledContainerHorizontalDistanceFromEdge,
        flexDirection: 'column'
    },
    fixedButtonBar: {
        // Explicit padding, not height/minHeight+centering: (84 - buttonHeight(56)) / 2 = 14, the original visual
        // gap above and below the button row. Centering math collapsed this gap once the box grew to fit
        // WizardButtons' own added bottom inset (API 36+ gesture/nav bar clearance) - explicit padding keeps
        // this 14px gap guaranteed regardless of content height, while that inset adds further space below it.
        paddingTop: 14,
        paddingBottom: 14,
        justifyContent: 'center',
        backgroundColor: '#ffffff',
        shadowColor: '#000',
        shadowOffset: {width: 0, height: -3},
        shadowOpacity: 0.1,
        shadowRadius: 4,
        elevation: 8
    }
});

export default IndividualEncounterView;
