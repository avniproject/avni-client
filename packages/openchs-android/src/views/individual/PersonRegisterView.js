import {ToastAndroid, ScrollView, StyleSheet, View} from "react-native";
import PropTypes from 'prop-types';
import React from "react";
import AbstractComponent from "../../framework/view/AbstractComponent";
import {logTaskDuration} from "../../utility/Analytics";
import Path from "../../framework/routing/Path";
import AddressLevels from "../common/AddressLevels";
import {Actions} from "../../action/individual/PersonRegisterActions";
import _ from "lodash";
import AppHeader from "../common/AppHeader";
import Reducers from "../../reducer";
import WizardButtons from "../common/WizardButtons";
import {Individual, WorkItem, SingleCodedValue, SubjectType} from 'avni-models';
import General from "../../utility/General";
import PersonRegisterViewsMixin from "./PersonRegisterViewsMixin";
import AbstractDataEntryState from "../../state/AbstractDataEntryState";
import Distances from "../primitives/Distances";
import CHSContainer from "../common/CHSContainer";
import CHSContent from "../common/CHSContent";
import RegistrationDateFormElement from "../form/formElement/RegistrationDateFormElement";
import IndividualNameFormElement from "../form/formElement/IndividualNameFormElement";
import DateOfBirthAndAgeFormElement from "../form/formElement/DateOfBirthAndAgeFormElement";
import GenderFormElement from "../form/formElement/GenderFormElement";
import GeolocationFormElement from "../form/formElement/GeolocationFormElement";
import SubjectRegisterView from "../subject/SubjectRegisterView";
import CHSNavigator from "../../utility/CHSNavigator";
import ValidationErrorMessage from "../form/ValidationErrorMessage";
import HouseholdState from "../../state/HouseholdState";
import {AvniAlert} from "../common/AvniAlert";
import SingleSelectMediaFormElement from "../form/formElement/SingleSelectMediaFormElement";
import StaticFormElement from "../viewmodel/StaticFormElement";
import EntityService from "../../service/EntityService";
import BackgroundDraftSaver from "../common/BackgroundDraftSaver";
import {discardConsentEvidenceIfUnkept} from "../consent/RegistrationEvidence";
import TypedTransition from "../../framework/routing/TypedTransition";
import AppFlavour from "../../utility/AppFlavour";
import {openConsentChange} from "../consent/ConsentStepNavigation";
import {CONSENT_KEYS, offersChangeConsent} from "../../service/consent/ConsentRules";
import {Button} from "native-base";
import Colors from "../primitives/Colors";

@Path('/personRegister')
class PersonRegisterView extends AbstractComponent {
    static propTypes = {
        params: PropTypes.object.isRequired
    };

    constructor(props, context) {
        super(props, context, Reducers.reducerKeys.personRegister);
        this.formRow = {marginTop: Distances.ScaledVerticalSpacingBetweenFormElements};
        let currentWorkItem = this.props.params.workLists.getCurrentWorkItem();
        let subjectTypeName = currentWorkItem.parameters.subjectTypeName;
        const subjectType = context.getService(EntityService).findByKey('name', subjectTypeName, SubjectType.schema.name);
        this.state = {displayed:true, isAllowedProfilePicture: subjectType.allowProfilePicture};
        this.scrollRef = React.createRef();
    }

    viewName() {
        return 'PersonRegisterView';
    }

    onViewDidMount() {
        this.backgroundDraftSaver = new BackgroundDraftSaver(this, Actions.ON_APP_BACKGROUND);
        this.backgroundDraftSaver.start();
    }

    componentWillUnmount() {
        this.backgroundDraftSaver && this.backgroundDraftSaver.stop();
        super.componentWillUnmount();
    }

    getTitleForGroupSubject(){
        const currentWorkItem = this.props.params.workLists.getCurrentWorkItem();
        if (_.includes([WorkItem.type.HOUSEHOLD, WorkItem.type.ADD_MEMBER], currentWorkItem.type)) {
            const {headOfHousehold} = currentWorkItem.parameters;
            return headOfHousehold ? 'headOfHouseholdReg' : 'memberReg';
        }
    }

    getTitleForSubjectRegistration() {
        const currentWorkItem = this.props.params.workLists.getCurrentWorkItem();
        if (_.includes([WorkItem.type.REGISTRATION], currentWorkItem.type)) {
            const {name, subjectTypeName} = currentWorkItem.parameters;
            return name || subjectTypeName;
        }
    }

    get registrationType() {
        const workListName = _.get(this, 'props.params.workLists.currentWorkList.name');
        const regName = workListName === 'Enrolment' ? _.get(_.find(this.props.params.workLists.currentWorkList.workItems, wl => wl.type === 'PROGRAM_ENROLMENT'), "parameters.programName") : workListName;
        return this.getTitleForGroupSubject() || this.getTitleForSubjectRegistration() || regName || 'REG_DISPLAY-Individual';
    }

    // Deferred out of willMount: this dispatch builds the form's initial state and blocks the JS
    // thread, which starved the navigation slide (avni-client#2054). The base class runs it once the
    // scene transition has painted and shows renderLoading() until then, so the form is never drawn
    // half-built. Same rules, same order, same result - only when it runs changes.
    loadData() {
        const params = this.props.params;
        this.dispatchAction(Actions.ON_LOAD,
            {
                individualUUID: params.individualUUID,
                groupSubjectUUID: params.groupSubjectUUID,
                workLists: params.workLists,
                isDraftEntity: params.isDraftEntity,
                pageNumber: params.pageNumber,
                taskUuid: params.taskUuid,
                consentDraft: params.consentDraft,
                onCompletion: (newState) => {
                    this.dispatchAction(Actions.USE_THIS_STATE, {state: newState});
                }
            });
    }

    shouldComponentUpdate(nextProps, nextState) {
        return nextState.wizard && nextState.wizard.isNonFormPage();
    }

    displayMessage(message) {
        if (message && this.state.displayed){
            ToastAndroid.show(message, ToastAndroid.SHORT);
            this.setState({displayed:false})
        }
    }

    static canLoad(args, parent) {
        return SubjectRegisterView.canLoad(args, parent);
    }

    // Change consent (#2285): back to who consents, with the consent taken; the registration keeps everything entered.
    onChangeConsent() {
        openConsentChange(this, {subjectType: this.state.individual.subjectType, individual: this.state.individual, consentDraft: this.state.consentDraft});
    }

    renderConsentAgeCheck() {
        const result = AbstractDataEntryState.getValidationError(this.state, CONSENT_KEYS.signerAge);
        if (_.isNil(result) || result.success) return null;
        return (
            <React.Fragment>
                <ValidationErrorMessage validationResult={result}/>
                {offersChangeConsent(result) &&
                    <Button style={{marginTop: 8, alignSelf: "flex-start", backgroundColor: Colors.ActionButtonColor}}
                            onPress={() => this.onChangeConsent()}>{this.I18n.t("consentChange")}</Button>}
            </React.Fragment>
        );
    }

    onAppHeaderBack(saveDraftOn) {
        const onYesPress = () => {
            if (this.state.isNewEntity && this.state.registrationStartTime) {
                logTaskDuration('registration', _.get(this.state, 'individualSubjectType.name'), Date.now() - this.state.registrationStartTime, 'abandoned');
            }
            discardConsentEvidenceIfUnkept(this, this.state.individual);
            CHSNavigator.navigateToFirstPage(this, [PersonRegisterView]);
        };
        AvniAlert(this.I18n.t('backPressTitle'), this.I18n.t(saveDraftOn ? 'backPressMessageSinglePage' : 'backPressMessage'), onYesPress, this.I18n, undefined, undefined, {screen: this.viewName()});
    }

    onHardwareBackPress() {
        this.onAppHeaderBack(this.state.saveDrafts);
        return true;
    }

    renderLoaded() {
        General.logDebug(this.viewName(), `render`);
        const profilePicFormElement = new StaticFormElement("profilePicture", false, 'Profile-Pics', []);
        const title = `${this.I18n.t(this.registrationType)} ${this.I18n.t('registration')}`;
        {this.displayMessage(this.props.params.message)}
        // Mirrors the same checks state.validateEntity() runs on Next-press (minus the ones needing
        // reducer context - GPS location and duplicate-name lookup, plus the relative age/gender
        // checks which mutate state as a side effect) so the button colour reflects page
        // completeness without duplicating side-effecting/DB-backed validation here.
        const registrationValidationResults = [
            ...this.state.individual.validate(),
            ...(this.state.groupAffiliation ? this.state.groupAffiliation.validate(this.state.filteredFormElements) : [])
        ];
        const isCurrentPageComplete = _.every(registrationValidationResults, validationResult => validationResult.success);
        return (
            <CHSContainer>
                <CHSContent>
                    <AppHeader title={title}
                               func={() => this.onAppHeaderBack(this.state.saveDrafts)} displayHomePressWarning={!this.state.saveDrafts}
                               beforeHome={() => discardConsentEvidenceIfUnkept(this, this.state.individual)}/>
                    <ScrollView keyboardShouldPersistTaps="handled"
                        ref={this.scrollRef} style={{
                        flex: 1,
                        marginTop: Distances.ScaledVerticalSpacingDisplaySections,
                        flexDirection: 'column',
                        paddingHorizontal: Distances.ScaledContentDistanceFromEdge
                    }}>
                        <GeolocationFormElement
                            actionName={Actions.REGISTRATION_SET_LOCATION}
                            errorActionName={Actions.SET_LOCATION_ERROR}
                            location={this.state.individual.registrationLocation}
                            editing={this.props.params.editing}
                            validationResult={AbstractDataEntryState.getValidationError(this.state, Individual.validationKeys.REGISTRATION_LOCATION)}/>
                        <RegistrationDateFormElement date={this.state.individual.registrationDate}
                                                     validationResult={AbstractDataEntryState.getValidationError(this.state, Individual.validationKeys.REGISTRATION_DATE)}
                        />
                        <IndividualNameFormElement state={this.state}/>
                        <SingleSelectMediaFormElement
                            element={{...profilePicFormElement}}
                            value={new SingleCodedValue(this.state.individual.profilePicture)}
                            isShown={this.state.isAllowedProfilePicture}
                            actionName={Actions.REGISTRATION_SET_PROFILE_PICTURE}/>
                        <DateOfBirthAndAgeFormElement state={this.state}/>
                        {this.renderConsentAgeCheck()}
                        <ValidationErrorMessage validationResult={AbstractDataEntryState.getValidationError(this.state, HouseholdState.validationKeys.RELATIVE_AGE)}/>
                        <GenderFormElement state={this.state}/>
                        <ValidationErrorMessage validationResult={AbstractDataEntryState.getValidationError(this.state, HouseholdState.validationKeys.RELATIVE_GENDER)}/>
                        <AddressLevels
                            selectedLowestLevel={this.state.individual.lowestAddressLevel}
                            multiSelect={false}
                            validationError={AbstractDataEntryState.getValidationError(this.state, Individual.validationKeys.LOWEST_ADDRESS_LEVEL)}
                            mandatory={true}
                            onLowestLevel={(lowestSelectedAddresses) =>
                                this.dispatchAction(Actions.REGISTRATION_ENTER_ADDRESS_LEVEL, {value: _.head(lowestSelectedAddresses)})}
                            minLevelTypeUUIDs={this.state.minLevelTypeUUIDs}
                        />
                    </ScrollView>
                    <View style={styles.fixedButtonBar}>
                        <WizardButtons
                            containerStyle={{paddingHorizontal: Distances.ScaledContentDistanceFromEdge}}
                            buttonHeight={56}
                            next={{func: () => PersonRegisterViewsMixin.next(this), label: this.I18n.t('next'), ready: isCurrentPageComplete}}/>
                    </View>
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

export default PersonRegisterView;
