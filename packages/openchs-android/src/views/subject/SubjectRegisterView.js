import {ScrollView, StyleSheet, Text, TextInput, ToastAndroid, View} from "react-native";
import PropTypes from 'prop-types';
import React from "react";
import AbstractComponent from "../../framework/view/AbstractComponent";
import {logTaskDuration} from "../../utility/Analytics";
import Path from "../../framework/routing/Path";
import Reducers from "../../reducer";
import AppHeader from "../common/AppHeader";
import {Actions} from "../../action/subject/SubjectRegisterActions";
import WizardButtons from "../common/WizardButtons";
import SubjectRegisterViewsMixin from "./SubjectRegisterViewsMixin";
import {Individual, PrimitiveValue, SingleCodedValue, SubjectType, WorkItem} from "avni-models";
import CHSNavigator from "../../utility/CHSNavigator";
import StaticFormElement from "../viewmodel/StaticFormElement";
import AbstractDataEntryState from "../../state/AbstractDataEntryState";
import DateFormElement from "../../views/form/formElement/DateFormElement";
import _ from "lodash";
import General from "../../utility/General";
import Distances from "../primitives/Distances";
import CHSContainer from "../common/CHSContainer";
import CHSContent from "../common/CHSContent";
import TextFormElement from "../form/formElement/TextFormElement";
import AddressLevels from "../common/AddressLevels";
import GeolocationFormElement from "../form/formElement/GeolocationFormElement";
import IdentifierAssignmentService from "../../service/IdentifierAssignmentService";
import FormMappingService from "../../service/FormMappingService";
import EntityService from "../../service/EntityService";
import Colors from "../primitives/Colors";
import DGS from "../primitives/DynamicGlobalStyles";
import HouseholdState from "../../state/HouseholdState";
import {AvniAlert} from "../common/AvniAlert";
import ValidationErrorMessage from "../form/ValidationErrorMessage";
import UserInfoService from "../../service/UserInfoService";
import SingleSelectMediaFormElement from "../form/formElement/SingleSelectMediaFormElement";
import BackgroundDraftSaver from "../common/BackgroundDraftSaver";
import {allowsNewRegistration} from "../../service/consent/RegistrationGate";
import {discardConsentEvidenceIfUnkept} from "../consent/RegistrationEvidence";
import TypedTransition from "../../framework/routing/TypedTransition";
import AppFlavour from "../../utility/AppFlavour";

@Path('/SubjectRegisterView')
class SubjectRegisterView extends AbstractComponent {
    static propTypes = {
        params: PropTypes.object.isRequired
    };

    constructor(props, context) {
        super(props, context, Reducers.reducerKeys.subject);
        this.formRow = {marginTop: Distances.ScaledVerticalSpacingBetweenFormElements};
        let currentWorkItem = this.props.params.workLists.getCurrentWorkItem();
        let subjectTypeName = currentWorkItem.parameters.subjectTypeName;
        const subjectType = context.getService(EntityService).findByKey('name', subjectTypeName, SubjectType.schema.name);
        this.state = {displayed: true, isAllowedProfilePicture: subjectType.allowProfilePicture};
        this.scrollRef = React.createRef();
    }


    viewName() {
        return 'SubjectRegisterView';
    }

    onViewDidMount() {
        this.backgroundDraftSaver = new BackgroundDraftSaver(this, Actions.ON_APP_BACKGROUND);
        this.backgroundDraftSaver.start();
    }

    componentWillUnmount() {
        this.backgroundDraftSaver && this.backgroundDraftSaver.stop();
        super.componentWillUnmount();
    }

    getTitleForGroupSubject() {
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
        return this.getTitleForGroupSubject() || this.getTitleForSubjectRegistration() || workListName || `REG_DISPLAY-${this.state.subject.subjectType.name}`;
    }

    static canLoad({uuid, customMessage, subjectTypeName}, parent) {
        const editing = !_.isNil(uuid);
        if (editing) return true;
        const identifierAssignmentService = parent.context.getService(IdentifierAssignmentService);
        const entityService = parent.context.getService(EntityService);
        const subjectType = entityService.findByKey('name', subjectTypeName, SubjectType.schema.name);
        if (!allowsNewRegistration(subjectType, parent.context, parent)) return false;

        const formMappingService = parent.context.getService(FormMappingService);
        const form = formMappingService.findRegistrationForm(subjectType);


        if (identifierAssignmentService.haveEnoughIdentifiers(form)) {
            return true;
        }
        parent.handleError({syncRequiredError: customMessage || 'NotEnoughId'});
        return false;
    }

    // Deferred out of willMount: this dispatch builds the form's initial state and blocks the JS
    // thread, which starved the navigation slide (avni-client#2054). The base class runs it once the
    // scene transition has painted and shows renderLoading() until then, so the form is never drawn
    // half-built. Same rules, same order, same result - only when it runs changes.
    loadData() {
        const params = this.props.params;
        this.dispatchAction(Actions.ON_LOAD, {
            subjectUUID: params.subjectUUID,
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

    onAppHeaderBack(saveDraftOn) {
        const onYesPress = () => {
            // Mirrors the completed-registration task_duration in SubjectRegisterViewsMixin.js,
            // but for the path where the user backs out and confirms discarding the form instead
            // of finishing it - completes the 'abandoned' outcome logTaskDuration always supported.
            if (this.state.isNewEntity && this.state.registrationStartTime) {
                logTaskDuration('registration', _.get(this.state, 'subjectType.name'), Date.now() - this.state.registrationStartTime, 'abandoned');
            }
            discardConsentEvidenceIfUnkept(this, this.state.subject);
            CHSNavigator.navigateToFirstPage(this, [SubjectRegisterView]);
        };
        AvniAlert(this.I18n.t('backPressTitle'), this.I18n.t(saveDraftOn ? 'backPressMessageSinglePage' : 'backPressMessage'), onYesPress, this.I18n, undefined, undefined, {screen: this.viewName()});
    }

    onHardwareBackPress() {
        this.onAppHeaderBack(this.state.saveDrafts);
        return true;
    }

    shouldComponentUpdate(nextProps, nextState) {
        return nextState.wizard && nextState.wizard.isNonFormPage();
    }

    displayMessage(message) {
        if (message && this.state.displayed) {
            ToastAndroid.show(message, ToastAndroid.SHORT);
            this.setState({displayed: false});
        }
    }

    renderLoaded() {
        General.logDebug(this.viewName(), 'render');
        {
            this.displayMessage(this.props.message)
        }
        const profilePicFormElement = new StaticFormElement("profilePicture", false, 'Profile-Pics', []);
        const title = `${this.I18n.t(this.registrationType)} ${this.I18n.t('registration')}`;
        // Mirrors the same checks state.validateEntity() runs on Next-press (minus the ones needing
        // reducer context - GPS location and duplicate-name lookup) so the button colour reflects
        // page completeness without duplicating side-effecting/DB-backed validation here.
        const registrationValidationResults = [
            ...this.state.subject.validate(),
            ...(this.state.subject.isHousehold() && this.state.isNewEntity ? [this.state.household.validateTotalMembers()] : []),
            ...(this.state.groupAffiliation ? this.state.groupAffiliation.validate(this.state.filteredFormElements) : [])
        ];
        const isCurrentPageComplete = _.every(registrationValidationResults, validationResult => validationResult.success);
        return (
            <CHSContainer>
                <CHSContent>
                    <ScrollView keyboardShouldPersistTaps="handled"
                                ref={this.scrollRef} style={{
                        flex: 1,
                        marginTop: Distances.ScaledVerticalSpacingDisplaySections,
                        flexDirection: 'column',
                        paddingHorizontal: Distances.ScaledContentDistanceFromEdge
                    }}>
                    <AppHeader title={title}
                           func={() => this.onAppHeaderBack(this.state.saveDrafts)}
                           displayHomePressWarning={!this.state.saveDrafts}
                           beforeHome={() => discardConsentEvidenceIfUnkept(this, this.state.subject)}/>

                        <GeolocationFormElement
                            actionName={Actions.SET_LOCATION}
                            errorActionName={Actions.SET_LOCATION_ERROR}
                            location={this.state.subject.registrationLocation}
                            editing={this.props.params.editing}
                            validationResult={AbstractDataEntryState.getValidationError(this.state, Individual.validationKeys.REGISTRATION_LOCATION)}/>
                        <DateFormElement actionName={Actions.REGISTRATION_ENTER_REGISTRATION_DATE}
                                         element={new StaticFormElement('registrationDate')}
                                         dateValue={new PrimitiveValue(this.state.subject.registrationDate)}
                                         validationResult={AbstractDataEntryState.getValidationError(this.state, Individual.validationKeys.REGISTRATION_DATE)}/>
                        <TextFormElement actionName={Actions.REGISTRATION_ENTER_NAME}
                                         element={new StaticFormElement(`${this.state.subject.subjectTypeName} Name`, true)}
                                         validationResult={AbstractDataEntryState.getValidationError(this.state, Individual.validationKeys.FIRST_NAME)}
                                         value={new PrimitiveValue(this.state.subject.firstName)}
                                         style={{marginTop: Distances.VerticalSpacingBetweenFormElements}}
                                         multiline={false}
                                         helpText={_.get(this.state.subject, 'subjectType.nameHelpText')}
                        />
                        <SingleSelectMediaFormElement
                            element={{...profilePicFormElement}}
                            value={new SingleCodedValue(this.state.subject.profilePicture)}
                            isShown={this.state.isAllowedProfilePicture}
                            actionName={Actions.SET_PROFILE_PICTURE}/>
                        <ValidationErrorMessage
                            validationResult={AbstractDataEntryState.getValidationError(this.state, Individual.nonIndividualValidationKeys.NAME)}/>
                        {this.state.subject.isHousehold() && this.state.isNewEntity &&
                        <View>
                            <View>
                                <Text style={DGS.formElementLabel}>{this.I18n.t("totalMembers")}<Text
                                    style={{color: Colors.ValidationError}}> * </Text></Text>
                            </View>
                            <TextInput
                                style={{flex: 1, borderBottomWidth: 0, marginTop: Distances.VerticalSpacingBetweenFormElements, paddingVertical: 5}}
                                keyboardType='numeric'
                                maxLength={3}
                                underlineColorAndroid={AbstractDataEntryState.hasValidationError(this.state, HouseholdState.validationKeys.TOTAL_MEMBERS) ? Colors.ValidationError : Colors.InputBorderNormal}
                                value={_.isNil(this.state.household.totalMembers) ? "" : this.state.household.totalMembers}
                                onChangeText={(text) => this.dispatchAction(Actions.REGISTRATION_ENTER_TOTAL_MEMBERS, {value: text})}/>

                        </View>}
                        <AddressLevels
                            selectedLowestLevel={this.state.subject.lowestAddressLevel}
                            multiSelect={false}
                            validationError={AbstractDataEntryState.getValidationError(this.state, Individual.validationKeys.LOWEST_ADDRESS_LEVEL)}
                            mandatory={true}
                            onLowestLevel={(lowestSelectedAddresses) => {
                                this.dispatchAction(Actions.REGISTRATION_ENTER_ADDRESS_LEVEL, {value: _.head(lowestSelectedAddresses)})
                            }
                            }
                            minLevelTypeUUIDs={this.state.minLevelTypeUUIDs}
                        />
                    </ScrollView>
                    <View style={styles.fixedButtonBar}>
                        <WizardButtons
                            containerStyle={{paddingHorizontal: Distances.ScaledContentDistanceFromEdge}}
                            buttonHeight={56}
                            next={{func: () => SubjectRegisterViewsMixin.next(this), label: this.I18n.t('next'), ready: isCurrentPageComplete}}/>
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

export default SubjectRegisterView;
