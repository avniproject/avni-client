import React from "react";
import {ScrollView, Text, View} from "react-native";
import {Button, Checkbox} from "native-base";
import _ from "lodash";
import moment from "moment";
import Path from "../../framework/routing/Path";
import CHSContainer from "../common/CHSContainer";
import CHSContent from "../common/CHSContent";
import Colors from "../primitives/Colors";
import Distances from "../primitives/Distances";
import Fonts from "../primitives/Fonts";
import DatePicker from "../primitives/DatePicker";
import AbstractDataEntryState from "../../state/AbstractDataEntryState";
import ConsentStepScreen from "./ConsentStepScreen";
import {confirmCapturedConsent, finishConsentChange, handOffToRegistration} from "./ConsentStepNavigation";
import {CONSENT_PATHS} from "./ConsentPaths";
import {ConsentFormActionNames as Actions} from "../../action/consent/ConsentFormActions";
import {CONSENT_MODE, CONSENT_PAGE} from "../../state/ConsentFormState";
import {CONSENT_KEYS} from "../../service/consent/ConsentRules";

// The last page (#2285): the field worker's tick and the consent date, defaulting to today and never in the future.
// "Continue to register" ("Save consent" when capturing from the profile, #2286) stays disabled until everything required is done.
@Path(CONSENT_PATHS.confirm)
class ConsentConfirmView extends ConsentStepScreen {
    viewName() {
        return "ConsentConfirmView";
    }

    UNSAFE_componentWillMount() {
        this.dispatchAction(Actions.ON_SHOW_PAGE, {page: CONSENT_PAGE.confirm});
        super.UNSAFE_componentWillMount();
    }

    static continueLabelKey(mode) {
        if (mode === CONSENT_MODE.change) return "next";
        if (mode === CONSENT_MODE.profile) return "consentSaveConsent";
        return "consentContinueToRegister";
    }

    onConfirmed(consentDraft, state) {
        if (state.mode === CONSENT_MODE.change) return finishConsentChange(this, consentDraft);
        if (state.mode === CONSENT_MODE.profile) return confirmCapturedConsent(this, consentDraft, state);
        if (state.mode !== CONSENT_MODE.registration) throw new Error(`The consent step has no hand-over for mode '${state.mode}'`);
        handOffToRegistration(this, {subjectType: state.subjectType, registerParams: state.registerParams, consentDraft});
    }

    // The confirm action hands the finished consent back while it is still running. The hand-over can dispatch (a change
    // of consent) or open a screen, and neither may happen inside another action, so it waits until the confirm returns.
    onContinue() {
        let confirmed = null;
        this.dispatchAction(Actions.ON_CONFIRM, {onConfirmed: (draft, state) => { confirmed = {draft, state}; }});
        if (confirmed) this.onConfirmed(confirmed.draft, confirmed.state);
    }

    render() {
        const consent = this.state.consent;
        const ageResult = AbstractDataEntryState.getValidationError(this.state, CONSENT_KEYS.signerAge);
        return (
            <CHSContainer>
                <CHSContent>
                    {this.renderHeader()}
                    <ScrollView ref={this.scrollRef} keyboardShouldPersistTaps="handled"
                                style={{paddingHorizontal: Distances.ScaledContentDistanceFromEdge}}>
                        <View style={{marginTop: Distances.ScaledVerticalSpacingDisplaySections}}>
                            <Checkbox value="confirmed" isChecked={consent.fieldWorkerConfirmed === true}
                                      onChange={(checked) => this.dispatchAction(Actions.ON_CONFIRM_TICK, {value: checked})}>
                                <Text style={{fontSize: Fonts.Medium, marginLeft: 8}}>{this.I18n.t("consentFieldWorkerConfirm")}</Text>
                            </Checkbox>
                        </View>
                        <View style={{marginTop: Distances.ScaledVerticalSpacingBetweenFormElements}}>
                            <Text style={{fontSize: Fonts.Medium}}>{this.I18n.t("consentDate")} *</Text>
                            <DatePicker dateValue={consent.consentDate} nonRemovable={true}
                                        maximumDate={moment().endOf("day").toDate()}
                                        minimumDate={_.isNil(this.state.notBefore) ? undefined : this.state.notBefore}
                                        validationResult={AbstractDataEntryState.getValidationError(this.state, CONSENT_KEYS.consentDate)}
                                        onChange={(value) => this.dispatchAction(Actions.ON_CONSENT_DATE, {value})}/>
                        </View>
                        {ageResult && !ageResult.success &&
                            <Text style={{color: Colors.ValidationError, marginTop: 12}}>{this.I18n.t(ageResult.messageKey)}</Text>}
                        <View style={{flexDirection: "row", marginVertical: 30}}>
                            <Button style={{flex: 0.5, backgroundColor: Colors.SecondaryActionButtonColor}} _text={{color: "#212121"}}
                                    onPress={() => this.goBackOnePage()}>{this.I18n.t("previous")}</Button>
                            <Button style={{flex: 0.5, marginLeft: 8, backgroundColor: Colors.ActionButtonColor}}
                                    isDisabled={!this.state.canContinue} onPress={() => this.onContinue()}>
                                {this.I18n.t(ConsentConfirmView.continueLabelKey(this.state.mode))}
                            </Button>
                        </View>
                    </ScrollView>
                </CHSContent>
            </CHSContainer>
        );
    }
}

export default ConsentConfirmView;
