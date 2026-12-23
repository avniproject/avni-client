import React from "react";
import {ScrollView, View} from "react-native";
import {ObservationsHolder} from "openchs-models";
import Path from "../../framework/routing/Path";
import CHSContainer from "../common/CHSContainer";
import CHSContent from "../common/CHSContent";
import WizardButtons from "../common/WizardButtons";
import FormElementGroup from "../form/FormElementGroup";
import ConsentStepScreen from "./ConsentStepScreen";
import {CONSENT_PATHS} from "./ConsentStepNavigation";
import {ConsentFormActionNames as Actions} from "../../action/consent/ConsentFormActions";
import {CONSENT_PAGE} from "../../state/ConsentFormState";

// The organisation's own Consent form questions (#2285), rendered as ApprovalFormView renders its form, so rules,
// skip logic and mandatory questions behave as on any Avni form. Skipped when no Consent form is mapped.
@Path(CONSENT_PATHS.form)
class ConsentFormView extends ConsentStepScreen {
    viewName() {
        return "ConsentFormView";
    }

    UNSAFE_componentWillMount() {
        this.dispatchAction(Actions.ON_SHOW_PAGE, {page: CONSENT_PAGE.form});
        super.UNSAFE_componentWillMount();
    }

    next() {
        this.dispatchAction(Actions.ON_NEXT, {
            completed: () => this.openPage(CONSENT_PAGE.confirm),
            movedNext: () => this.scrollToTop(),
        });
    }

    previous() {
        this.state.wizard.isFirstPage() ? this.goBackOnePage() : this.dispatchAction(Actions.ON_PREVIOUS, {cb: () => this.scrollToTop()});
    }

    render() {
        // this.state is the store's state shallow-merged into a plain object, so fields are read, not methods.
        const consent = this.state.consent;
        return (
            <CHSContainer>
                <CHSContent>
                    {this.renderHeader()}
                    <ScrollView ref={this.scrollRef} keyboardShouldPersistTaps="handled">
                        <View style={{backgroundColor: "#ffffff", flexDirection: "column"}}>
                            <FormElementGroup group={this.state.formElementGroup}
                                              observationHolder={new ObservationsHolder(consent.observations)}
                                              actions={Actions}
                                              validationResults={this.state.validationResults}
                                              filteredFormElements={this.state.filteredFormElements}
                                              formElementsUserState={this.state.formElementsUserState}
                                              dataEntryDate={consent.consentDate}
                                              onValidationError={(x, y) => this.scrollToPosition(x, y)}/>
                            <WizardButtons previous={{func: () => this.previous(), label: this.I18n.t("previous")}}
                                           next={{func: () => this.next(), label: this.I18n.t("next")}}/>
                        </View>
                    </ScrollView>
                </CHSContent>
            </CHSContainer>
        );
    }
}

export default ConsentFormView;
