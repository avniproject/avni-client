import _ from "lodash";
import CustomDashboardService, {CustomDashboardType, isDashboardAvailableToUser} from "../../service/customDashboard/CustomDashboardService";
import DashboardSectionCardMappingService from "../../service/customDashboard/DashboardSectionCardMappingService";
import EntityService from "../../service/EntityService";
import {ReportCard, Encounter, ProgramEncounter, ReportCardResult, Individual} from "openchs-models";
import ReportCardService, {isCustomCardCount} from "../../service/customDashboard/ReportCardService";
import General from "../../utility/General";
import ErrorUtil from "../../framework/errorHandling/ErrorUtil";
import DashboardFilterService from "../../service/reports/DashboardFilterService";
import MessageService from "../../service/MessageService";
import CustomDashboardCacheService from "../../service/CustomDashboardCacheService";
import UserInfoService from "../../service/UserInfoService";
import Colors from "../../views/primitives/Colors";

export function findScheduledEncounters(enrolmentOrIndividual, encounterType) {
    return _.filter(enrolmentOrIndividual.encounters, enc =>
        !enc.voided && enc.encounterType.uuid === encounterType.uuid &&
        !_.isNil(enc.earliestVisitDateTime) && _.isNil(enc.encounterDateTime) && _.isNil(enc.cancelDateTime));
}

function getEnrolmentOrIndividual(individual, reportCard) {
    const actionProgram = reportCard.actionDetailProgram;
    if (actionProgram) {
        return _.find(individual.enrolments, e => !e.voided && e.program.uuid === actionProgram.uuid && e.isActive);
    }
    return individual;
}

function findOrCreateEncounter(enrolmentOrIndividual, individual, actionEncounterType, isScheduled) {
    if (!enrolmentOrIndividual) return null;
    if (isScheduled) {
        const scheduled = findScheduledEncounters(enrolmentOrIndividual, actionEncounterType);
        return scheduled.length > 0 ? scheduled[0] : null;
    }
    const isProgramEncounter = enrolmentOrIndividual.uuid !== individual.uuid;
    return isProgramEncounter
        ? ProgramEncounter.createScheduled(actionEncounterType, enrolmentOrIndividual)
        : Encounter.createScheduled(actionEncounterType, enrolmentOrIndividual);
}

function buildVisitInfo(individual, encounter, actionEncounterType) {
    const visitName = encounter
        ? [{visit: [actionEncounterType.name], encounter: encounter, color: Colors.AccentColor}]
        : [];
    return {
        individual: individual,
        visitInfo: {uuid: individual.uuid, visitName: visitName, sortingBy: encounter ? (encounter.earliestVisitDateTime || new Date(0)) : null}
    };
}

function isArrayLikeResult(result) {
    return Array.isArray(result) || (result && typeof result[Symbol.iterator] === 'function');
}

function extractValidIndividuals(result) {
    return _.filter(_.map(result, item => item.individual || item), ind => ind && ind.uuid);
}

function getDoVisitFilteredCount(reportCard, result, countResult) {
    if (!isArrayLikeResult(result)) return countResult;
    const doVisitResult = extractValidIndividuals(result);
    const filteredCount = ReportCardResult.create(doVisitResult.length, null, doVisitResult.length > 0);
    filteredCount.cardName = countResult.cardName;
    filteredCount.cardColor = countResult.cardColor;
    filteredCount.textColor = countResult.textColor;
    return filteredCount;
}

// A card with the Open dashboard action opens its dashboard whatever its query returns, so its number is tappable
// unless the result is an error. An error is made untappable here, because the tile built for a query that failed
// arrives marked tappable. `clickable` is transient, outside the ReportCardResult and NestedReportCardResult
// schemas, so setting it on a result that is later saved to the cache stores nothing.
function makeOpenDashboardResultTappable(reportCard, result) {
    if (reportCard.isActionOpenDashboard() && !_.isNil(result)) result.clickable = !result.hasErrorMsg;
}

// A saved count comes back from the cache tappable and not an error, so a failed Open dashboard count saved by an
// earlier build would open the dashboard. It is known by the two lines a failed query's tile carries
// (RuleEvaluationService.executeDashboardCardRule), in the language they were saved in.
function isSavedOpenDashboardFailure(reportCard, savedResult, I18n) {
    return reportCard.isActionOpenDashboard() && !_.isNil(savedResult)
        && savedResult.primaryValue === I18n.t("Error") && savedResult.secondaryValue === I18n.t("queryExecutionError");
}

// A failed Open dashboard count is not saved: read back from the cache it would show as tappable. Any error flag counts,
// as it does for the arrow.
const isFailedOpenDashboardCount = (reportCard, result) => reportCard.isActionOpenDashboard() && !!_.get(result, "hasErrorMsg");

// The tiles of a card whose count failed outside its query: one error tile, or one per nested card. Not tappable.
function setCountErrorTiles(cardToCountResultMap, reportCard, I18n) {
    if (reportCard.nested) {
        reportCard.createNestedErrorResults(I18n.t("Error"), I18n.t("queryExecutionError")).forEach((result, index) => {
            result.clickable = false;
            cardToCountResultMap[reportCard.getCardId(index)] = result;
        });
    } else {
        const result = ReportCardResult.create(I18n.t("Error"), I18n.t("queryExecutionError"), false, true);
        result.clickable = false;
        cardToCountResultMap[reportCard.getCardId()] = result;
    }
}

function getReportsCards(dashboardUUID, context) {
    return context.get(DashboardSectionCardMappingService).getAllCardsForDashboard(dashboardUUID);
}

function filterUpdated(context, state) {
    const customDashboardCacheService = context.get(CustomDashboardCacheService);
    customDashboardCacheService.clearResults(state.activeDashboardUUID);
    return state;
}

function loadCurrentDashboardInfo(context, state) {
    const loadInfoStartTime = new Date();
    General.logDebug('CustomDashboardActions', `loadCurrentDashboardInfo started for dashboard: ${state.activeDashboardUUID}`);
    
    const dashboardFilterService = context.get(DashboardFilterService);
    state.filtersPresent = dashboardFilterService.areFiltersPresent(state.activeDashboardUUID);
    const {selectedFilterValues, dashboardCache} = context.get(CustomDashboardService).getDashboardData(state.activeDashboardUUID);
    state.customDashboardFilters = selectedFilterValues;
    if (state.activeDashboardUUID) {
        const cardsStartTime = new Date();
        state.reportCardSectionMappings = getReportsCards(state.activeDashboardUUID, context);
        General.logDebug('CustomDashboardActions', `getReportsCards took ${new Date() - cardsStartTime} ms, found ${state.reportCardSectionMappings?.length || 0} cards`);
        state.hasFiltersSet = dashboardCache.filterApplied;
    }
    General.logDebug('CustomDashboardActions', `loadCurrentDashboardInfo completed in ${new Date() - loadInfoStartTime} ms`);
    return state;
}

function getViewName(standardReportCardType, opensApprovalList) {
    switch (true) {
        case opensApprovalList :
            return 'ApprovalListingView';
        case _.isNil(standardReportCardType) :
            return 'IndividualSearchResultPaginatedView';
        case standardReportCardType.isApprovalType() :
            return 'ApprovalListingView';
        case standardReportCardType.isDefaultType() :
            return 'IndividualListView';
        case standardReportCardType.isCommentType() :
            return 'CommentListView';
        case standardReportCardType.isTaskType() :
            return 'TaskListView';
        case standardReportCardType.isChecklistType():
            return 'ChecklistListingView';
    }
}

// Names the screen that the shared dashboard state belongs to: the kind of dashboard it was asked for
// and, when it was asked for one dashboard on its own, which one. A missing type counts as None.
export function dashboardOwnerKey(customDashboardType, dashboardUUID) {
    return `${_.defaultTo(customDashboardType, CustomDashboardType.None)}|${_.defaultTo(dashboardUUID, '')}`;
}

// Whether a dashboard screen loads its own dashboard again when a route comes into focus: only when the route is its
// own and another screen has taken the shared dashboard state. A screen that does not know its own route never does.
// Opened dashboards all share one path, so a screen that shows one dashboard names it, and a route that names
// another dashboard is not its own. Otherwise two opened dashboards on the stack reload each other for ever.
export function sceneFocusNeedsReload(focusedRoute, ownRoutePath, currentOwnerKey, ownOwnerKey, ownDashboardUUID) {
    if (_.isNil(ownRoutePath) || _.get(focusedRoute, 'path') !== ownRoutePath) return false;
    const focusedDashboardUUID = _.get(focusedRoute, 'queryParams.dashboardUUID');
    if (!_.isUndefined(ownDashboardUUID) && !_.isUndefined(focusedDashboardUUID) && focusedDashboardUUID !== ownDashboardUUID) return false;
    return currentOwnerKey !== ownOwnerKey;
}

// Whether a dashboard screen shows the shared dashboard state: when it is the screen's own, or nobody's yet.
export function ownsStoreState(storeOwnerKey, ownOwnerKey) {
    return _.isNil(storeOwnerKey) || storeOwnerKey === ownOwnerKey;
}

// One chosen dashboard on its own when the screen names one, otherwise the dashboards of its type.
// A chosen dashboard that is missing or voided loads nothing, and never falls back to the type's list.
function loadDashboards(dashboardService, action) {
    if (_.isEmpty(action.dashboardUUID)) {
        return dashboardService.getDashboards(action.customDashboardType);
    }
    const dashboard = dashboardService.findByUUID(action.dashboardUUID);
    if (_.isNil(dashboard) || dashboard.voided) {
        General.logDebug('CustomDashboardActions', `onLoad - requested dashboard ${action.dashboardUUID} is ${_.isNil(dashboard) ? 'missing' : 'voided'}, loading nothing`);
        return [];
    }
    return [dashboard];
}

// The tab to restore when it is in the loaded list, otherwise the first dashboard.
function chooseActiveDashboardUUID(dashboards, restoreUUID) {
    const restored = _.isNil(restoreUUID) ? null : _.find(dashboards, dashboard => _.get(dashboard, 'uuid') === restoreUUID);
    return _.get(restored || _.head(dashboards), 'uuid');
}

class CustomDashboardActions {
    static getInitialState(context) {
        return {
            loading: false,
            reportCardSectionMappings: [],
            cardToCountResultMap: {},
            resultUpdatedAt: null,
            filtersPresent: false,
            hasFiltersSet: false,
            activeDashboardUUID: null,
            customDashboardFilters: [],
            ownerKey: null
        };
    }

    // loads dashboard without the data for cards
    static onLoad(state, action, context) {
        const startTime = new Date();
        General.logDebug('CustomDashboardActions', `onLoad started - customDashboardType: ${action.customDashboardType}, currentActiveDashboard: ${state.activeDashboardUUID}`);
        let newState = {...state};
        newState.ownerKey = dashboardOwnerKey(action.customDashboardType, action.dashboardUUID);
        const dashboardService = context.get(CustomDashboardService);
        const dashboards = loadDashboards(dashboardService, action);
        newState.dashboards = dashboards;
        newState.activeDashboardUUID = chooseActiveDashboardUUID(dashboards, action.activeDashboardUUID);
        if (state.dashboardUUID !== newState.activeDashboardUUID) {
            General.logDebug('CustomDashboardActions', `onLoad - Clearing cardToCountResultMap due to dashboard change: ${state.dashboardUUID} -> ${newState.activeDashboardUUID}`);
            newState.cardToCountResultMap = {};
        }

        if (newState.dashboards.length === 0) {
            General.logDebug('CustomDashboardActions', `onLoad completed - no dashboards found, took ${new Date() - startTime} ms`);
            return newState;
        }

        const result = loadCurrentDashboardInfo(context, newState);
        General.logDebug('CustomDashboardActions', `onLoad completed - activeDashboard: ${result.activeDashboardUUID}, took ${new Date() - startTime} ms`);
        return result;
    }

    // loads dashboard without the data for cards
    static onDashboardChange(state, action, context) {
        const startTime = new Date();
        General.logDebug('CustomDashboardActions', `onDashboardChange started - from: ${state.activeDashboardUUID}, to: ${action.dashboardUUID}`);
        let newState = {...state};
        if (action.dashboardUUID !== state.activeDashboardUUID) {
            General.logDebug('CustomDashboardActions', `onDashboardChange - Clearing cardToCountResultMap due to dashboard change: ${state.activeDashboardUUID} -> ${action.dashboardUUID}`);
            newState.cardToCountResultMap = {};
        }
        newState.activeDashboardUUID = action.dashboardUUID;
        const result = loadCurrentDashboardInfo(context, newState);
        General.logDebug('CustomDashboardActions', `onDashboardChange completed - activeDashboard: ${result.activeDashboardUUID}, took ${new Date() - startTime} ms`);
        return result;
    }

    // This action is responsible for loading data for multiple views. If any of the views have to be updated then this mega action has to be invoked and duplicating the callback implementation on the action. We have to break this action into smaller actions for each view. Starting with task here, which is why it invokes a different callback and the service doesn't handle task.
    static onCardPress(state, action, context) {
        const cardPressStartTime = new Date();
        General.logDebug('CustomDashboardActions', `onCardPress started - reportCardUUID: ${action.reportCardUUID}, activeDashboard: ${state.activeDashboardUUID}`);
        const newState = {...state};
        const itemKey = action.reportCardUUID;
        const rcUUID = context.get(ReportCardService).getPlainUUIDFromCompositeReportCardUUID(action.reportCardUUID);
        const reportCard = context.get(EntityService).findByUUID(rcUUID, ReportCard.schema.name);
        General.logDebug('CustomDashboardActions', `onCardPress - loaded card "${reportCard.name}" from DB: action=${reportCard.action}, onActionCompletion=${reportCard.onActionCompletion}`);
        const {selectedFilterValues} = context.get(CustomDashboardService).getDashboardData(state.activeDashboardUUID);
        const ruleInputArray = context.get(DashboardFilterService).toRuleInputObjects(state.activeDashboardUUID, selectedFilterValues);

        reportCard.itemKey = itemKey;
        if (reportCard.isFullyCustom()) {
            General.logDebug('CustomDashboardActions', `onCardPress - Fully custom card tapped: ${reportCard.name}`);
            const countResult = state.cardToCountResultMap[itemKey];
            const displayName = (countResult && countResult.cardName) || reportCard.name;
            setTimeout(() => action.onFullyCustomCardPress(reportCard, ruleInputArray, displayName), 0);
        } else if (reportCard.isActionOpenDashboard() && !!_.get(state.cardToCountResultMap, [itemKey, "hasErrorMsg"])) {
            // A tile whose count failed opens nothing, even if a tap reaches here.
            General.logDebug('CustomDashboardActions', `onCardPress - Open dashboard card "${reportCard.name}": its count failed, so nothing opens`);
            setTimeout(() => action.onDismissLoading(), 0);
        } else if (reportCard.isActionOpenDashboard()) {
            // Opens another dashboard, so no card result is computed and nothing here reaches the subject dashboard.
            const targetDashboardUUID = reportCard.actionDetailDashboardUUID;
            const customDashboardService = context.get(CustomDashboardService);
            // A card with no target counts as not visible. A nil is checked on its own, so it can never match a dashboard.
            const targetVisible = isDashboardAvailableToUser(customDashboardService, targetDashboardUUID);
            if (targetVisible) {
                General.logDebug('CustomDashboardActions', `onCardPress - Open dashboard card "${reportCard.name}": opening ${targetDashboardUUID} from ${state.activeDashboardUUID}`);
                customDashboardService.carryFiltersOver(state.activeDashboardUUID, targetDashboardUUID);
                setTimeout(() => action.onOpenDashboard(targetDashboardUUID), 0);
            } else {
                General.logDebug('CustomDashboardActions', `onCardPress - Open dashboard card "${reportCard.name}": target ${targetDashboardUUID} is not available to this user`);
                setTimeout(() => action.onDashboardNotAvailable(), 0);
            }
        } else if (reportCard.isStandardTaskType()) {
            General.logDebug('CustomDashboardActions', `onCardPress - Navigating to task lists for ${reportCard.name}, took ${new Date() - cardPressStartTime} ms`);
            action.goToTaskLists(reportCard.standardReportCardType.getTaskTypeType(), ruleInputArray);
        } else {
            const resultStartTime = new Date();
            const {result, status} = context.get(ReportCardService).getReportCardResult(reportCard, ruleInputArray);
            General.logDebug('CustomDashboardActions', `onCardPress - getReportCardResult for ${reportCard.name} took ${new Date() - resultStartTime} ms`);

            const standardReportCardType = reportCard.standardReportCardType;
            // An Approve or Reject card with no state falls back to the ordinary list.
            const approvalStatus = reportCard.getApprovalStatusForCard();
            const opensApprovalList = standardReportCardType ? standardReportCardType.isApprovalType() : !_.isNil(approvalStatus);
            const viewName = getViewName(standardReportCardType, opensApprovalList);
            const countResult = state.cardToCountResultMap[itemKey];
            const displayName = (countResult && countResult.cardName) || reportCard.name;
            const isArrayLike = isArrayLikeResult(result);
            // Checklist results are an object keyed by individual/checklistItemNames, not a list.
            const isChecklistCard = standardReportCardType && standardReportCardType.isChecklistType();
            if (reportCard.isActionDoVisit() && isArrayLike) {
                const doVisitResult = extractValidIndividuals(result);
                const onActionCompletion = reportCard.onActionCompletion;
                General.logDebug('CustomDashboardActions', `onCardPress - DoVisit card "${reportCard.name}": doVisitResult.length=${doVisitResult.length}, onActionCompletion=${onActionCompletion}`);
                if (doVisitResult.length === 1) {
                    General.logDebug('CustomDashboardActions', `onCardPress - Single subject with DoVisit, navigating to encounter form; onActionCompletion=${onActionCompletion}`);
                    const ind = doVisitResult[0];
                    const enrolmentOrIndividual = getEnrolmentOrIndividual(ind, reportCard);
                    const encounter = findOrCreateEncounter(enrolmentOrIndividual, ind, reportCard.actionDetailEncounterType, reportCard.isScheduledVisitType());
                    if (_.isNil(encounter)) {
                        General.logDebug('CustomDashboardActions', `onCardPress - DoVisit: no planned visit or no active enrolment for ${ind.uuid}`);
                        setTimeout(() => action.onNoPlannedVisit(), 0);
                    } else {
                        setTimeout(() => action.onDoVisitAction(encounter, enrolmentOrIndividual, onActionCompletion), 0);
                    }
                } else if (doVisitResult.length > 0) {
                    General.logDebug('CustomDashboardActions', `onCardPress - Multiple subjects (${doVisitResult.length}) with DoVisit, showing list; onActionCompletion=${onActionCompletion}`);
                    const actionEncounterType = reportCard.actionDetailEncounterType;
                    const isScheduled = reportCard.isScheduledVisitType();
                    const doVisitListResult = doVisitResult.map(ind => {
                        const enrolmentOrIndividual = getEnrolmentOrIndividual(ind, reportCard);
                        const encounter = findOrCreateEncounter(enrolmentOrIndividual, ind, actionEncounterType, isScheduled);
                        return buildVisitInfo(ind, encounter, actionEncounterType);
                    });
                    setTimeout(() => action.onDoVisitListResults(doVisitListResult, reportCard, displayName, onActionCompletion), 0);
                } else {
                    General.logDebug('CustomDashboardActions', `onCardPress - DoVisit: no matching subjects found; onActionCompletion=${onActionCompletion}`);
                    if (onActionCompletion === ReportCard.onActionCompletionTypes.goToSourceScreen) {
                        General.logDebug('CustomDashboardActions', `onCardPress - DoVisit zero results: navigating home (goToSourceScreen)`);
                        setTimeout(() => action.onGoToSourceScreen(), 0);
                    } else {
                        General.logDebug('CustomDashboardActions', `onCardPress - DoVisit zero results: navigating to IndividualListView`);
                        setTimeout(() => action.onCustomRecordCardResults(result, status, viewName,
                            approvalStatus, ruleInputArray, reportCard, displayName), 0);
                    }
                }
            } else if (result && (isArrayLike || isChecklistCard)) {
                const isApprovalCard = opensApprovalList;
                // Deep-link only to something that really is a subject. Rows here can be Comments,
                // approval entities or org-authored query output that merely carry a uuid, and
                // SubjectDashboardView crashes on a non-subject uuid. Anything else opens the list.
                const candidate = result.length === 1 ? (result[0].individual || result[0]) : null;
                const singleSubject = candidate instanceof Individual ? candidate : null;
                // MarkAttendance always opens the list, never the single-subject shortcut.
                if (!isApprovalCard && !reportCard.isActionMarkAttendance() && singleSubject) {
                    General.logDebug('CustomDashboardActions', `onCardPress - Single subject, navigating directly to subject profile`);
                    setTimeout(() => action.onShowSubjectAction(singleSubject), 0);
                } else {
                    General.logDebug('CustomDashboardActions', `onCardPress - Setting timeout for navigation to ${viewName}`);
                    setTimeout(() => action.onCustomRecordCardResults(result, status, viewName,
                        approvalStatus, ruleInputArray, reportCard, displayName), 0);
                }
            } else {
                General.logDebug('CustomDashboardActions', `onCardPress - result not array-like, dismissing loader`);
                setTimeout(() => action.onDismissLoading(), 0);
            }
        }
        General.logDebug('CustomDashboardActions', `onCardPress completed for ${reportCard.name}, total time: ${new Date() - cardPressStartTime} ms`);
        return newState;
    }

    static setFilterApplied(state, action, context) {
        return filterUpdated(context, state);
    }

    static setFilterCleared(state, action, context) {
        return filterUpdated(context, state);
    }

    // loads the dashboard report cards data
    static refreshCount(state, action, context) {
        const refreshStartTime = new Date();
        General.logDebug('CustomDashboardActions', `refreshCount started - activeDashboard: ${state.activeDashboardUUID}, dashboards: ${state.dashboards?.length || 0}`);
        const customDashboardService = context.get(CustomDashboardService);
        const customDashboardCacheService = context.get(CustomDashboardCacheService);
        const userInfoService = context.get(UserInfoService);
        const reportCardService = context.get(ReportCardService);

        const newState = {...state};

        if (_.isNil(newState.dashboards) || newState.dashboards.length === 0) {
            General.logDebug('CustomDashboardActions', `refreshCount aborted - no dashboards available`);
            return newState;
        }

        const {selectedFilterValues} = customDashboardService.getDashboardData(state.activeDashboardUUID);
        newState.customDashboardFilters = selectedFilterValues;
        const userSettings = userInfoService.getUserSettingsObject();

        const I18n = context.get(MessageService).getI18n();
        const reportCardSectionMappings = state.reportCardSectionMappings;


        const previousResultsCount = Object.keys(newState.cardToCountResultMap || {}).length;
        newState.cardToCountResultMap = {};
        General.logDebug('CustomDashboardActions', `refreshCount - Cleared ${previousResultsCount} previous results from cardToCountResultMap`);

        const filterProcessingStart = new Date();
        const ruleInputArray = context.get(DashboardFilterService).toRuleInputObjects(state.activeDashboardUUID, selectedFilterValues);
        General.logDebug('CustomDashboardActions', `Filter processing took ${new Date() - filterProcessingStart} ms, filters: ${selectedFilterValues?.length || 0}`);
        
        // Phase 1: Compute all card results (no DB writes yet)
        // Enable query cache across cards — identical queries (e.g., loading all
        // Individuals) are hydrated once and reused by subsequent cards.
        const db = reportCardService.db;
        if (db && db.isSqlite && db.beginQueryCache) {
            db.beginQueryCache();
        }
        const pendingSingleResults = [];
        const pendingNestedResults = [];

        try {
            reportCardSectionMappings.forEach(rcm => {
                const start = new Date();
                try {
                    const {dashboardCache} = customDashboardCacheService.getDashboardCache(state.activeDashboardUUID);
                    if (rcm.card.isFullyCustom()) {
                        // The same card in another section is counted, or read from the saved counts, only once.
                        if (_.has(newState.cardToCountResultMap, rcm.card.getCardId())) return;
                        const savedResult = dashboardCache.getReportCardResult(rcm.card);
                        let reportCardResult = savedResult;
                        if (userSettings.autoRefreshEnabled || !reportCardService.isSavedCustomCardCountCurrent(rcm.card, savedResult)) {
                            reportCardResult = reportCardService.getReportCardCount(rcm.card, ruleInputArray);
                            if (!reportCardResult.hasErrorMsg) {
                                pendingSingleResults.push({card: rcm.card, result: reportCardResult});
                            } else if (!_.isNil(savedResult)) {
                                // A failed count is not saved, and the count saved before it is dropped, so the next load counts again.
                                pendingSingleResults.push({card: rcm.card, result: null});
                            }
                        }
                        newState.cardToCountResultMap[rcm.card.getCardId()] = reportCardResult;
                    } else if (rcm.card.nested) {
                        let reportCardResults = dashboardCache.getNestedReportCardResults(rcm.card);
                        let hasError = reportCardResults && reportCardResults.length !== rcm.card.countOfCards;

                        if (userSettings.autoRefreshEnabled || _.isEmpty(reportCardResults)) {
                            reportCardResults = reportCardService.getReportCardCount(rcm.card, ruleInputArray);
                            if (!hasError)
                                pendingNestedResults.push({card: rcm.card, results: reportCardResults});
                        }

                        if (reportCardResults && reportCardResults.length === rcm.card.countOfCards) {
                            _.forEach(reportCardResults, (reportCardResult, index) => {
                                makeOpenDashboardResultTappable(rcm.card, reportCardResult);
                                newState.cardToCountResultMap[rcm.card.getCardId(index)] = reportCardResult;
                            });
                        } else if (hasError) {
                            rcm.card.createNestedErrorResults(I18n.t("Error"), I18n.t("nestedReportCardsCountMismatch")).forEach((result, index) => {
                                newState.cardToCountResultMap[rcm.card.getCardId(index)] = result;
                            });
                        }
                    } else if (_.has(newState.cardToCountResultMap, rcm.card.getCardId())) {
                        // The same card in another section, already counted or read in this refresh. Its saved copy is not
                        // read again: once this refresh has saved the card, that copy is the one the batch save below
                        // replaces, and on the older database a tile holding a replaced copy fails to draw.
                    } else {
                        const savedResult = dashboardCache.getReportCardResult(rcm.card);
                        let reportCardResult = isSavedOpenDashboardFailure(rcm.card, savedResult, I18n) || isCustomCardCount(savedResult) ? null : savedResult;

                        if (userSettings.autoRefreshEnabled || _.isNil(reportCardResult)) {
                            reportCardResult = reportCardService.getReportCardCount(rcm.card, ruleInputArray);
                            if (rcm.card.isActionDoVisit()) {
                                const {result} = reportCardService.getReportCardResult(rcm.card, ruleInputArray);
                                reportCardResult = getDoVisitFilteredCount(rcm.card, result, reportCardResult);
                            }
                            if (isFailedOpenDashboardCount(rcm.card, reportCardResult)) {
                                // Only a count that is saved needs dropping; with none, nothing is written.
                                if (!_.isNil(savedResult)) pendingSingleResults.push({card: rcm.card, result: null});
                            } else {
                                customDashboardCacheService.updateReportCardResult(state.activeDashboardUUID, rcm.card, reportCardResult);
                                pendingSingleResults.push({card: rcm.card, result: reportCardResult});
                            }
                        }
                        makeOpenDashboardResultTappable(rcm.card, reportCardResult);
                        newState.cardToCountResultMap[rcm.card.getCardId()] = reportCardResult;
                    }
                } catch (error) {
                    // A card that fails to count shows the error on its own tile; the other cards keep their counts.
                    // The error is not saved, so the card is counted again next time.
                    General.logError('CustomDashboardActions', `Counting report card ${rcm.card.name} (${rcm.card.uuid}) failed`);
                    General.logError('CustomDashboardActions', error);
                    ErrorUtil.notifyBugsnag(error, "CustomDashboardActions::refreshCount");
                    setCountErrorTiles(newState.cardToCountResultMap, rcm.card, I18n);
                }
                General.logDebug('CustomDashboardActions', `${rcm.card.name} took ${new Date() - start} ms`);
            });
        } finally {
            // Disable query cache — release hydrated entities
            if (db && db.isSqlite && db.endQueryCache) {
                db.endQueryCache();
            }
        }

        // Phase 2: Batch-write all cache updates in a single transaction
        customDashboardCacheService.batchUpdateResults(state.activeDashboardUUID, pendingSingleResults, pendingNestedResults);

        const {dashboardCache} = customDashboardCacheService.getDashboardCache(state.activeDashboardUUID);
        newState.resultUpdatedAt = dashboardCache.updatedAt;
        newState.hasFiltersSet = dashboardCache.filterApplied;
        
        General.logDebug('CustomDashboardActions', `refreshCount completed - processed ${reportCardSectionMappings.length} cards, took ${new Date() - refreshStartTime} ms`);
        return newState;
    }

    static loadIndicator(state, action) {
        const newState = {...state};
        newState.loading = action.loading;
        return newState;
    }

    static disableAutoRefreshValueUpdated(state, action, context) {
        General.logDebug('CustomDashboardActions', `Auto-refresh setting changed - disabled: ${action.disabled}`);
        if (!action.disabled) {
            const customDashboardService = context.get(CustomDashboardService);
            const allDashboards = customDashboardService.getAllDashboards();
            const customDashboardCacheService = context.get(CustomDashboardCacheService);
            General.logDebug('CustomDashboardActions', `Clearing all dashboard cache for ${allDashboards.length} dashboards due to auto-refresh enable`);
            customDashboardCacheService.clearAllDashboardResults(allDashboards);
        }
        return state;
    }

    static forceRefresh(state, action, context) {
        General.logDebug('CustomDashboardActions', `Force refresh triggered for dashboard: ${state.activeDashboardUUID}`);
        const customDashboardCacheService = context.get(CustomDashboardCacheService);
        customDashboardCacheService.clearResults(state.activeDashboardUUID);
        return state;
    }

    static clearCounts(state, action, context) {
        const newState = {...state};
        const customDashboardService = context.get(CustomDashboardService);

        if (newState.dashboards.length === 0) {
            return newState;
        }

        const {selectedFilterValues, dashboardCache} = customDashboardService.getDashboardData(state.activeDashboardUUID);
        newState.customDashboardFilters = selectedFilterValues;
        newState.hasFiltersSet = dashboardCache.filterApplied;
        const previousResultsCount = Object.keys(newState.cardToCountResultMap || {}).length;
        newState.cardToCountResultMap = {};
        General.logDebug('CustomDashboardActions', `clearCounts - Cleared ${previousResultsCount} results from cardToCountResultMap`);
        return newState;
    }
}

// Debounce refresh calls to prevent duplicates
let refreshTimeout = null;
function scheduleRefresh(dispatcher) {
    const wasAlreadyScheduled = refreshTimeout !== null;
    if (refreshTimeout) {
        General.logDebug('CustomDashboardActions', 'scheduleRefresh - Canceling previous scheduled refresh');
        clearTimeout(refreshTimeout);
    }
    General.logDebug('CustomDashboardActions', `scheduleRefresh - Scheduling refresh in 500ms${wasAlreadyScheduled ? ' (was already scheduled)' : ''}`);
    refreshTimeout = setTimeout(() => {
        try {
            General.logDebug('CustomDashboardActions', 'scheduleRefresh - Executing scheduled refresh');
            dispatcher.dispatchAction(CustomDashboardActionNames.REFRESH_COUNT);
        } catch (error) {
            General.logError('CustomDashboardActions', `Refresh count failed: ${error.message}`);
        } finally {
            refreshTimeout = null;
            General.logDebug('CustomDashboardActions', 'scheduleRefresh - Refresh completed, timeout cleared');
        }
    }, 500);
}

// These are not reducers, just a code reuse mechanism
export function performCustomDashboardActionAndRefresh(dispatcher, actionName, payload) {
    General.logDebug('CustomDashboardActions', `performCustomDashboardActionAndRefresh - Action: ${actionName}`);
    dispatcher.dispatchAction(actionName, payload);
    scheduleRefresh(dispatcher);
}

export function performCustomDashboardActionAndClearRefresh(dispatcher, actionName, payload) {
    General.logDebug('CustomDashboardActions', `performCustomDashboardActionAndClearRefresh - Action: ${actionName}`);
    dispatcher.dispatchAction(actionName, payload);
    dispatcher.dispatchAction(CustomDashboardActionNames.CLEAR_COUNTS);
    scheduleRefresh(dispatcher);
}


const ActionPrefix = 'CustomDashboard';

const CustomDashboardActionNames = {
    ON_LOAD: `${ActionPrefix}.ON_LOAD`,
    ON_DASHBOARD_CHANGE: `${ActionPrefix}.ON_DASHBOARD_CHANGE`,
    ON_CARD_PRESS: `${ActionPrefix}.ON_CARD_PRESS`,
    LOAD_INDICATOR: `${ActionPrefix}.LOAD_INDICATOR`,
    REFRESH_COUNT: `${ActionPrefix}.REFRESH_COUNT`,
    FILTER_APPLIED: `${ActionPrefix}.FILTER_APPLIED`,
    FILTER_CLEARED: `${ActionPrefix}.FILTER_CLEARED`,
    DISABLE_AUTO_REFRESH_VALUE_UPDATED: `${ActionPrefix}.DISABLE_AUTO_REFRESH_VALUE_UPDATED`,
    FORCE_REFRESH: `${ActionPrefix}.FORCE_REFRESH`,
    CLEAR_COUNTS: `${ActionPrefix}.CLEAR_COUNTS`
};

const CustomDashboardActionMap = new Map([
    [CustomDashboardActionNames.ON_LOAD, CustomDashboardActions.onLoad],
    [CustomDashboardActionNames.ON_DASHBOARD_CHANGE, CustomDashboardActions.onDashboardChange],
    [CustomDashboardActionNames.ON_CARD_PRESS, CustomDashboardActions.onCardPress],
    [CustomDashboardActionNames.LOAD_INDICATOR, CustomDashboardActions.loadIndicator],
    [CustomDashboardActionNames.REFRESH_COUNT, CustomDashboardActions.refreshCount],
    [CustomDashboardActionNames.FILTER_APPLIED, CustomDashboardActions.setFilterApplied],
    [CustomDashboardActionNames.FILTER_CLEARED, CustomDashboardActions.setFilterCleared],
    [CustomDashboardActionNames.DISABLE_AUTO_REFRESH_VALUE_UPDATED, CustomDashboardActions.disableAutoRefreshValueUpdated],
    [CustomDashboardActionNames.FORCE_REFRESH, CustomDashboardActions.forceRefresh],
    [CustomDashboardActionNames.CLEAR_COUNTS, CustomDashboardActions.clearCounts]
]);

export {CustomDashboardActionNames, CustomDashboardActionMap, CustomDashboardActions}
