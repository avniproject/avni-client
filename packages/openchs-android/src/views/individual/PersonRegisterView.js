import {ToastAndroid, ScrollView} from "react-native";
import PropTypes from 'prop-types';
import React from "react";
import AbstractComponent from "../../framework/view/AbstractComponent";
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
import {openConsentChange} from "../consent/ConsentStepNavigation";
import {CONSENT_KEYS, offersChangeConsent} from "../../service/consent/ConsentRules";
import {Button} from "native-base";
import Colors from "../primitives/Colors";
import TypedTransition from "../../framework/routing/TypedTransition";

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

    // Hardware back still just goes back; a consent nothing keeps loses its files on the way (#2285).
    onHardwareBackPress() {
        discardConsentEvidenceIfUnkept(this, this.state.individual);
        TypedTransition.from(this).goBack();
        return true;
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
            discardConsentEvidenceIfUnkept(this, this.state.individual);
            CHSNavigator.navigateToFirstPage(this, [PersonRegisterView]);
        };
        AvniAlert(this.I18n.t('backPressTitle'), this.I18n.t(saveDraftOn ? 'backPressMessageSinglePage' : 'backPressMessage'), onYesPress, this.I18n);
    }

    renderLoaded() {
        General.logDebug(this.viewName(), `render`);
        const profilePicFormElement = new StaticFormElement("profilePicture", false, 'Profile-Pics', []);
        const title = `${this.I18n.t(this.registrationType)} ${this.I18n.t('registration')}`;
        {this.displayMessage(this.props.params.message)}
        return (
            <CHSContainer>
                <CHSContent>
                    <AppHeader title={title}
                               func={() => this.onAppHeaderBack(this.state.saveDrafts)} displayHomePressWarning={!this.state.saveDrafts}
                               beforeHome={() => discardConsentEvidenceIfUnkept(this, this.state.individual)}/>
                    <ScrollView keyboardShouldPersistTaps="handled"
                        ref={this.scrollRef} style={{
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
                        <WizardButtons
                            next={{func: () => PersonRegisterViewsMixin.next(this), label: this.I18n.t('next')}}/>
                    </ScrollView>
                </CHSContent>
            </CHSContainer>
        );
    }
}

export default PersonRegisterView;
