import React from "react";
import PropTypes from "prop-types";
import {Text, TouchableOpacity, View} from "react-native";
import _ from "lodash";
import Observations from "../common/Observations";
import Colors from "../primitives/Colors";
import Fonts from "../primitives/Fonts";
import General from "../../utility/General";
import {SIGNER} from "../../service/consent/ConsentRules";

const Row = ({label, value}) => (
    <View style={{flexDirection: "row", paddingVertical: 2}}>
        <Text style={{flex: 0.5, fontSize: Fonts.Normal, color: Colors.InputNormal}}>{label}</Text>
        <Text style={{flex: 0.5, fontSize: Fonts.Normal}}>{value}</Text>
    </View>
);

// The consent at the top of the registration summary (#2285), folded to "Consent given · <version>" and unfolding to
// who consented, the guardian, the evidence answers and the date. Shows nothing when the registration has no consent.
class ConsentSummaryBlock extends React.Component {
    static propTypes = {
        consentDraft: PropTypes.object,
        I18n: PropTypes.object.isRequired,
        form: PropTypes.object,
    };

    state = {expanded: false};

    renderGuardian(draft, t) {
        if (_.isNil(draft.signer) || draft.signer === SIGNER.self) return null;
        return (
            <View>
                <Row label={t("consentGuardianName")} value={draft.guardianName}/>
                <Row label={t("consentGuardianRelationship")} value={draft.guardianRelationship}/>
                {!_.isEmpty(draft.guardianPhone) && <Row label={t("consentGuardianPhone")} value={draft.guardianPhone}/>}
                {!_.isNil(draft.guardianIdentifiedBy) && <Row label={t("consentGuardianIdentifiedBy")} value={t(`consentIdentifiedBy_${draft.guardianIdentifiedBy}`)}/>}
                {!_.isEmpty(draft.guardianIdentifiedByNote) && <Row label={t("consentGuardianIdentifiedByNote")} value={draft.guardianIdentifiedByNote}/>}
                {!_.isNil(draft.guardianshipBasis) && <Row label={t("consentGuardianshipBasis")} value={t(`consentBasis_${draft.guardianshipBasis}`)}/>}
                {draft.reviewFlagged === true && <Text style={{color: Colors.ValidationError}}>{t("consentNeedsReview")}</Text>}
            </View>
        );
    }

    render() {
        const draft = this.props.consentDraft;
        if (_.isNil(draft)) return null;
        const t = (key, params) => this.props.I18n.t(key, params);
        return (
            <View style={{backgroundColor: Colors.GreyContentBackground, padding: 10, marginVertical: 8}}>
                <TouchableOpacity onPress={() => this.setState({expanded: !this.state.expanded})}>
                    <Text style={{fontSize: Fonts.Large, color: Colors.DefaultPrimaryColor}}>{t("consentGivenSummary", {versionLabel: draft.versionLabel || ""})}</Text>
                </TouchableOpacity>
                {this.state.expanded &&
                    <View style={{marginTop: 8}}>
                        <Row label={t("consentSigner")} value={t(`consentSigner_${draft.signer}`)}/>
                        {this.renderGuardian(draft, t)}
                        <Row label={t("consentDate")} value={_.isNil(draft.consentDate) ? "" : General.toNumericDateFormat(draft.consentDate)}/>
                        {!_.isEmpty(draft.observations) && <Observations observations={draft.observations} form={this.props.form}/>}
                    </View>}
            </View>
        );
    }
}

export default ConsentSummaryBlock;
