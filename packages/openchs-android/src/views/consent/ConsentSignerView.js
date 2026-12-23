import React from "react";
import PropTypes from "prop-types";
import {ScrollView, Text, View} from "react-native";
import {Button} from "native-base";
import _ from "lodash";
import Path from "../../framework/routing/Path";
import CHSContainer from "../common/CHSContainer";
import CHSContent from "../common/CHSContent";
import WizardButtons from "../common/WizardButtons";
import Colors from "../primitives/Colors";
import Distances from "../primitives/Distances";
import Fonts from "../primitives/Fonts";
import SelectableItemGroup from "../primitives/SelectableItemGroup";
import RadioLabelValue from "../primitives/RadioLabelValue";
import AbstractDataEntryState from "../../state/AbstractDataEntryState";
import ValidationErrorMessage from "../form/ValidationErrorMessage";
import UserInfoService from "../../service/UserInfoService";
import ConsentStepScreen from "./ConsentStepScreen";
import {leaveConsentStep} from "./ConsentStepNavigation";
import {CONSENT_PATHS} from "./ConsentPaths";
import {ConsentFormActionNames as Actions} from "../../action/consent/ConsentFormActions";
import {CONSENT_MODE} from "../../state/ConsentFormState";
import {CONSENT_KEYS, GUARDIANSHIP_BASIS, IDENTIFIED_BY, SIGNER} from "../../service/consent/ConsentRules";

const YES_NO = [new RadioLabelValue("yes", true), new RadioLabelValue("no", false)];

// Who consents (#2285): "Is this person under 18?", the disability question, and the guardian's details when someone
// else consents. In change mode it opens straight from the registration with the draft's answers.
@Path(CONSENT_PATHS.signer)
class ConsentSignerView extends ConsentStepScreen {
    static propTypes = {
        mode: PropTypes.string,
        subjectType: PropTypes.object,
        individual: PropTypes.object,
        consentDraft: PropTypes.object,
    };

    viewName() {
        return "ConsentSignerView";
    }

    UNSAFE_componentWillMount() {
        if (this.props.mode === CONSENT_MODE.change) this.dispatchAction(Actions.ON_LOAD, this.props);
        super.UNSAFE_componentWillMount();
    }

    get changing() {
        return this.props.mode === CONSENT_MODE.change;
    }

    next() {
        this.dispatchAction(Actions.ON_SIGNER_NEXT, {onComplete: (state) => this.openPage(ConsentStepScreen.pageAfterSigner(state))});
    }

    // Blocked: only a way out, which saves nothing and deletes the step's files.
    onBlockedExit() {
        leaveConsentStep(this);
    }

    renderQuestion(labelKey, value, action) {
        const locale = this.getService(UserInfoService).getUserSettings().locale;
        return (
            <SelectableItemGroup locale={locale} I18n={this.I18n} labelKey={labelKey} mandatory={true} inPairs={true}
                                 labelValuePairs={YES_NO} selectionFn={(option) => option === value}
                                 onPress={(option) => this.dispatchAction(action, {value: option})}
                                 style={{marginTop: Distances.ScaledVerticalSpacingBetweenFormElements}}/>
        );
    }

    renderChoice(labelKey, field, values, prefix, validationKey) {
        const locale = this.getService(UserInfoService).getUserSettings().locale;
        const current = _.get(this.state, ["consent", field]);
        return (
            <SelectableItemGroup locale={locale} I18n={this.I18n} labelKey={labelKey} mandatory={true}
                                 labelValuePairs={values.map((value) => new RadioLabelValue(`${prefix}${value}`, value))}
                                 selectionFn={(value) => value === current}
                                 onPress={(value) => this.dispatchAction(Actions.ON_GUARDIAN_FIELD, {field, value})}
                                 validationError={AbstractDataEntryState.getValidationError(this.state, validationKey)}
                                 style={{marginTop: Distances.ScaledVerticalSpacingBetweenFormElements}}/>
        );
    }

    renderGuardian() {
        const consent = this.state.consent;
        if (_.isNil(consent.signer) || consent.signer === SIGNER.self) return null;
        return (
            <View style={{marginTop: Distances.ScaledVerticalSpacingDisplaySections}}>
                <Text style={{fontSize: Fonts.Large, color: Colors.DefaultPrimaryColor}}>{this.I18n.t(`consentSigner_${consent.signer}`)}</Text>
                <Text style={{fontSize: Fonts.Medium}}>{this.I18n.t("consentGuardianSection")}</Text>
                {this.renderTextField("consentGuardianName", "guardianName", CONSENT_KEYS.guardianName)}
                {this.renderTextField("consentGuardianRelationship", "guardianRelationship", CONSENT_KEYS.guardianRelationship)}
                {this.renderTextField("consentGuardianPhone", "guardianPhone", null, {mandatory: false, keyboardType: "phone-pad"})}
                {this.renderChoice("consentGuardianIdentifiedBy", "guardianIdentifiedBy", _.values(IDENTIFIED_BY), "consentIdentifiedBy_", CONSENT_KEYS.guardianIdentifiedBy)}
                {consent.guardianIdentifiedBy === IDENTIFIED_BY.other &&
                    this.renderTextField("consentGuardianIdentifiedByNote", "guardianIdentifiedByNote", CONSENT_KEYS.guardianIdentifiedByNote)}
                {consent.signer === SIGNER.guardianOfPersonWithDisability &&
                    this.renderChoice("consentGuardianshipBasis", "guardianshipBasis", _.values(GUARDIANSHIP_BASIS), "consentBasis_", CONSENT_KEYS.guardianshipBasis)}
                {consent.reviewFlagged === true && <Text style={{color: Colors.ValidationError}}>{this.I18n.t("consentNeedsReview")}</Text>}
            </View>
        );
    }

    renderBlocked() {
        return (
            <View style={{marginVertical: 24}}>
                <Text style={{fontSize: Fonts.Medium, color: Colors.ValidationError}}>{this.I18n.t(this.state.blockedMessageKey)}</Text>
                <Button style={{marginTop: 24, backgroundColor: Colors.ActionButtonColor}} onPress={() => this.onBlockedExit()}>
                    {this.I18n.t("consentExitButton")}
                </Button>
            </View>
        );
    }

    render() {
        if (_.isNil(this.state.consent)) return null;
        const blocked = !_.isNil(this.state.blockedMessageKey);
        return (
            <CHSContainer>
                <CHSContent>
                    {this.renderHeader()}
                    <ScrollView ref={this.scrollRef} keyboardShouldPersistTaps="handled"
                                style={{paddingHorizontal: Distances.ScaledContentDistanceFromEdge}}>
                        {this.state.askUnder18 && this.renderQuestion("consentUnder18Question", this.state.under18, Actions.ON_UNDER_18)}
                        {this.state.askDisability && this.renderQuestion("consentDisabilityQuestion", this.state.disabilityGuardian, Actions.ON_DISABILITY_GUARDIAN)}
                        <ValidationErrorMessage validationResult={AbstractDataEntryState.getValidationError(this.state, CONSENT_KEYS.signer)}/>
                        {blocked ? this.renderBlocked() : this.renderGuardian()}
                        {!blocked && <WizardButtons
                            previous={{visible: !this.changing, func: () => this.goBackOnePage(), label: this.I18n.t("previous")}}
                            next={{func: () => this.next(), label: this.I18n.t("next")}}/>}
                    </ScrollView>
                </CHSContent>
            </CHSContainer>
        );
    }
}

export default ConsentSignerView;
