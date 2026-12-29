import AbstractComponent from "../../framework/view/AbstractComponent";
import CHSContainer from "../common/CHSContainer";
import AppHeader from "../common/AppHeader";
import React, {Fragment} from "react";
import Reducers from "../../reducer";
import {
    CustomDashboardActionNames as Actions,
    dashboardOwnerKey,
    ownsStoreState,
    performCustomDashboardActionAndClearRefresh,
    performCustomDashboardActionAndRefresh,
    sceneFocusNeedsReload
} from "../../action/customDashboard/CustomDashboardActions";
import {
    SafeAreaView,
    ScrollView,
    StyleSheet,
    Text,
    ToastAndroid,
    TouchableNativeFeedback,
    TouchableOpacity,
    View
} from "react-native";
import _ from "lodash";
import DropDownPicker from "react-native-dropdown-picker";
import CustomDashboardTab from "./CustomDashboardTab";
import Line from "../common/Line";
import AppFlavour from "../../utility/AppFlavour";
import {DashboardSection, Privilege, ReportCard} from "openchs-models";
import TypedTransition from "../../framework/routing/TypedTransition";
import CHSNavigator from "../../utility/CHSNavigator";
import Colors from "../primitives/Colors";
import Fonts from "../primitives/Fonts";
import CustomActivityIndicator from "../CustomActivityIndicator";
import GlobalStyles from "../primitives/GlobalStyles";
import ApprovalListingView from "../../views/approval/ApprovalListingView";
import IndividualSearchResultPaginatedView from "../individual/IndividualSearchResultPaginatedView";
import IndividualListView from "../individuallist/IndividualListView";
import Styles from "../primitives/Styles";
import EntityService from "../../service/EntityService";
import CommentListView from "../comment/CommentListView";
import Path from "../../framework/routing/Path";
import TaskListView from "../task/TaskListView";
import CustomCardDetailView from "./CustomCardDetailView";
import FiltersViewV2 from "../filter/FiltersViewV2";
import ChecklistListingView from "../checklist/ChecklistListingView";
import {FilterActionNames} from '../../action/mydashboard/FiltersActionsV2';
import Distances from '../primitives/Distances';
import AppliedFiltersV2 from '../filter/AppliedFiltersV2';
import General from "../../utility/General";
import {CustomDashboardType} from "../../service/customDashboard/CustomDashboardService";
import MCIIcon from "react-native-vector-icons/MaterialCommunityIcons";
import {CardTileView} from './CardTileView';
import {CardListView} from './CardListView';
import UserInfoService from "../../service/UserInfoService";
import OrganisationConfigService from "../../service/OrganisationConfigService";
import DashboardFilterService from '../../service/reports/DashboardFilterService';
import PrivilegeService from "../../service/PrivilegeService";
import DatePicker from '../primitives/DatePicker';
import moment from 'moment';

const viewNameMap = {
    'ApprovalListingView': ApprovalListingView,
    'IndividualSearchResultPaginatedView': IndividualSearchResultPaginatedView,
    'IndividualListView': IndividualListView,
    'CommentListView': CommentListView,
    'ChecklistListingView': ChecklistListingView
};

function RefreshSection({I18n, onRefreshPressed, lastUpdatedOn}) {
    const refreshSectionStyle = {
        paddingLeft: 15,
        color: Styles.grey,
        fontSize: Styles.smallerTextSize,
        fontWeight: 'bold'
    };
    return <TouchableNativeFeedback onPress={() => onRefreshPressed()}>
        <View style={{
            backgroundColor: Colors.SubHeaderBackground,
            flexDirection: 'row',
            minHeight: 45,
            alignItems: 'center'
        }}>
            <Text style={refreshSectionStyle}>{I18n.t('lastRefreshedMessage', {dateTime: General.toNumericDateTimeFormat(lastUpdatedOn)})}</Text>
            <MCIIcon style={{fontSize: 30, color: Colors.RefreshIconColor}} name='refresh'/>
        </View>
    </TouchableNativeFeedback>;
}

function FilterSection({dispatcher, asOnDateValue, asOnDateFilter, I18n, onFilterPressed}) {

    const onAsOnDateChange = (date) => {
        // Until the reload after an opened dashboard points the filter state back, the state is not this screen's, and a
        // date set now would be looked up among the opened dashboard's filters.
        if (!dispatcher.ownsSharedDashboardState()) return;
        dispatcher.dispatchAction(FilterActionNames.ON_FILTER_UPDATE, {
            filter: asOnDateFilter, value: date
        });
        dispatcher.dispatchAction(FilterActionNames.BEFORE_APPLY_FILTER, {status: true});
        dispatcher.dispatchAction(FilterActionNames.APPLIED_FILTER, {navigateToDashboardView: _.noop});
        performCustomDashboardActionAndClearRefresh(dispatcher, Actions.FILTER_APPLIED);
    }

    const renderQuickDateOptions = (label, value, isFilled) => {
        const selectionStyle = isFilled ? CustomDashboardView.styles.quickDateButtonSelected : CustomDashboardView.styles.quickDateButtonUnselected;
        const textColor = {color: isFilled ? Colors.TextOnPrimaryColor : Colors.BrandPrimaryDark};
        return (
            <TouchableOpacity
                style={[CustomDashboardView.styles.quickDateButton, selectionStyle]}
                onPress={() => isFilled ? _.noop() : onAsOnDateChange(value)}
            >
                <Text style={[CustomDashboardView.styles.quickDateButtonText, textColor]}>{I18n.t(label)}</Text>
            </TouchableOpacity>
        )
    }

    const isToday = moment(asOnDateValue).isSame(moment(), "day");
    const isTomorrow = moment(asOnDateValue).isSame(moment().add(1, "day"), "day");

    return (<Fragment>
        <View>
            <View style={CustomDashboardView.styles.itemContent}>
                {asOnDateFilter && <Text style={CustomDashboardView.styles.labelText}>{I18n.t('asOnDate')}: </Text>}
                <View style={CustomDashboardView.styles.buttons}>
                    <TouchableNativeFeedback onPress={() => onFilterPressed()}>
                        <View style={CustomDashboardView.styles.filterButton}>
                            <MCIIcon name={'filter-variant'} style={CustomDashboardView.styles.filterIcon}/>
                            <Text style={CustomDashboardView.styles.filterText}>{I18n.t('filter')}</Text>
                        </View>
                    </TouchableNativeFeedback>
                    {asOnDateFilter && <DatePicker overridingStyle={CustomDashboardView.styles.buttonText}
                                                    nonRemovable={true} pickTime={false} dateValue={asOnDateValue}
                                                    onChange={onAsOnDateChange.bind(this)}/>}
                </View>
                {asOnDateFilter && <View style={CustomDashboardView.styles.quickDateRow}>
                    {renderQuickDateOptions('Today', new Date(), isToday)}
                    {renderQuickDateOptions('Tomorrow', moment().add(1, "day").toDate(), isTomorrow)}
                </View>}
            </View>
        </View>

    </Fragment>);
}

@Path('/customDashboardView')
class CustomDashboardView extends AbstractComponent {
    static styles = StyleSheet.create({
        itemContent: {
            flexDirection: 'column',
            paddingHorizontal: Distances.ScaledContentDistanceFromEdge,
            paddingTop: 14,
            paddingBottom: 18,
            elevation: 2,
            marginHorizontal: 5
        },
        buttons: {
            flexDirection: "row-reverse",
            alignItems: "center",
            justifyContent: "space-between",
        },
        filterButton: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: Colors.BrandLight,
            borderWidth: 1,
            borderColor: Colors.BrandPrimaryDark,
            borderRadius: 8,
            paddingHorizontal: 12,
            paddingVertical: 7
        },
        filterIcon: {
            fontSize: 16,
            color: Colors.BrandPrimaryDark,
            marginRight: 4
        },
        filterText: {
            color: Colors.BrandPrimaryDark,
            fontSize: Styles.smallTextSize,
            fontWeight: '600',
            textTransform: 'uppercase',
        },
        buttonText: {
            color: Styles.accentColor,
            fontSize: Styles.smallerTextSize,
            fontWeight: 'bold',
        },
        labelText: {
            color: Styles.grey,
            fontSize: Styles.smallerTextSize,
            fontWeight: 'bold',
            marginBottom: 10
        },
        quickDateRow: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            marginTop: 14
        },
        quickDateButton: {
            borderRadius: 8,
            borderWidth: 1,
            paddingHorizontal: 14,
            paddingVertical: 7,
            minWidth: 78,
            alignItems: 'center',
            justifyContent: 'center'
        },
        quickDateButtonSelected: {
            backgroundColor: Colors.BrandPrimaryDark,
            borderColor: Colors.BrandPrimaryDark
        },
        quickDateButtonUnselected: {
            backgroundColor: Colors.BrandLight,
            borderColor: Colors.BrandLight
        },
        quickDateButtonText: {
            fontSize: Styles.smallerTextSize,
            fontWeight: '600'
        }
    });

    static defaultProps = {
        showSearch: false
    };

    constructor(props, context) {
        super(props, context, Reducers.reducerKeys.customDashboard);
        // Local-only UI state (open/closed) for the dashboard picker below - separate from the
        // reducer-driven fields (dashboards, activeDashboardUUID etc.) refreshState() merges in,
        // since React's setState shallow-merges rather than replaces.
        this.state = {isDashboardPickerOpen: false};
    }

    viewName() {
        return 'CustomDashboardView';
    }

    UNSAFE_componentWillMount() {
        const {customDashboardType, dashboardUUID} = this.props;
        performCustomDashboardActionAndClearRefresh(this, Actions.ON_LOAD, {customDashboardType, dashboardUUID});
        super.UNSAFE_componentWillMount();
    }

    onViewDidMount() {
        this.unsubscribeSceneFocus = _.invoke(this.context, 'subscribeSceneDidFocus', (route) => this.onSceneFocus(route));
    }

    componentWillUnmount() {
        if (_.isFunction(this.unsubscribeSceneFocus)) this.unsubscribeSceneFocus();
        super.componentWillUnmount();
    }

    // Every dashboard screen shares one piece of dashboard state, and a dashboard opened from a tile takes it over.
    // Until the state is this screen's own again, the screen keeps showing its own dashboard, the back slide included.
    // If another screen takes the state while this one is in front, this one loads its own dashboard again. That
    // happens when a background full sync's reset empties the state and mounts Home underneath.
    refreshState() {
        if (ownsStoreState(this.sharedDashboardState().ownerKey, this.ownOwnerKey())) super.refreshState();
        if (this.inFrontWithoutItsState()) this.reloadWhileInFront();
    }

    // True when the scene in front is this screen's route and the shared state is not its own. A state nobody owns is
    // not its own, so the screen in front also reloads after a reset. The router's live focus is null during a
    // transition, so no screen counts as in front while one runs.
    inFrontWithoutItsState() {
        return sceneFocusNeedsReload(_.invoke(this.context, 'focusedRoute'), this.ownRoutePath(), this.sharedDashboardState().ownerKey, this.ownOwnerKey(), this.props.dashboardUUID);
    }

    // Waits two frames, as the focus path does, then reloads only if the screen is still mounted, still in front and
    // still without its state. One reload waits at a time, so a burst of store changes gives one reload.
    reloadWhileInFront() {
        if (this._inFrontReloadPending) return;
        this._inFrontReloadPending = true;
        requestAnimationFrame(() => requestAnimationFrame(() => {
            this._inFrontReloadPending = false;
            if (this._isUnmounted || !this.inFrontWithoutItsState()) return;
            this.reloadOwnDashboard();
        }));
    }

    // When the user comes back to this screen after an opened dashboard took the state over, the screen loads its own
    // dashboard again. It waits two frames, as a screen's first load does, so the back slide's last frame is painted
    // before the load blocks the JS thread (AbstractComponent, #2054).
    onSceneFocus(route) {
        const needsReload = () => sceneFocusNeedsReload(route, this.ownRoutePath(), this.sharedDashboardState().ownerKey, this.ownOwnerKey(), this.props.dashboardUUID);
        if (!needsReload()) return;
        requestAnimationFrame(() => requestAnimationFrame(() => {
            // Checked again with the router's live focus, as the in-front path does: a second back press starts the next
            // pop within these frames, and the screen would then reload while it slides away.
            if (this._isUnmounted || !needsReload() || !this.inFrontWithoutItsState()) return;
            this.reloadOwnDashboard();
        }));
    }

    // Loads this screen's dashboard on the tab the user left, then points the filter screen's state back at it, as a
    // tab change does: the applied-filters bar points it only when it mounts, and the opened dashboard's bar pointed it
    // at the opened dashboard. With no dashboard left to show, the screen shows no filters and there is nothing to point at.
    reloadOwnDashboard() {
        const {customDashboardType, dashboardUUID} = this.props;
        performCustomDashboardActionAndClearRefresh(this, Actions.ON_LOAD, {customDashboardType, dashboardUUID, activeDashboardUUID: this.dashboardToRestore});
        const {activeDashboardUUID} = this.sharedDashboardState();
        if (!_.isNil(activeDashboardUUID)) {
            this.dispatchAction(FilterActionNames.ON_LOAD, {dashboardUUID: activeDashboardUUID});
        }
    }

    // The route this screen sits on. LandingView passes its own for Home and the second tab, which it draws. The router
    // is not asked: its current path is stale when Home mounts during a pop, as when the header's home icon pops to the
    // top and switches LandingView to Home in the same tap.
    ownRoutePath() {
        return this.props.routePath || this.constructor.path();
    }

    // The owner key this screen's own load records in the shared dashboard state.
    ownOwnerKey() {
        return dashboardOwnerKey(this.props.customDashboardType, this.props.dashboardUUID);
    }

    sharedDashboardState() {
        return this.context.getStore().getState()[Reducers.reducerKeys.customDashboard];
    }

    // True when the shared dashboard state is this screen's or nobody's. False while another screen, such as an opened
    // dashboard, holds it.
    ownsSharedDashboardState() {
        return ownsStoreState(this.sharedDashboardState().ownerKey, this.ownOwnerKey());
    }

    onClearFilters() {
        performCustomDashboardActionAndClearRefresh(this, Actions.FILTER_CLEARED, {dashboardUUID: this.state.activeDashboardUUID});
    }

    onDashboardNamePress(uuid) {
        // Remembered, so a later reload comes back on the tab the user is on: after an opened dashboard, or after a
        // background sync while this screen is in front.
        this.dashboardToRestore = uuid;
        // Without the shared state the tap would land on another screen's state. The reload that is on its way, as this
        // screen is in front, lands on the remembered tab instead. A state nobody owns still counts.
        if (!ownsStoreState(this.sharedDashboardState().ownerKey, this.ownOwnerKey())) return;
        this.dispatchAction(FilterActionNames.ON_LOAD, {dashboardUUID: uuid});
        performCustomDashboardActionAndRefresh(this, Actions.ON_DASHBOARD_CHANGE, {dashboardUUID: uuid});
    }

    // In-page overlay (not MODAL) - the list drops down anchored right below the field instead of
    // taking over the whole screen. Rendered outside the ScrollView so the overlay isn't clipped.
    renderDashboardTabs() {
        return (
            <SafeAreaView style={{height: 50}}>
                <ScrollView horizontal style={{backgroundColor: Colors.cardBackgroundColor}}>
                    {_.map(this.state.dashboards, dashboard =>
                        <CustomDashboardTab
                            key={dashboard.uuid}
                            dashboard={dashboard}
                            activeDashboardUUID={this.state.activeDashboardUUID}
                            onDashboardNamePress={this.onDashboardNamePress.bind(this)}/>)}
                    {this.renderZeroResultsMessageIfNeeded()}
                </ScrollView>
            </SafeAreaView>
        );
    }

    renderDashboardPicker() {
        if (_.isEmpty(this.state.dashboards)) {
            return this.renderZeroResultsMessageIfNeeded();
        }
        if (_.size(this.state.dashboards) === 1) return null;
        const items = _.map(this.state.dashboards, dashboard => ({label: this.I18n.t(dashboard.name), value: dashboard.uuid}));
        return (
            <View style={styles.dashboardPickerContainer}>
                <DropDownPicker
                    items={items}
                    open={this.state.isDashboardPickerOpen}
                    setOpen={(open) => this.setState({isDashboardPickerOpen: open})}
                    value={this.state.activeDashboardUUID}
                    setValue={(callback) => this.onDashboardNamePress(callback(this.state.activeDashboardUUID))}
                    listMode={'SCROLLVIEW'}
                    scrollViewProps={{nestedScrollEnabled: true}}
                    maxHeight={280}
                    zIndex={1000}
                    zIndexInverse={1000}
                    placeholder={this.I18n.t('dashboards')}
                    style={styles.dashboardPickerStyle}
                    textStyle={styles.dashboardPickerText}
                    dropDownContainerStyle={styles.dashboardPickerDropdown}
                    listItemLabelStyle={styles.dashboardPickerText}
                    selectedItemLabelStyle={{color: Colors.BrandPrimaryDark, fontWeight: '600'}}
                    arrowIconStyle={{tintColor: Colors.BrandPrimaryDark}}
                    tickIconStyle={{tintColor: Colors.BrandPrimaryDark}}
                />
            </View>
        );
    }

    renderSectionName(name, description, viewType) {
        return viewType === DashboardSection.viewTypeName.Default ? null :
            <View>
                {name ? <Text style={styles.sectionNameTextStyle}>{this.I18n.t(name)}</Text> : null}
                {description ? <Text>{this.I18n.t(description)}</Text> : null}
            </View>
    }

    renderCards() {
        const splitNestedCards = (cardIter) => {
            const repeatTimes = cardIter.nested ? cardIter.countOfCards : 1;
            return Array(repeatTimes).fill(cardIter).map((card, i) => ({...card.toJSON(), itemKey: card.getCardId(i)}));
        }
        const activeDashboardSectionMappings = _.filter(this.state.reportCardSectionMappings, ({dashboardSection}) => this.state.activeDashboardUUID === dashboardSection.dashboard.uuid);
        const sectionWiseData = _.chain(activeDashboardSectionMappings)
            .groupBy(({dashboardSection}) => dashboardSection.uuid)
            .map((groupedData, sectionUUID) => {
                const section = this.getService(EntityService).findByUUID(sectionUUID, DashboardSection.schema.name);
                const cardsWithNestedContent = _.map(_.sortBy(groupedData, 'displayOrder'), ({card}) => card);
                const cards = _.flatMap(cardsWithNestedContent, splitNestedCards);
                return {section, cards};
            })
            .sortBy('section.displayOrder')
            .value();
        const onCardPressOp = _.debounce(this.onCardPress.bind(this), 500);

        const nonVoidedSectionWiseData = sectionWiseData.filter(item => item.section && !item.section.voided);

        const lastSectionIndex = nonVoidedSectionWiseData.length - 1;
        return (
            <View style={styles.container}>
                {_.map(nonVoidedSectionWiseData, ({section, cards}, sectionIndex) => (
                        <View key={section.uuid}>
                            <View style={styles.sectionContainer}>
                                {section.viewType !== DashboardSection.viewTypeName.Default &&
                                    this.renderSectionName(section.name, section.description, section.viewType, cards)}
                                <View style={section.viewType === 'Tile' ? styles.cardContainer : styles.listContainer}>
                                    {_.map(cards, (card, index) => {
                                        return section.viewType === 'Tile' ?
                                            <CardTileView key={card.itemKey} reportCard={card} I18n={this.I18n}
                                                          onCardPress={onCardPressOp}
                                                          index={index}
                                                          countResult={this.state.cardToCountResultMap[card.itemKey]}/> :
                                            <CardListView key={card.itemKey} reportCard={card} I18n={this.I18n}
                                                          onCardPress={onCardPressOp}
                                                          countResult={this.state.cardToCountResultMap[card.itemKey]}
                                                          index={index} isLastCard={index === cards.length - 1}/>;

                                    })}
                                </View>
                            </View>
                            {sectionIndex !== lastSectionIndex && <View style={styles.sectionDivider}/>}
                        </View>
                    )
                )}
            </View>
        )
    }

    onBackPress() {
        this.goBack();
    }

    // Actionable = subject type has attendance enabled and user has editSubject privilege.
    attendanceEligibility() {
        const privilegeService = this.context.getService(PrivilegeService);
        const editSubjectCriteria = `privilege.name = '${Privilege.privilegeName.editSubject}' AND privilege.entityType = '${Privilege.privilegeEntityType.subject}'`;
        const allowedSubjectTypeUUIDs = privilegeService.allowedEntityTypeUUIDListForCriteria(editSubjectCriteria, 'subjectTypeUuid');
        const hasAllPrivileges = privilegeService.hasAllPrivileges();
        return {
            isItemActionable: (individual) => {
                const subjectType = individual && individual.subjectType;
                if (!subjectType || !subjectType.attendanceEnabled) return false;
                return hasAllPrivileges || _.includes(allowedSubjectTypeUUIDs, subjectType.uuid);
            },
            disabledItemMessage: this.I18n.t("attendanceNotEnabledForSubjectType"),
        };
    }

    onCardPress(reportCardUUID) {
        // A press that arrives after another screen took the shared state, such as the second of two quick taps on a tile
        // that opened a dashboard, would act on that screen's state. It is ignored. A state nobody owns still counts.
        if (!ownsStoreState(this.sharedDashboardState().ownerKey, this.ownOwnerKey())) return;
        this.dispatchAction(Actions.LOAD_INDICATOR, {loading: true});
        return setTimeout(() => this.dispatchAction(Actions.ON_CARD_PRESS, {
            reportCardUUID,
            goToTaskLists: (taskTypeType, reportFilters) => {
                TypedTransition.from(this).with({
                    taskTypeType: taskTypeType,
                    backFunction: this.onBackPress.bind(this),
                    indicatorActionName: Actions.LOAD_INDICATOR,
                    reportFilters: reportFilters
                }).to(TaskListView);
            },
            onDismissLoading: () => {
                this.dispatchAction(Actions.LOAD_INDICATOR, {loading: false});
            },
            onGoToSourceScreen: () => {
                General.logDebug('CustomDashboardView', 'onGoToSourceScreen - navigating home');
                this.dispatchAction(Actions.LOAD_INDICATOR, {loading: false});
                CHSNavigator.goHome(this);
            },
            onShowSubjectAction: (individual) => {
                this.dispatchAction(Actions.LOAD_INDICATOR, {loading: false});
                CHSNavigator.navigateToProgramEnrolmentDashboardView(this, individual.uuid);
            },
            onDoVisitAction: (encounter, enrolmentOrIndividual, onActionCompletion) => {
                General.logDebug('CustomDashboardView', `onDoVisitAction - onActionCompletion=${onActionCompletion}, encounter=${encounter?.uuid}`);
                this.dispatchAction(Actions.LOAD_INDICATOR, {loading: false});
                const onSaveCallback = onActionCompletion === ReportCard.onActionCompletionTypes.goToSourceScreen
                    ? (source) => {
                        General.logDebug('CustomDashboardView', 'onDoVisitAction - save callback: navigating back to dashboard (goToSourceScreen)');
                        CHSNavigator.navigateBackAfterDoVisit(source);
                    }
                    : null;
                General.logDebug('CustomDashboardView', `onDoVisitAction - onSaveCallback is ${onSaveCallback ? 'custom (back to dashboard)' : 'null (default subject profile)'}`);
                CHSNavigator.proceedEncounter(encounter, enrolmentOrIndividual, onSaveCallback, this);
            },
            onNoPlannedVisit: () => {
                this.dispatchAction(Actions.LOAD_INDICATOR, {loading: false});
                ToastAndroid.show(this.I18n.t('noPlannedEncounters'), ToastAndroid.SHORT);
            },
            onDoVisitListResults: (results, reportCard, displayName, onActionCompletion) => {
                General.logDebug('CustomDashboardView', `onDoVisitListResults - ${results.length} results, onActionCompletion=${onActionCompletion}`);
                const onSaveCallback = onActionCompletion === ReportCard.onActionCompletionTypes.goToSourceScreen
                    ? (source) => {
                        General.logDebug('CustomDashboardView', 'onDoVisitListResults - save callback: navigating back to listing screen (goToSourceScreen)');
                        CHSNavigator.navigateBackAfterDoVisit(source);
                    }
                    : null;
                General.logDebug('CustomDashboardView', `onDoVisitListResults - onSaveCallback is ${onSaveCallback ? 'custom (back to list)' : 'null (default subject profile)'}`);
                TypedTransition.from(this).with({
                    indicatorActionName: Actions.LOAD_INDICATOR,
                    headerTitle: _.truncate(displayName || reportCard.name, {'length': 30}),
                    results: results,
                    totalSearchResultsCount: results.length,
                    reportCardUUID,
                    backFunction: this.onBackPress.bind(this),
                    onSaveCallback,
                }).to(viewNameMap['IndividualListView'], true);
            },
            onCustomRecordCardResults: (results, status, viewName, approvalStatus_status, reportFilters, reportCard, displayName) => {
                const isMarkAttendance = reportCard.isActionMarkAttendance();
                const attendanceEligibility = isMarkAttendance ? this.attendanceEligibility() : null;
                // Checklist results are a {individual, checklistItemNames} object, not a list.
                const resultCount = _.isNil(results.length) ? _.size(_.get(results, 'individual')) : results.length;
                TypedTransition.from(this).with({
                    reportFilters: reportFilters,
                    approvalStatus_status: approvalStatus_status,
                    indicatorActionName: Actions.LOAD_INDICATOR,
                    headerTitle: _.truncate(displayName || reportCard.name, {'length': 30}) || status,
                    results: results,
                    totalSearchResultsCount: resultCount,
                    reportCardUUID,
                    listType: status,
                    backFunction: this.onBackPress.bind(this),
                    onIndividualSelection: isMarkAttendance
                        ? (source, individual) => CHSNavigator.navigateToMarkAttendance(
                            source, individual, reportCard.actionDetailAttendanceType,
                            moment().format("YYYY-MM-DD"), reportCard.onActionCompletion)
                        : (source, individual) => CHSNavigator.navigateToProgramEnrolmentDashboardView(source, individual.uuid),
                    isItemActionable: attendanceEligibility ? attendanceEligibility.isItemActionable : undefined,
                    disabledItemMessage: attendanceEligibility ? attendanceEligibility.disabledItemMessage : undefined,
                    onApprovalSelection: (source, entity) => CHSNavigator.navigateToApprovalDetailsView(source, entity),
                }).to(viewNameMap[viewName], true);
            },
            onFullyCustomCardPress: (reportCard, ruleInputArray, displayName) => {
                this.dispatchAction(Actions.LOAD_INDICATOR, {loading: false});
                // Taken once, here. The store is not read later: after the first back from an opened dashboard it still
                // holds that dashboard, and a second link would remember the wrong tab.
                const sourceDashboardUUID = this.state.activeDashboardUUID;
                TypedTransition.from(this).with({
                    reportCard,
                    customCardConfig: reportCard.customCardConfig,
                    ruleInputArray,
                    displayName,
                    sourceDashboardUUID,
                    onOpenDashboard: (fromView, target) => {
                        this.dashboardToRestore = sourceDashboardUUID;
                        openDashboardFrom(fromView, target);
                    },
                }).to(CustomCardDetailView, true);
            },
            onOpenDashboard: (targetDashboardUUID) => {
                this.dispatchAction(Actions.LOAD_INDICATOR, {loading: false});
                // The opened dashboard takes over the shared dashboard state, so note which dashboard to put back.
                this.dashboardToRestore = this.context.getStore().getState()[Reducers.reducerKeys.customDashboard].activeDashboardUUID;
                openDashboardFrom(this, targetDashboardUUID);
            },
            onDashboardNotAvailable: () => {
                this.dispatchAction(Actions.LOAD_INDICATOR, {loading: false});
                ToastAndroid.show(this.I18n.t('dashboardNotAvailableToUser'), ToastAndroid.SHORT);
            }
        }), 0);
    }

    renderZeroResultsMessageIfNeeded() {
        if (_.size(this.state.dashboards) === 0)
            return <Text style={[{marginLeft: 20}, GlobalStyles.emptyListPlaceholderText]}>{this.I18n.t('dashboardsNotAvailable')}</Text>;
        else
            return (<View/>);
    }

    onFilterPressed() {
        // Until the reload after an opened dashboard points the state back, the state is not this screen's. Applying the
        // filters chosen on the Filter screen would then clear the opened dashboard's counts instead of this one's.
        if (!this.ownsSharedDashboardState()) return;
        const {activeDashboardUUID} = this.state;
        TypedTransition.from(this)
            .with({
                dashboardUUID: activeDashboardUUID,
                onFilterChosen: (ruleInputArray) => performCustomDashboardActionAndClearRefresh(this, Actions.FILTER_APPLIED, {
                    ruleInput: {ruleInputArray: ruleInputArray},
                    filterApplied: true
                })
            }).to(FiltersViewV2, true);
    }

    onRefreshPressed() {
        // The refresh would clear the counts of the dashboard the state holds, which until the reload is the opened one.
        if (!this.ownsSharedDashboardState()) return;
        performCustomDashboardActionAndClearRefresh(this, Actions.FORCE_REFRESH);
    }

    render() {
        General.logDebug("CustomDashboardView", "render");

        const settings = this.getService(UserInfoService).getUserSettingsObject();
        const {hideBackButton, startSync, renderSync, icon, customDashboardType, onSearch, showSearch, dashboardUUID} = this.props;
        // A screen opened for one dashboard shows that dashboard alone: titled with its own name, with no welcome
        // message and no tab strip to switch to another dashboard. An empty uuid counts as none, as it does when
        // ON_LOAD loads the dashboards.
        const isSingleDashboard = !_.isEmpty(dashboardUUID);
        const isTanuh = AppFlavour.isTanuh();
        const showDashboardSwitcher = !isSingleDashboard && (_.isNil(customDashboardType) || customDashboardType === CustomDashboardType.None);
        const {hasFiltersSet, loading} = this.state;
        const dashboardFilterService = this.getService(DashboardFilterService);

        let filterConfigs, asOnDateFilterUUID, asOnDateFilter, asOnDateFilterValue, filters, dashboard;
        const hasDashboards = this.state.dashboards.length !== 0 && !_.isNil(this.state.activeDashboardUUID);
        if (hasDashboards) {
            dashboard = this.state.dashboards.find((x) => x.uuid === this.state.activeDashboardUUID);
            filters = dashboardFilterService.getFilters(dashboard.uuid);
            filterConfigs = dashboardFilterService.getFilterConfigsForDashboard(dashboard.uuid);
            asOnDateFilterUUID = _.findKey(filterConfigs, entity => entity.isAsOnDateFilter());
            asOnDateFilter = _.find(filters, ({uuid}) => uuid === asOnDateFilterUUID);
            asOnDateFilterValue = (asOnDateFilterUUID && this.state.customDashboardFilters[asOnDateFilterUUID])
                ? this.state.customDashboardFilters[asOnDateFilterUUID] : new Date();
        }

        const showWelcomeMessage = !isSingleDashboard && this.context.getService(OrganisationConfigService).isGuideUserToRegisterButtonOn();
        const ownName = isSingleDashboard ? _.get(dashboard, 'name') : undefined;
        const title = showWelcomeMessage
            ? this.I18n.t('welcomeMessage', {userName: this.context.getService(UserInfoService).getUserInfo().getDisplayUsername()?.split(' ')[0]})
            : this.I18n.t(this.props.title || ownName || 'dashboards');

        return (
            <CHSContainer style={{
                marginBottom: Styles.ContentDistanceFromEdge
            }}>
                <AppHeader title={title}
                           hideBackButton={hideBackButton}
                           startSync={startSync}
                           renderSync={renderSync}
                           icon={icon}
                           hideIcon={_.isNil(icon)}
                           renderSearch={showSearch}
                           onSearch={onSearch}
                />
                {isTanuh && showDashboardSwitcher && this.renderDashboardPicker()}
                <ScrollView contentContainerStyle={{paddingBottom: Distances.BottomTabBarClearance}}>
                    {!isTanuh && <Line/>}
                    {!isTanuh && showDashboardSwitcher && this.renderDashboardTabs()}
                    {isSingleDashboard && !hasDashboards && this.renderZeroResultsMessageIfNeeded()}
                    {hasDashboards && <>
                        <View style={{display: "flex", flexDirection: "row", flex: 1, justifyContent: "space-between"}}>
                            <View style={{flex: 0.65}}>
                                {settings.autoRefreshDisabled && !_.isNil(this.state.resultUpdatedAt) &&
                                    <RefreshSection I18n={this.I18n}
                                                    onRefreshPressed={() => this.onRefreshPressed()}
                                                    lastUpdatedOn={this.state.resultUpdatedAt}/>}
                            </View>
                        </View>
                        <CustomActivityIndicator loading={loading}/>
                        <View>
                            {this.state.filtersPresent &&
                                <FilterSection dispatcher={this} asOnDateValue={asOnDateFilterValue}
                                               asOnDateFilter={asOnDateFilter} I18n={this.I18n}
                                               onFilterPressed={() => this.onFilterPressed()}/>}
                        </View>
                        <AppliedFiltersV2 dashboardUUID={this.state.activeDashboardUUID}
                                          postClearAction={() => this.onClearFilters()}
                                          canClearFilter={() => this.ownsSharedDashboardState()}
                                          dashboard={dashboard}
                                          hasFiltersSet={hasFiltersSet}
                                          selectedFilterValues={this.state.customDashboardFilters}
                                          filterConfigs={filterConfigs}
                                          filterUUIDsToIgnore={[]}
                        />
                        {this.renderCards()}
                    </>}
                    {this.props.bottomInset > 0 && <View style={{height: this.props.bottomInset}}/>}
                </ScrollView>
            </CHSContainer>
        );
    }
}

// The screen a dashboard tile opens: one dashboard on its own, given as the prop `dashboardUUID`. It has its own
// path because the router reuses the screen underneath when the same path is pushed twice, so the opened dashboard
// would show the dashboard it was opened from. It sits in this file because CustomDashboardView opens it, and a
// file of its own would import this one back.
@Path('/openedDashboardView')
export class OpenedDashboardView extends CustomDashboardView {
    viewName() {
        return 'OpenedDashboardView';
    }
}

// Opens the dashboard a tile or a Custom Design Card's page points at. From an opened dashboard it replaces that screen
// rather than adding another, so back returns to the screen the first opened dashboard was opened from: the dashboard
// with the tile, or the card's page.
export function openDashboardFrom(view, targetDashboardUUID) {
    const replace = !_.isEmpty(view.props.dashboardUUID);
    TypedTransition.from(view).with({dashboardUUID: targetDashboardUUID}).to(OpenedDashboardView, true, replace);
}

const styles = StyleSheet.create({
    dashboardPickerContainer: {
        paddingHorizontal: Distances.ScaledContentDistanceFromEdge,
        paddingTop: 24,
        paddingBottom: 16,
        zIndex: 10
    },
    dashboardPickerStyle: {
        minHeight: 48,
        borderWidth: 1,
        borderColor: Colors.BrandPrimary,
        borderRadius: 8,
        backgroundColor: Colors.WhiteContentBackground
    },
    dashboardPickerDropdown: {
        borderWidth: 1,
        borderColor: Colors.BrandPrimary,
        borderRadius: 8,
        backgroundColor: Colors.WhiteContentBackground
    },
    dashboardPickerText: {
        fontSize: Fonts.Normal,
        color: Colors.TextPrimaryDark
    },
    container: {
        marginHorizontal: Distances.ScaledContentDistanceFromEdge,
        marginBottom: Styles.ContentDistanceFromEdge
    },
    sectionContainer: {
        marginVertical: Styles.ContentDistanceWithinContainer,
        flexDirection: 'column'
    },
    sectionDivider: {
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: Colors.BorderDefault
    },
    sectionNameTextStyle: {
        fontSize: Styles.smallTextSize,
        fontStyle: 'normal',
        fontWeight: '400',
        color: Colors.TextPrimaryDark
    },
    cardContainer: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'flex-start',
        marginBottom: 16,
        paddingBottom: 16
    },
    listContainer: {
        marginTop: 16
    }
});

export default CustomDashboardView
