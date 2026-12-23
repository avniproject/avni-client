import React from "react";
import PropTypes from "prop-types";
import _ from "lodash";
import {ScrollView, Text, TouchableOpacity, View} from "react-native";
import {Individual} from "openchs-models";
import Path from "../../framework/routing/Path";
import AbstractComponent from "../../framework/view/AbstractComponent";
import TypedTransition from "../../framework/routing/TypedTransition";
import CHSContainer from "../common/CHSContainer";
import AppHeader from "../common/AppHeader";
import Colors from "../primitives/Colors";
import Distances from "../primitives/Distances";
import Styles from "../primitives/Styles";
import NoticeDisplay, {NOTICE_KIND} from "./NoticeDisplay";
import {WITHDRAWAL_PATH} from "./ConsentPaths";
import {returnToProfile} from "./ConsentStepNavigation";
import {confirmWithdrawal, WITHDRAWAL_KEYS, withdrawalDocument} from "./WithdrawalScreen";

// Withdraw consent (#2287): the withdrawal part of the newest notice on the phone, or a line saying the withdrawal will
// be recorded, and one button. Nothing to fill in, and never the organisation's Consent withdrawal form. Back cancels.
// This screen owns the one scroll view; NoticeDisplay is a plain view.
@Path(WITHDRAWAL_PATH)
class WithdrawalNoticeView extends AbstractComponent {
    static propTypes = {
        individualUUID: PropTypes.string.isRequired,
    };

    constructor(props, context) {
        super(props, context);
        // Outlives each press: blocks a second question while one is open and a second save while saving.
        this.guard = {asking: false, saving: false};
        const individual = context.getService("consentService").findByUUID(props.individualUUID, Individual.schema.name);
        const getService = (key) => context.getService(key);
        this.state = {individual, document: _.isNil(individual) ? null : withdrawalDocument(getService, individual)};
    }

    viewName() {
        return "WithdrawalNoticeView";
    }

    onLanguageChange(locale) {
        this.setState({document: withdrawalDocument((key) => this.getService(key), this.state.individual, locale)});
    }

    onFailed(messageKey) {
        this.showError(this.I18n.t(messageKey));
        if (messageKey === WITHDRAWAL_KEYS.changed) TypedTransition.from(this).goBack();
    }

    onWithdraw() {
        const {individual, document} = this.state;
        if (_.isNil(individual)) return this.onFailed(WITHDRAWAL_KEYS.changed);
        confirmWithdrawal({
            individual, document, I18n: this.I18n, guard: this.guard,
            getService: (key) => this.getService(key),
            onSaved: () => returnToProfile(this, individual.uuid, WITHDRAWAL_KEYS.saved),
            onFailed: (messageKey) => this.onFailed(messageKey),
        });
    }

    renderNotice() {
        const {document} = this.state;
        if (_.isNil(document)) {
            return <Text testID="withdrawal-no-notice" style={[Styles.formBodyText, {marginTop: 16}]}>{this.I18n.t(WITHDRAWAL_KEYS.noNotice)}</Text>;
        }
        return <NoticeDisplay document={document} kind={NOTICE_KIND.withdrawal} onLanguageChange={(locale) => this.onLanguageChange(locale)}/>;
    }

    render() {
        return (
            <CHSContainer>
                <AppHeader title={this.I18n.t(WITHDRAWAL_KEYS.title)}/>
                <ScrollView keyboardShouldPersistTaps="handled" style={{paddingHorizontal: Distances.ScaledContentDistanceFromEdge}}>
                    {this.renderNotice()}
                    <View style={{marginVertical: 24}}>
                        <TouchableOpacity testID="withdraw-consent-button" onPress={() => this.onWithdraw()}
                                          style={{backgroundColor: Colors.CancelledVisitColor, borderRadius: 4, paddingVertical: 12, alignItems: "center"}}>
                            <Text style={{color: Colors.TextOnPrimaryColor, fontSize: 16}}>{this.I18n.t(WITHDRAWAL_KEYS.button)}</Text>
                        </TouchableOpacity>
                    </View>
                </ScrollView>
            </CHSContainer>
        );
    }
}

export default WithdrawalNoticeView;
