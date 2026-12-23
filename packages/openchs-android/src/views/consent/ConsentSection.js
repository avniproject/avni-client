import React from "react";
import PropTypes from "prop-types";
import {Text, TouchableOpacity, View} from "react-native";
import _ from "lodash";
import Icon from "react-native-vector-icons/SimpleLineIcons";
import {ConsentStatus} from "openchs-models";
import Observations from "../common/Observations";
import ObservationsSectionTitle from "../common/ObservationsSectionTitle";
import Colors from "../primitives/Colors";
import Fonts from "../primitives/Fonts";
import Styles from "../primitives/Styles";
import General from "../../utility/General";
import {languageOptions} from "../../utility/NoticeLanguage";
import {SIGNER} from "../../service/consent/ConsentRules";

const {statuses} = ConsentStatus;
// The values the server stores for who asked for a withdrawal and how (consent-lifecycle stories, avni-client story 3).
const REQUESTED_BY = ["PERSON", "PARENT_OR_GUARDIAN"];
const METHODS = ["FIELD_WORKER"];

const Row = ({label, value}) => (
    <View style={{flexDirection: "row", paddingVertical: 2}}>
        <Text style={{flex: 0.5, fontSize: Fonts.Normal, color: Colors.InputNormal}}>{label}</Text>
        <Text style={{flex: 0.5, fontSize: Fonts.Normal}}>{value}</Text>
    </View>
);

const date = (value) => _.isNil(value) ? "" : General.toDisplayDate(value);

// The Consent section on the profile tab (#2286): the current consent or withdrawal, whether it has synced, and every
// consent and withdrawal newest first. The actions on its title come from the profile tab: Capture consent now, and
// Withdraw consent (#2287) appends to the same list. Folded until opened, or until the Consent button asks it to open.
class ConsentSection extends React.Component {
    static propTypes = {
        statusResult: PropTypes.object.isRequired,
        history: PropTypes.array.isRequired,
        I18n: PropTypes.object.isRequired,
        form: PropTypes.object,
        isSynced: PropTypes.func.isRequired,
        versionLabelFor: PropTypes.func.isRequired,
        contextActions: PropTypes.array.isRequired,
        openRequest: PropTypes.number,
        // Told each time the section opens for a request, so the dashboard can forget it.
        onOpened: PropTypes.func,
    };

    constructor(props) {
        super(props);
        this.state = {expanded: !_.isNil(props.openRequest)};
    }

    componentDidMount() {
        if (!_.isNil(this.props.openRequest)) this.opened();
    }

    componentDidUpdate(prevProps) {
        if (!_.isNil(this.props.openRequest) && this.props.openRequest !== prevProps.openRequest) {
            if (!this.state.expanded) this.setState({expanded: true});
            this.opened();
        }
    }

    opened() {
        if (_.isFunction(this.props.onOpened)) this.props.onOpened();
    }

    t(key, params) {
        return this.props.I18n.t(key, params);
    }

    labelOf(prefix, value, known) {
        return _.includes(known, value) ? this.t(`${prefix}${value}`) : value;
    }

    renderSyncState(record) {
        return <Row label={this.t("consentSyncState")} value={this.t(this.props.isSynced(record) ? "consentSynced" : "consentNotSyncedYet")}/>;
    }

    renderGuardian(consent) {
        if (_.isNil(consent.signer) || consent.signer === SIGNER.self) return null;
        return (
            <View>
                <Row label={this.t("consentGuardianName")} value={consent.guardianName}/>
                <Row label={this.t("consentGuardianRelationship")} value={consent.guardianRelationship}/>
                {!_.isEmpty(consent.guardianPhone) && <Row label={this.t("consentGuardianPhone")} value={consent.guardianPhone}/>}
                {!_.isNil(consent.guardianIdentifiedBy) &&
                    <Row label={this.t("consentGuardianIdentifiedBy")} value={this.t(`consentIdentifiedBy_${consent.guardianIdentifiedBy}`)}/>}
                {!_.isEmpty(consent.guardianIdentifiedByNote) && <Row label={this.t("consentGuardianIdentifiedByNote")} value={consent.guardianIdentifiedByNote}/>}
                {!_.isNil(consent.guardianshipBasis) &&
                    <Row label={this.t("consentGuardianshipBasis")} value={this.t(`consentBasis_${consent.guardianshipBasis}`)}/>}
                {consent.reviewFlagged === true && <Text style={{color: Colors.ValidationError, fontSize: Fonts.Normal}}>{this.t("consentNeedsReview")}</Text>}
            </View>
        );
    }

    renderConsent(consent) {
        const language = _.head(languageOptions([consent.noticeLanguage]));
        return (
            <View>
                <Row label={this.t("consentVersion")} value={this.props.versionLabelFor(consent.publishedNoticeUuid) || this.t("consentUnknownVersion")}/>
                <Row label={this.t("consentDate")} value={date(consent.consentDate)}/>
                <Row label={this.t("consentGivenBy")} value={_.isNil(consent.signer) ? "" : this.t(`consentSigner_${consent.signer}`)}/>
                {this.renderGuardian(consent)}
                {!_.isNil(language) && <Row label={this.t("consentNoticeLanguage")} value={language.label}/>}
                <Row label={this.t("consentRecordedBy")} value={consent.createdBy}/>
                {this.renderSyncState(consent)}
                {!_.isEmpty(consent.observations) &&
                    <View>
                        <Text style={{fontSize: Fonts.Normal, color: Colors.InputNormal, marginTop: 6}}>{this.t("consentEvidence")}</Text>
                        <Observations form={this.props.form} observations={consent.observations}/>
                    </View>}
            </View>
        );
    }

    renderWithdrawal(withdrawal) {
        return (
            <View>
                <Row label={this.t("consentWithdrawalDate")} value={date(withdrawal.withdrawalDate)}/>
                <Row label={this.t("consentWithdrawalRequestedBy")} value={this.labelOf("consentRequestedBy_", withdrawal.requestedBy, REQUESTED_BY)}/>
                <Row label={this.t("consentWithdrawalMethod")} value={this.labelOf("consentMethod_", withdrawal.method, METHODS)}/>
                <Row label={this.t("consentRecordedBy")} value={withdrawal.createdBy}/>
                {this.renderSyncState(withdrawal)}
            </View>
        );
    }

    renderHistory() {
        if (_.isEmpty(this.props.history)) return null;
        return (
            <View style={{marginTop: 10}}>
                <Text style={{fontSize: Fonts.Medium, color: Colors.DefaultPrimaryColor}}>{this.t("consentHistory")}</Text>
                {this.props.history.map(({kind, record, date: entered}) => (
                    <Text key={record.uuid} style={{fontSize: Fonts.Normal, paddingVertical: 2}}>
                        {this.t("consentHistoryEntry", {
                            kind: this.t(kind === "withdrawal" ? "consentWithdrawn" : "consentGiven"),
                            date: date(entered),
                            by: record.createdBy || "",
                        })}
                    </Text>
                ))}
            </View>
        );
    }

    render() {
        const {status, current} = this.props.statusResult;
        if (status === statuses.NotApplicable) return null;
        const expanded = this.state.expanded;
        return (
            <View>
                <TouchableOpacity onPress={() => this.setState({expanded: !expanded})}>
                    <ObservationsSectionTitle contextActions={this.props.contextActions} title={this.t("consentSectionTitle")}
                                              titleStyle={Styles.cardTitle}/>
                    <View style={{right: 2, position: "absolute", alignSelf: "center"}}>
                        <Icon name={expanded ? "arrow-up" : "arrow-down"} size={12}/>
                    </View>
                </TouchableOpacity>
                {expanded &&
                    <View style={{marginTop: 3}}>
                        {status === statuses.Withdrawn && this.renderWithdrawal(current)}
                        {(status === statuses.Given || status === statuses.Outdated) && this.renderConsent(current)}
                        {this.renderHistory()}
                    </View>}
            </View>
        );
    }
}

export default ConsentSection;
