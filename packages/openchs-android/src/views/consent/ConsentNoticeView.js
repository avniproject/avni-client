import React from "react";
import PropTypes from "prop-types";
import {ScrollView, View} from "react-native";
import {Button} from "native-base";
import Path from "../../framework/routing/Path";
import CHSContainer from "../common/CHSContainer";
import CHSContent from "../common/CHSContent";
import Colors from "../primitives/Colors";
import Distances from "../primitives/Distances";
import NoticeDisplay, {NOTICE_KIND} from "./NoticeDisplay";
import ConsentStepScreen from "./ConsentStepScreen";
import {confirmLeaveConsentStep} from "./ConsentStepNavigation";
import {CONSENT_PATHS} from "./ConsentPaths";
import {CONSENT_PAGE} from "../../state/ConsentFormState";
import {ConsentFormActionNames as Actions} from "../../action/consent/ConsentFormActions";
// Imported here so every consent screen is registered with the router once the step can be opened.
import "./ConsentSignerView";
import "./ConsentFormView";
import "./ConsentConfirmView";

// The notice, first, before any registration question (#2285). Agrees and Does not agree are equal: neither is
// highlighted and neither is pre-selected.
@Path(CONSENT_PATHS.notice)
class ConsentNoticeView extends ConsentStepScreen {
    static propTypes = {
        mode: PropTypes.string,
        subjectTypeUUID: PropTypes.string,
        subjectType: PropTypes.object,
        individual: PropTypes.object,
        individualUUID: PropTypes.string,
        registerParams: PropTypes.object,
        notBefore: PropTypes.object,
    };

    viewName() {
        return "ConsentNoticeView";
    }

    UNSAFE_componentWillMount() {
        this.dispatchAction(Actions.ON_LOAD, this.props);
        super.UNSAFE_componentWillMount();
    }

    // Who consents is always the next page: "Is this person under 18?" is asked whichever guardian options are on.
    onAgree() {
        this.dispatchAction(Actions.ON_AGREE, {cb: () => this.openPage(CONSENT_PAGE.signer)});
    }

    onDoesNotAgree() {
        confirmLeaveConsentStep(this);
    }

    renderDecision(labelKey, onPress) {
        return (
            <Button style={{flex: 0.5, marginHorizontal: 4, backgroundColor: Colors.SecondaryActionButtonColor}} _text={{color: "#212121"}}
                    onPress={onPress}>{this.I18n.t(labelKey)}</Button>
        );
    }

    render() {
        return (
            <CHSContainer>
                <CHSContent>
                    {this.renderHeader()}
                    <ScrollView ref={this.scrollRef} keyboardShouldPersistTaps="handled"
                                style={{paddingHorizontal: Distances.ScaledContentDistanceFromEdge}}>
                        <NoticeDisplay document={this.state.document} kind={NOTICE_KIND.consent}
                                       onLanguageChange={(locale) => this.dispatchAction(Actions.ON_LANGUAGE_CHANGE, {locale})}/>
                        <View style={{flexDirection: "row", marginVertical: 24}}>
                            {this.renderDecision("consentAgrees", () => this.onAgree())}
                            {this.renderDecision("consentDoesNotAgree", () => this.onDoesNotAgree())}
                        </View>
                    </ScrollView>
                </CHSContent>
            </CHSContainer>
        );
    }
}

export default ConsentNoticeView;
