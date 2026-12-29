import {StyleSheet, TouchableOpacity, View} from 'react-native';
import PropTypes from 'prop-types';
import React from 'react';
import {Text} from 'native-base';
import AbstractComponent from '../../framework/view/AbstractComponent';
import moment from 'moment';
import Observations from '../common/Observations';
import CHSNavigator from '../../utility/CHSNavigator';
import ContextAction from '../viewmodel/ContextAction';
import Fonts from '../primitives/Fonts';
import _ from 'lodash';
import FormMappingService from '../../service/FormMappingService';
import EncounterService from '../../service/EncounterService';
import Styles from '../primitives/Styles';
import Colors from '../primitives/Colors';
import General from '../../utility/General';
import Distances from '../primitives/Distances';
import ObservationsSectionOptions from '../common/ObservationsSectionOptions';
import TypedTransition from '../../framework/routing/TypedTransition';
import CompletedEncountersView from '../../encounter/CompletedEncountersView';
import CollapsibleEncounter from './CollapsibleEncounter';
import PrivilegeService from '../../service/PrivilegeService';
import UserInfoService from "../../service/UserInfoService";
import FormPDFService from "../../service/FormPDFService";
import FormShareService from "../../service/FormShareService";
import FormShareActionSheet from "./FormShareActionSheet";
import {confirmDraftDelete} from "./AvniAlert";

class PreviousEncounters extends AbstractComponent {
    static propTypes = {
        encounters: PropTypes.any.isRequired,
        allowedEncounterTypeUuidsForPerformVisit: PropTypes.array,
        allowedEncounterTypeUuidsForEditVisit: PropTypes.array,
        allowedEncounterTypeUuidsForCancelVisit: PropTypes.array,
        allowedEncounterTypeUuidsForShareEncounter: PropTypes.array,
        formType: PropTypes.string.isRequired,
        cancelFormType: PropTypes.string,
        style: PropTypes.object,
        showCount: PropTypes.number,
        showPartial: PropTypes.bool.isRequired,
        emptyTitle: PropTypes.string,
        title: PropTypes.string,
        subjectInfo: PropTypes.string,
        expandCollapseView: PropTypes.bool,
        onToggleAction: PropTypes.string,
        containsDrafts: PropTypes.bool,
        deleteDraft: PropTypes.func,
        hideIfEmpty: PropTypes.bool,
        onEdit: PropTypes.func,
        onEditEncounterActionName: PropTypes.string
    };

    constructor(props, context) {
        super(props, context);
        this.privilegeService = context.getService(PrivilegeService);
        this.state = {shareSheetVisible: false, shareTargetEncounter: null};
    }

    _openShareSheet(encounter) {
        this.setState({shareSheetVisible: true, shareTargetEncounter: encounter});
    }

    _closeShareSheet() {
        this.setState({shareSheetVisible: false, shareTargetEncounter: null});
    }

    _shareEncounterAs(format) {
        const encounter = this.state.shareTargetEncounter;
        if (!encounter) return;
        this.getService(FormShareService).shareEncounterForm(
            encounter,
            {formType: this.props.formType, cancelFormType: this.props.cancelFormType},
            format,
        );
    }

    editEncounter(encounter) {
        encounter = encounter.cloneForEdit();
        const editing = !encounter.isScheduled();
        encounter.encounterDateTime = _.isNil(encounter.encounterDateTime) ? new Date() : encounter.encounterDateTime;
        if (_.isNil(this.props.onEditEncounterActionName))
            CHSNavigator.navigateToEncounterView(this, {encounter, editing});
        else
            this.dispatchAction(this.props.onEditEncounterActionName, {
                encounter,
                onEncounterEditAllowed: () => CHSNavigator.navigateToEncounterView(this, {encounter, editing})
            });
    }

    cancelEncounter(encounter) {
        if (_.isNil(this.props.onEditEncounterActionName))
            CHSNavigator.navigateToEncounterView(this, {encounter, cancel: true})
        else
            this.dispatchAction(this.props.onEditEncounterActionName, {
                encounter,
                onEncounterEditAllowed: () => CHSNavigator.navigateToEncounterView(this, {encounter, cancel: true})
            });
    }

    cancelVisitAction(encounter, textColor) {
        const encounterService = this.context.getService(EncounterService);
        if (encounterService.isEncounterTypeCancellable(encounter) && (this.privilegeService.hasAllPrivileges() || _.includes(this.props.allowedEncounterTypeUuidsForCancelVisit, encounter.encounterType.uuid))) return new ContextAction('cancelVisit', () => this.cancelEncounter(encounter), textColor);
    }

    hasEditPrivilege(encounter) {
        return this.privilegeService.hasAllPrivileges() || _.includes(this.props.allowedEncounterTypeUuidsForEditVisit, encounter.encounterType.uuid);
    }

    hasSharePrivilege(encounter) {
        return this.privilegeService.hasAllPrivileges() || _.includes(this.props.allowedEncounterTypeUuidsForShareEncounter, encounter.encounterType.uuid);
    }

    isEditAllowed(encounter) {
        return this.hasEditPrivilege(encounter) && !encounter.encounterType.immutable;
    }

    encounterActions(encounter) {
        const containsDrafts = this.props.containsDrafts || false;
        
        if (containsDrafts) {
            const hasCreatePrivilege = this.privilegeService.hasAllPrivileges() || 
                _.includes(this.props.allowedEncounterTypeUuidsForPerformVisit, encounter.encounterType.uuid);
            
            const actions = [new ContextAction('delete', () => this.deleteDraft(encounter), Colors.ValidationError)];
            
            if (hasCreatePrivilege) {
                actions.push(new ContextAction('edit', () => this.editEncounter(encounter)));
            }
            
            return actions;
        }

        const actions = this.isEditAllowed(encounter) ? [new ContextAction('edit', () => this.editEncounter(encounter))] : [];
        if (!encounter.isScheduled() && this.hasSharePrivilege(encounter)) {
            actions.push(new ContextAction('share', () => this._openShareSheet(encounter)));
        }
        return actions;
    }

    addScheduledEncounterActions(encounter, actionName, textColor, actions, isDraftEncounter) {
        if (isDraftEncounter || this.privilegeService.hasAllPrivileges() || _.includes(this.props.allowedEncounterTypeUuidsForPerformVisit, encounter.encounterType.uuid)) {
            actions.push(new ContextAction(actionName, () => this.editEncounter(encounter), textColor));
        }
        return actions;
    }

    deleteDraft(encounter) {
        confirmDraftDelete(this.I18n, () => this.props.deleteDraft(encounter.uuid));
    }

    addDeleteDraftAction(encounter, actionName, textColor, actions) {
        actions.push(new ContextAction(actionName, () => this.deleteDraft(encounter), textColor));
        return actions;
    }

    badge = (status, color) => <View style={{
        backgroundColor: color,
        borderRadius: 9,
        paddingHorizontal: 10,
        justifyContent: 'center',
        paddingVertical: 2
    }}>
        <Text style={{color: 'white', fontSize: 10}}>{status}</Text>
    </View>;

    isOverdue = encounter => moment().isAfter(encounter.maxVisitDateTime);

    isDue = encounter => moment().isBetween(encounter.earliestVisitDateTime, encounter.maxVisitDateTime);

    scheduledVisitBadge(encounter) {
        return this.isOverdue(encounter) ? this.badge(this.I18n.t('overdue'), Colors.OverdueVisitColor) :
            this.isDue(encounter) ? this.badge(this.I18n.t('due'), Colors.ScheduledVisitColor) :
                this.badge(this.I18n.t('scheduled'), Colors.FutureVisitColor);
    }

    cancelledVisitBadge(encounter) {
        return encounter.isCancelled() ? this.badge(this.I18n.t('cancelled'), Colors.CancelledVisitColor) : <View/>;
    }

    renderStatus(encounter) {
        return encounter.isScheduled() ? this.scheduledVisitBadge(encounter) : this.cancelledVisitBadge(encounter);
    }

    renderNormalView(encounter) {
        const containsDrafts = this.props.containsDrafts || false;
        const formMappingService = this.context.getService(FormMappingService);
        const actions = [];
        if (containsDrafts) {
            this.addDeleteDraftAction(encounter, this.I18n.t('delete'), Colors.ValidationError, actions);
        }
        this.addScheduledEncounterActions(encounter, this.I18n.t('do'), Colors.BrandPrimary, actions, containsDrafts);
        const canEditEncounter = this.privilegeService.hasAllPrivileges() || _.includes(this.props.allowedEncounterTypeUuidsForPerformVisit, encounter.encounterType.uuid);
        return <View>
            <TouchableOpacity
                onPress={() => canEditEncounter ? this.editEncounter(encounter) : _.noop()}>
                {containsDrafts && (<View style={{flexDirection: 'row', justifyContent: 'flex-end'}}>
                    {this.badge(this.I18n.t('draft'), Colors.WarningButtonColor)}
                </View>)}
                {this.renderTitleAndDetails(encounter)}
                <Observations form={formMappingService.findFormForEncounterType(encounter.encounterType,
                    this.props.formType, encounter.subjectType)} observations={encounter.getObservations()}/>
                <View style={{paddingTop: 6}}>
                    <ObservationsSectionOptions
                        contextActions={actions}
                        primaryAction={this.cancelVisitAction(encounter, Colors.ValidationError)}/>
                </View>
            </TouchableOpacity>
        </View>;
    }

    renderTitleAndDetails(encounter) {
        const filledBy = this.getService(UserInfoService).getUserName(encounter.filledByUUID, encounter.filledBy, this.I18n);
        const visitName = `${_.isNil(encounter.name) ? this.I18n.t(encounter.encounterType.displayName) : this.I18n.t(encounter.name)}`;
        const primaryDate = encounter.encounterDateTime || encounter.cancelDateTime || encounter.earliestVisitDateTime;
        const filledByMessageLabel = this.I18n.t(encounter.encounterDateTime ? 'encounterDate' : encounter.cancelDateTime ? 'cancelDate' : 'scheduled');
        const filledByMessage = _.isNil(filledBy) ? `${General.toDisplayDate(primaryDate)}` : `${this.I18n.t("byOn", {
            user: filledBy,
            date: General.toDisplayDate(primaryDate)
        })}`;
        const secondaryDate = !encounter.isScheduled() ? <Text style={{
                fontSize: Fonts.Small,
                color: Colors.BrandPrimary
            }}>{encounter.earliestVisitDateTime && `${this.I18n.t('scheduled')}: ${General.toDisplayDate(encounter.earliestVisitDateTime)}` || this.I18n.t('unplannedVisit')}</Text> :
            <View/>;
        const isPlainScheduledLabel = _.isNil(filledBy);
        return <View>
            <View
                style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap'}}>
                <View style={{flexDirection: 'column'}}>
                    <Text style={{fontSize: Styles.smallTextSize, color: Colors.TextPrimaryDark}}>{visitName}</Text>
                    {isPlainScheduledLabel ? (
                        <View style={{flexDirection: 'row', alignItems: 'center', marginTop: 2}}>
                            <Text style={{fontSize: Styles.smallerTextSize, color: Colors.TextSecondary}}>{filledByMessageLabel}</Text>
                            <Text style={{fontSize: Styles.smallerTextSize, color: Colors.BrandPrimary, marginLeft: 6}}>{filledByMessage}</Text>
                        </View>
                    ) : (
                        <Text style={{fontSize: Fonts.Small, color: Colors.BrandPrimary}}>{filledByMessageLabel}: {filledByMessage}</Text>
                    )}
                    {secondaryDate}
                </View>
                {this.renderStatus(encounter)}
            </View>
        </View>;
    }

    renderViewAll(encountersInfo) {
        return <TouchableOpacity
            onPress={() => TypedTransition.from(this).with({
                encountersInfo,
                renderTitleAndDetails: (encounter) => this.renderTitleAndDetails(encounter),
                encounterActions: (encounter) => this.encounterActions(encounter),
                cancelVisitAction: (encounter) => this.cancelVisitAction(encounter),
                subjectInfo: this.props.subjectInfo,
                formType: this.props.formType,
                cancelFormType: this.props.cancelFormType,
                isEditAllowed: (encounter) => this.isEditAllowed(encounter)
            }).to(CompletedEncountersView)}
            style={styles.viewAllContainer}>
            <View style={{flexDirection: 'row', alignItems: 'center'}}>
                <Text style={styles.viewAllText}>{`${this.I18n.t('viewAll')} (${this.props.encounters.length})`}</Text>
            </View>
        </TouchableOpacity>;
    }

    render() {
        if (this.props.hideIfEmpty && this.props.encounters.length === 0) return null;

        let toDisplayEncounters;
        let showingPartial = this.props.showPartial && (this.props.showCount < this.props.encounters.length);
        General.logDebug('PreviousEncounters.render', `ShowingPartial:${showingPartial}, ShowCount:${this.props.showCount}, Total:${this.props.encounters.length}`);
        if (this.props.showPartial) {
            let chronologicalEncounters = _.orderBy(this.props.encounters, ({encounter}) => encounter.encounterDateTime || encounter.cancelDateTime, 'desc');
            toDisplayEncounters = _.slice(chronologicalEncounters, 0, this.props.showCount);
        } else {
            toDisplayEncounters = _.sortBy(this.props.encounters, (encounter) => encounter.encounterDateTime || encounter.cancelDateTime || encounter.earliestVisitDateTime);
        }
        // Plain rows, not the deprecated ListView: virtualization misbehaves nested in a ScrollView (see Observations).
        // showPartial callers are bounded by showCount / View-All; the rest render every row in one pass.
        const renderable = (<View>
            <View style={{flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.GreyContentBackground}}>
                {this.props.title && (
                    <Text style={Styles.dashboardSubsectionTitleText}>
                        {this.props.title}
                    </Text>
                )}
                {this.props.expandCollapseView && this.props.encounters.length > 3 ? this.renderViewAll(this.props.encounters) :
                    <View/>}
            </View>
            {(this.props.emptyTitle && _.isEmpty(toDisplayEncounters)) ? (
                <View style={styles.container}>
                    <Text style={{fontSize: Fonts.Medium}}>{this.props.emptyTitle}</Text>
                </View>
            ) : (
                <View/>
            )}
            {toDisplayEncounters.map((encounter, index) => (
                <View key={_.get(encounter, 'encounter.uuid') || _.get(encounter, 'uuid') || index}
                      style={[styles.container, encounter.expand && {backgroundColor: Colors.BrandLight}]}>
                    {this.props.expandCollapseView ?
                        <CollapsibleEncounter encountersInfo={encounter}
                                              onToggleAction={this.props.onToggleAction}
                                              renderTitleAndDetails={() => this.renderTitleAndDetails(encounter.encounter)}
                                              encounterActions={() => this.encounterActions(encounter.encounter)}
                                              cancelVisitAction={() => this.cancelVisitAction(encounter.encounter)}
                                              formType={this.props.formType}
                                              cancelFormType={this.props.cancelFormType}
                                              isEditAllowed={() => this.props.containsDrafts || this.isEditAllowed(encounter.encounter)}
                                              formElementGroupEditAction={this.props.onEditEncounterActionName}
                        />
                        : this.renderNormalView(encounter)}
                </View>
            ))}
        </View>);
        return (
            <View>
                {renderable}
                <FormShareActionSheet
                    visible={this.state.shareSheetVisible}
                    onClose={() => this._closeShareSheet()}
                    onSharePdf={() => this._shareEncounterAs("pdf")}
                    onShareText={() => this._shareEncounterAs("text")}
                    I18n={this.I18n}
                />
            </View>
        );
    }
}

export default PreviousEncounters;


const styles = StyleSheet.create({
    container: {
        // Card-internal content inset - deliberately its own fixed value, not tied to the
        // screen's outer edge-margin constant. This is padding *inside* the card (between its
        // border and its text), not the card's distance from the screen edge, so it shouldn't
        // move every time that outer margin is tuned.
        padding: 16,
        backgroundColor: Colors.WhiteContentBackground,
        marginVertical: 8,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: Colors.BorderDefault
    },
    viewAllContainer: {
        right: Distances.ScaledContentDistanceFromEdge,
        position: 'absolute',
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 8,
    },
    viewAllText: {
        paddingHorizontal: 7,
        paddingVertical: 2,
        color: Colors.ActionButtonColor,
    }
});
