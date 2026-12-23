import React from "react";
import {Text, TextInput, View} from "react-native";
import _ from "lodash";
import AbstractComponent from "../../framework/view/AbstractComponent";
import Reducers from "../../reducer";
import AppHeader from "../common/AppHeader";
import Colors from "../primitives/Colors";
import Styles from "../primitives/Styles";
import Distances from "../primitives/Distances";
import ValidationErrorMessage from "../form/ValidationErrorMessage";
import AbstractDataEntryState from "../../state/AbstractDataEntryState";
import {CONSENT_MODE, CONSENT_PAGE} from "../../state/ConsentFormState";
import {confirmLeaveConsentStep, leaveConsentStep, openConsentPage} from "./ConsentStepNavigation";
import {AvniAlert} from "../common/AvniAlert";
import TypedTransition from "../../framework/routing/TypedTransition";
import {ConsentFormActionNames as Actions} from "../../action/consent/ConsentFormActions";
import {discardConsentEvidenceIfUnkept} from "./RegistrationEvidence";

// What the four consent screens (#2285) share: one reducer, and every way out of the step deleting its files.
class ConsentStepScreen extends AbstractComponent {
    constructor(props, context) {
        super(props, context, Reducers.reducerKeys.consentForm);
        this.scrollRef = React.createRef();
    }

    // Hardware back asks, as the header back does, and never pops a consent screen on its own (Router.js).
    onHardwareBackPress() {
        confirmLeaveConsentStep(this);
        return true;
    }

    onHeaderBack() {
        confirmLeaveConsentStep(this);
    }

    // Home from a change of consent ends the registration under it too, so the files its consent held go unless a draft keeps them.
    onHome() {
        AvniAlert(this.I18n.t("consentExitTitle"), this.I18n.t("consentExitMessage"), () => {
            leaveConsentStep(this);
            if (this.state.mode === CONSENT_MODE.change) discardConsentEvidenceIfUnkept(this, this.state.individual, this.state.originalDraft);
            TypedTransition.from(this).toBeginning();
        }, this.I18n, true);
    }

    goBackOnePage() {
        TypedTransition.from(this).goBack();
    }

    // Both guardian options off: no question to ask, so the questions page is skipped.
    static pageAfterNotice(state) {
        return state.askUnder18 ? CONSENT_PAGE.signer : ConsentStepScreen.pageAfterSigner(state);
    }

    static pageAfterSigner(state) {
        return state.hasFormPages ? CONSENT_PAGE.form : CONSENT_PAGE.confirm;
    }

    openPage(page) {
        openConsentPage(this, page);
    }

    renderHeader() {
        return <AppHeader title={this.I18n.t("consentNoticeTitle")} func={() => this.onHeaderBack()} iconFunc={() => this.onHome()}/>;
    }

    renderTextField(labelKey, field, validationKey, {mandatory = true, keyboardType = "default"} = {}) {
        const value = _.get(this.state, ["consent", field]);
        return (
            <View style={{marginTop: Distances.ScaledVerticalSpacingBetweenFormElements}}>
                <Text style={Styles.formLabel}>{this.I18n.t(labelKey)}{mandatory ? " *" : ""}</Text>
                <TextInput style={Styles.formBodyText} underlineColorAndroid={Colors.InputBorderNormal} keyboardType={keyboardType}
                           value={_.isNil(value) ? "" : value}
                           onChangeText={(text) => this.dispatchAction(Actions.ON_GUARDIAN_FIELD, {field, value: text})}/>
                {validationKey && <ValidationErrorMessage validationResult={AbstractDataEntryState.getValidationError(this.state, validationKey)}/>}
            </View>
        );
    }
}

export default ConsentStepScreen;
