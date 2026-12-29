import {ScrollView, StyleSheet, Vibration, View} from "react-native";
import React from "react";
import AbstractComponent from "../../framework/view/AbstractComponent";
import {logTaskDuration} from "../../utility/Analytics";
import Path from "../../framework/routing/Path";
import Reducers from "../../reducer";
import {Actions} from "../../action/individual/PersonRegisterActions";
import TypedTransition from "../../framework/routing/TypedTransition";
import AppHeader from "../common/AppHeader";
import FormElementGroup from "../form/FormElementGroup";
import WizardButtons from "../common/WizardButtons";
import PersonRegisterViewsMixin from "./PersonRegisterViewsMixin";
import {ObservationsHolder} from 'avni-models';
import General from "../../utility/General";
import {getCurrentPageValidationResults} from "../../utility/FormPageReadiness";
import Distances from "../primitives/Distances";
import CHSContainer from "../common/CHSContainer";
import CHSContent from "../common/CHSContent";
import _ from "lodash";
import PersonRegisterView from "./PersonRegisterView";
import CHSNavigator from "../../utility/CHSNavigator";
import {AvniAlert} from "../common/AvniAlert";
import SummaryButton from "../common/SummaryButton";
import UserInfoService from "../../service/UserInfoService";
import Timer from "../common/Timer";
import BackgroundTimer from "react-native-background-timer";
import {WorkItem} from 'openchs-models';
import {discardConsentEvidenceIfUnkept} from "../consent/RegistrationEvidence";

@Path('/PersonRegisterFormView')
class PersonRegisterFormView extends AbstractComponent {
    static propTypes = {};

    viewName() {
        return "PersonRegisterFormView";
    }

    constructor(props, context) {
        super(props, context, Reducers.reducerKeys.personRegister);
        this.scrollRef = React.createRef();
    }

    // Deferred out of willMount: this dispatch builds the form's initial state and blocks the JS
    // thread, which starved the navigation slide (avni-client#2054). The base class runs it once the
    // scene transition has painted and shows renderLoading() until then, so the form is never drawn
    // half-built. Same rules, same order, same result - only when it runs changes.
    loadData() {
        const params = this.props.params;
        if (params.pageNumber) {
            this.dispatchAction(Actions.ON_FORM_LOAD,
                {
                    individualUUID: params.individualUUID,
                    workLists: params.workLists,
                    isDraftEntity: params.isDraftEntity,
                    pageNumber: params.pageNumber,
                    taskUuid: params.taskUuid,
                    onCompletion: (newState) => {
                        this.dispatchAction(Actions.USE_THIS_STATE, {state: newState});
                    }
                });
        }
    }

    getTitleForGroupSubject(){
        const currentWorkItem = this.state.workListState.workLists.getCurrentWorkItem();
        if (_.includes([WorkItem.type.HOUSEHOLD, WorkItem.type.ADD_MEMBER], currentWorkItem.type)) {
            const {headOfHousehold} = currentWorkItem.parameters;
            return headOfHousehold ? 'headOfHouseholdReg' : 'memberReg';
        }
    }

    getTitleForSubjectRegistration() {
        const currentWorkItem = this.state.workListState.workLists.getCurrentWorkItem();
        if (_.includes([WorkItem.type.REGISTRATION], currentWorkItem.type)) {
            const {name, subjectTypeName} = currentWorkItem.parameters;
            return name || subjectTypeName;
        }
    }

    get registrationType() {
        const workListName = _.get(this.state, 'workListState.workLists.currentWorkList.name');
        const regName = workListName === 'Enrolment' ? _.get(_.find(this.state.workListState.workLists.currentWorkList.workItems, wl => wl.type === 'PROGRAM_ENROLMENT'), "parameters.programName") : workListName;
        return this.getTitleForGroupSubject() || this.getTitleForSubjectRegistration() || regName || 'REG_DISPLAY-Individual';
    }

    onHardwareBackPress() {
        !this.state.wizard.isFirstPage() ? this.previous() : TypedTransition.from(this).goBack();
        return true;
    }

    previous() {
        this.dispatchAction(Actions.PREVIOUS, {
            cb: (newState) => {
                if (newState.wizard.isFirstPage()) {
                    TypedTransition.from(this).goBack();
                }
                this.scrollToTop();
            }
        });
    }

    onAppHeaderBack(saveDraftOn) {
        const onYesPress = () => {
            if (this.state.isNewEntity && this.state.registrationStartTime) {
                logTaskDuration('registration', _.get(this.state, 'individualSubjectType.name'), Date.now() - this.state.registrationStartTime, 'abandoned');
            }
            discardConsentEvidenceIfUnkept(this, this.state.individual);
            CHSNavigator.navigateToFirstPage(this, [PersonRegisterView, PersonRegisterFormView]);
        };
        AvniAlert(this.I18n.t('backPressTitle'), this.I18n.t(saveDraftOn ? 'backPressMessageSinglePage' : 'backPressMessage'), onYesPress, this.I18n, undefined, undefined, {screen: this.viewName()});
    }

    shouldComponentUpdate(nextProps, nextState) {
        return nextState.wizard && !nextState.wizard.isNonFormPage();
    }

    onStartTimer() {
        this.dispatchAction(Actions.ON_START_TIMER,
            {
                cb: () => BackgroundTimer.runBackgroundTimer(
                    () => this.dispatchAction(Actions.ON_TIMED_FORM,
                        {
                            vibrate: (pattern) => Vibration.vibrate(pattern),
                            nextParams: PersonRegisterViewsMixin.getNextProps(this),
                            //https://github.com/ocetnik/react-native-background-timer/issues/310#issuecomment-1169621884
                            stopTimer: () => setTimeout(() => BackgroundTimer.stopBackgroundTimer(), 0)
                        }),
                    1000
                )
            })
    }

    renderLoaded() {
        General.logDebug(this.viewName(), `render`);
        const title = `${this.I18n.t(this.registrationType)} ${this.I18n.t('registration')}`;
        const subjectType = this.state.individual.subjectType;
        const userInfoService = this.context.getService(UserInfoService);
        const displayTimer = this.state.timerState && this.state.timerState.displayTimer(this.state.formElementGroup);
        const observationHolder = new ObservationsHolder(this.state.individual.observations);
        const filteredFormElements = this.state.filteredFormElements || this.state.formElementGroup.getFormElements();
        const isCurrentPageComplete = _.every(getCurrentPageValidationResults(this.state.formElementGroup, filteredFormElements, observationHolder), validationResult => validationResult.success);
        return (
            <CHSContainer>
                <CHSContent>
                    <ScrollView ref={this.scrollRef} style={{flex: 1}} keyboardShouldPersistTaps="handled">
                        <AppHeader title={title}
                                   func={() => this.onAppHeaderBack(this.state.saveDrafts)} displayHomePressWarning={!this.state.saveDrafts}
                                   beforeHome={() => discardConsentEvidenceIfUnkept(this, this.state.individual)}/>
                        {displayTimer ?
                            <Timer timerState={this.state.timerState} onStartTimer={() => this.onStartTimer()} group={this.state.formElementGroup}/> : null}
                        <View style={{flexDirection: 'column', paddingHorizontal: Distances.ScaledContentDistanceFromEdge}}>
                            <SummaryButton onPress={() => PersonRegisterViewsMixin.summary(this)}/>
                        </View>
                        <View style={{backgroundColor: '#ffffff', flexDirection: 'column'}}>
                            {_.get(this.state, 'timerState.displayQuestions', true) &&
                            <FormElementGroup observationHolder={observationHolder}
                                              group={this.state.formElementGroup}
                                              actions={Actions}
                                              filteredFormElements={this.state.filteredFormElements}
                                              validationResults={this.state.validationResults}
                                              formElementsUserState={this.state.formElementsUserState}
                                              dataEntryDate={this.state.individual.registrationDate}
                                              newEntityUUID={this.state.isNewEntity ? this.state.individual.uuid : undefined}
                                              onValidationError={(x, y) => this.scrollToPosition(x, y)}
                                              groupAffiliation={this.state.groupAffiliation}
                                              syncRegistrationConcept1UUID={subjectType.syncRegistrationConcept1}
                                              syncRegistrationConcept2UUID={subjectType.syncRegistrationConcept2}
                                              allowedSyncConcept1Values={userInfoService.getSyncConcept1Values(subjectType)}
                                              allowedSyncConcept2Values={userInfoService.getSyncConcept2Values(subjectType)}
                            />}
                        </View>
                    </ScrollView>
                    {!displayTimer &&
                    <View style={styles.fixedButtonBar}>
                        <WizardButtons
                            containerStyle={{paddingHorizontal: Distances.ScaledContentDistanceFromEdge}}
                            buttonHeight={56}
                            previous={{
                                func: () => this.previous(),
                                label: this.I18n.t('previous')
                            }}
                            next={{
                                func: () => PersonRegisterViewsMixin.next(this),
                                label: this.I18n.t('next'),
                                ready: isCurrentPageComplete
                            }}
                        />
                    </View>}
                </CHSContent>
            </CHSContainer>
        );
    }
}

const styles = StyleSheet.create({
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

export default PersonRegisterFormView;
