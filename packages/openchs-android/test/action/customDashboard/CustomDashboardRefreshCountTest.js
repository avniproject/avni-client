// Verifies which card numbers CustomDashboardActions.refreshCount makes tappable. A card with the Open dashboard action
// opens its dashboard whatever its query returns, so its number is tappable even when the query gives a value with no
// line list, unless the result is an error. Single and nested cards alike. Every other card keeps the tappable flag its
// result came with, and a cached result stays tappable as it is today. A query that fails is run through the real rule
// service, because the tile it builds for a failure arrives already marked tappable.

import {assert} from "chai";
import _ from "lodash";
import {CustomDashboardCache, NestedReportCardResult, ReportCard, ReportCardResult} from "openchs-models";

jest.mock("../../../src/framework/bean/Service", () => () => (target) => target);

import {CustomDashboardActions} from "../../../src/action/customDashboard/CustomDashboardActions";
import CustomDashboardService from "../../../src/service/customDashboard/CustomDashboardService";
import CustomDashboardCacheService from "../../../src/service/CustomDashboardCacheService";
import UserInfoService from "../../../src/service/UserInfoService";
import ReportCardService from "../../../src/service/customDashboard/ReportCardService";
import MessageService from "../../../src/service/MessageService";
import DashboardFilterService from "../../../src/service/reports/DashboardFilterService";
import RuleEvaluationService from "../../../src/service/RuleEvaluationService";

const DASHBOARD = "dashboard-1";

function card(uuid, {action = null, nested = false, countOfCards = 1} = {}) {
    const reportCard = ReportCard.newReportCard();
    reportCard.uuid = uuid;
    reportCard.name = uuid;
    reportCard.action = action;
    reportCard.nested = nested;
    reportCard.countOfCards = countOfCards;
    return reportCard;
}

const openDashboardCard = (uuid, options = {}) => card(uuid, {...options, action: ReportCard.actionTypes.OpenDashboard});

// What a query gives: a value with no line list, or an error.
const valueOnly = (primaryValue = "12") => ({primaryValue, secondaryValue: null});
const anError = () => ({primaryValue: "Error", secondaryValue: "The query failed", hasErrorMsg: true});

// The tile the phone builds when a card's query throws: the real RuleEvaluationService.getDashboardCardResult, with only
// translation, failure logging and the rule run itself stubbed. Translation gives the key back.
function failedQueryTile(reportCard) {
    const rules = Object.create(RuleEvaluationService.prototype);
    rules.I18n = {t: (key) => key};
    rules.saveFailedRules = () => {};
    rules.getCommonParams = () => ({});
    rules.runEvalRule = () => {
        throw new Error("The query failed");
    };
    return rules.getDashboardCardResult(reportCard, []);
}

// A result saved in the dashboard's cache, as a refresh with auto refresh on leaves it.
function cachedResult(reportCard, primaryValue = "7") {
    const result = ReportCardResult.create(primaryValue, null, false);
    result.reportCard = reportCard.uuid;
    result.dashboard = DASHBOARD;
    return result;
}

// The dashboard's cache, read through the models' own CustomDashboardCache methods, as the phone reads it.
function dashboardCacheHolding(singleResults, nestedResults) {
    return {
        dashboard: {uuid: DASHBOARD},
        reportCardResults: singleResults,
        nestedReportCardResults: nestedResults,
        updatedAt: null,
        filterApplied: false,
        getReportCardResult(reportCard) {
            return CustomDashboardCache.prototype.getReportCardResult.call(this, reportCard);
        },
        getNestedReportCardResults(reportCard) {
            return CustomDashboardCache.prototype.getNestedReportCardResults.call(this, reportCard);
        },
    };
}

// A failed count saved by an earlier build, as the cache hands it back: its two lines, with the error flag lost.
function savedFailure(reportCard) {
    const result = ReportCardResult.create("Error", "queryExecutionError", false, true);
    result.reportCard = reportCard.uuid;
    result.dashboard = DASHBOARD;
    return result;
}

// A cache service that records what refreshCount saves, and saves nothing.
function recordingCacheService(dashboardCache) {
    const updates = [];
    const batches = [];
    return {
        getDashboardCache: () => ({dashboardCache}),
        updateReportCardResult: (dashboardUUID, reportCard, result) => updates.push({card: reportCard.uuid, result}),
        batchUpdateResults: (dashboardUUID, single, nested) => batches.push({single, nested}),
        updates,
        batches,
    };
}

// The real cache service over one real CustomDashboardCache, so what one refresh saves is what the next one reads.
function realCacheServiceOver(cache) {
    const service = Object.create(CustomDashboardCacheService.prototype);
    // Getters on BaseService, so they are defined on the instance rather than assigned.
    Object.defineProperty(service, "transactionManager", {value: {write: (fn) => fn()}});
    service.saves = 0;
    Object.defineProperty(service, "repository", {value: {persistMutations: () => service.saves++}});
    service.findByFiltered = () => cache;
    service.getDashboardCache = () => ({dashboardCache: cache});
    return service;
}

// Runs refreshCount over `cards`. `fresh` gives each card's freshly computed result by card uuid; a function there is
// called instead, so it can throw. `db` stands for the database. Returns the tiles shown, the cache service, and the
// cards counted.
function runRefresh(cards, {fresh = {}, cached = [], cachedNested = [], autoRefreshEnabled = true, cacheService, db = null} = {}) {
    const service = cacheService || recordingCacheService(dashboardCacheHolding(cached, cachedNested));
    const getReportCardCount = jest.fn((reportCard) => _.isFunction(fresh[reportCard.uuid]) ? fresh[reportCard.uuid]() : fresh[reportCard.uuid]);
    const services = new Map([
        [CustomDashboardService, {getDashboardData: () => ({selectedFilterValues: {}})}],
        [CustomDashboardCacheService, service],
        [UserInfoService, {getUserSettingsObject: () => ({autoRefreshEnabled})}],
        [ReportCardService, {db, getReportCardCount}],
        [MessageService, {getI18n: () => ({t: (key) => key})}],
        [DashboardFilterService, {toRuleInputObjects: () => []}],
    ]);
    const state = {
        ...CustomDashboardActions.getInitialState(),
        dashboards: [{uuid: DASHBOARD}],
        activeDashboardUUID: DASHBOARD,
        reportCardSectionMappings: cards.map((reportCard) => ({card: reportCard})),
    };
    const newState = CustomDashboardActions.refreshCount(state, {}, {get: (Class) => services.get(Class)});
    const counted = getReportCardCount.mock.calls.map(([reportCard]) => reportCard.uuid);
    return {map: newState.cardToCountResultMap, cacheService: service, counted, resultUpdatedAt: newState.resultUpdatedAt};
}

const refresh = (cards, options) => runRefresh(cards, options).map;

describe("CustomDashboardActions.refreshCount, which numbers can be tapped", () => {
    describe("a single card", () => {
        it("with Open dashboard is tappable when its query gives a value with no line list", () => {
            const reportCard = openDashboardCard("open");
            const fresh = {open: ReportCardResult.fromQueryResult(valueOnly())};
            assert.isFalse(fresh.open.clickable, "the query's own result is not tappable");

            const result = refresh([reportCard], {fresh})[reportCard.getCardId()];

            assert.strictEqual(result, fresh.open);
            assert.isTrue(result.clickable);
            assert.equal(result.primaryValue, "12");
        });

        it("with Open dashboard is not tappable when its query gives an error", () => {
            const reportCard = openDashboardCard("open");
            const fresh = {open: ReportCardResult.fromQueryResult(anError())};

            const result = refresh([reportCard], {fresh})[reportCard.getCardId()];

            assert.isTrue(result.hasErrorMsg);
            assert.isFalse(result.clickable);
        });

        it("with Open dashboard is not tappable when its query fails, as the phone builds the failed tile", () => {
            const reportCard = openDashboardCard("open");
            const fresh = {open: failedQueryTile(reportCard)};
            assert.isTrue(fresh.open.hasErrorMsg, "the failed tile is an error");
            assert.isTrue(fresh.open.clickable, "the failed tile arrives marked tappable");

            const result = refresh([reportCard], {fresh})[reportCard.getCardId()];

            assert.strictEqual(result, fresh.open);
            assert.equal(result.primaryValue, "Error");
            assert.equal(result.secondaryValue, "queryExecutionError");
            assert.isTrue(result.hasErrorMsg);
            assert.isFalse(result.clickable);
        });

        it("without an action, a tile whose query fails keeps the flag it came with", () => {
            const reportCard = card("plain");
            const fresh = {plain: failedQueryTile(reportCard)};

            const result = refresh([reportCard], {fresh})[reportCard.getCardId()];

            assert.isTrue(result.hasErrorMsg);
            assert.isTrue(result.clickable, "other cards are outside this card's scope");
        });

        it("without an action, a Custom Data Card whose query gives a value is still not tappable", () => {
            [null, ReportCard.actionTypes.ViewSubjectProfile].forEach((action) => {
                const reportCard = card("plain", {action});
                const fresh = {plain: ReportCardResult.fromQueryResult(valueOnly())};

                const result = refresh([reportCard], {fresh})[reportCard.getCardId()];

                assert.isFalse(result.clickable, `action ${action}`);
            });
        });

        it("with Open dashboard and auto refresh off is tappable from the cache, as today", () => {
            const reportCard = openDashboardCard("open");

            const result = refresh([reportCard], {cached: [cachedResult(reportCard)], autoRefreshEnabled: false})[reportCard.getCardId()];

            assert.equal(result.primaryValue, "7", "the cached result is the one shown");
            assert.isTrue(result.clickable);
        });
    });

    describe("a nested card", () => {
        const subResults = (reportCard, queryResults) => queryResults.map((queryResult, index) =>
            NestedReportCardResult.fromQueryResult(queryResult, reportCard, index));

        it("with Open dashboard makes every sub-card tappable when its query gives values with no line list", () => {
            const reportCard = openDashboardCard("open", {nested: true, countOfCards: 2});
            const fresh = {open: subResults(reportCard, [valueOnly("3"), valueOnly("4")])};

            const map = refresh([reportCard], {fresh});

            [0, 1].forEach((index) => assert.isTrue(map[reportCard.getCardId(index)].clickable, `sub-card ${index}`));
        });

        it("with Open dashboard leaves a sub-card with an error not tappable", () => {
            const reportCard = openDashboardCard("open", {nested: true, countOfCards: 2});
            const fresh = {open: subResults(reportCard, [anError(), valueOnly("4")])};

            const map = refresh([reportCard], {fresh});

            assert.isFalse(map[reportCard.getCardId(0)].clickable, "the sub-card with an error");
            assert.isTrue(map[reportCard.getCardId(1)].clickable, "the sub-card with a value");
        });

        it("with Open dashboard still makes no sub-card tappable when its query fails, as the phone builds the failed tiles", () => {
            const reportCard = openDashboardCard("open", {nested: true, countOfCards: 2});
            const fresh = {open: failedQueryTile(reportCard)};

            const map = refresh([reportCard], {fresh});

            [0, 1].forEach((index) => {
                assert.isTrue(map[reportCard.getCardId(index)].hasErrorMsg, `sub-card ${index} is an error tile`);
                assert.isFalse(map[reportCard.getCardId(index)].clickable, `sub-card ${index}`);
            });
        });

        it("without Open dashboard keeps each sub-card's flag as its query gave it", () => {
            const reportCard = card("nested", {nested: true, countOfCards: 2});
            const fresh = {nested: subResults(reportCard, [valueOnly("3"), {...valueOnly("4"), lineListFunction: () => []}])};

            const map = refresh([reportCard], {fresh});

            assert.isFalse(map[reportCard.getCardId(0)].clickable, "a value with no line list");
            assert.isTrue(map[reportCard.getCardId(1)].clickable, "a value with a line list");
        });

        it("with Open dashboard shows the error tiles for a count that does not match as not tappable", () => {
            // With auto refresh off, cached sub-results that no longer match the card's count are shown as error tiles.
            const reportCard = openDashboardCard("open", {nested: true, countOfCards: 2});
            const stale = NestedReportCardResult.create("3", null, true, false, reportCard.getCardId(0));
            stale.reportCard = reportCard.uuid;
            stale.dashboard = DASHBOARD;

            const map = refresh([reportCard], {cachedNested: [stale], autoRefreshEnabled: false});

            [0, 1].forEach((index) => {
                assert.isTrue(map[reportCard.getCardId(index)].hasErrorMsg, `sub-card ${index} is an error tile`);
                assert.isFalse(map[reportCard.getCardId(index)].clickable, `sub-card ${index}`);
            });
        });
    });
});

// With auto refresh off the dashboard shows saved counts, and the cache hands every saved count back as tappable and
// not an error. So a failed Open dashboard count is never saved, and one saved by an earlier build is counted again.
describe("CustomDashboardActions.refreshCount, which counts are saved", () => {
    const savedFor = (cacheService, cardUUID) => ({
        updates: cacheService.updates.filter((x) => x.card === cardUUID),
        batched: _.flatMap(cacheService.batches, (b) => b.single).filter((x) => x.card.uuid === cardUUID),
    });

    it("with Open dashboard and auto refresh on, a failed count is not saved, and the count saved before is dropped", () => {
        const reportCard = openDashboardCard("open");

        const {cacheService} = runRefresh([reportCard], {fresh: {open: failedQueryTile(reportCard)}, cached: [cachedResult(reportCard, "7")]});

        const {updates, batched} = savedFor(cacheService, "open");
        assert.lengthOf(updates, 0, "no save on its own");
        assert.lengthOf(batched, 1);
        assert.isNull(batched[0].result, "the batch is told to drop the card's saved count");
    });

    it("without an action, a failed count is still saved", () => {
        const reportCard = card("plain");
        const fresh = {plain: failedQueryTile(reportCard)};

        const {cacheService} = runRefresh([reportCard], {fresh});

        const {updates, batched} = savedFor(cacheService, "plain");
        assert.strictEqual(updates[0].result, fresh.plain);
        assert.strictEqual(batched[0].result, fresh.plain);
    });

    it("with Open dashboard, a count is saved as today", () => {
        const reportCard = openDashboardCard("open");
        const fresh = {open: ReportCardResult.fromQueryResult(valueOnly())};

        const {cacheService} = runRefresh([reportCard], {fresh});

        const {updates, batched} = savedFor(cacheService, "open");
        assert.strictEqual(updates[0].result, fresh.open);
        assert.strictEqual(batched[0].result, fresh.open);
    });

    it("with Open dashboard and auto refresh off, a failure saved by an earlier build is counted again, and still has no arrow", () => {
        const reportCard = openDashboardCard("open");
        const fresh = {open: failedQueryTile(reportCard)};

        const {map, counted} = runRefresh([reportCard], {fresh, cached: [savedFailure(reportCard)], autoRefreshEnabled: false});

        assert.deepEqual(counted, ["open"]);
        const tile = map[reportCard.getCardId()];
        assert.strictEqual(tile, fresh.open);
        assert.isFalse(tile.clickable);
    });

    it("with Open dashboard and auto refresh off, a failure saved by an earlier build gives way to the count the query now gives", () => {
        const reportCard = openDashboardCard("open");
        const fresh = {open: ReportCardResult.fromQueryResult(valueOnly("12"))};

        const {map, counted} = runRefresh([reportCard], {fresh, cached: [savedFailure(reportCard)], autoRefreshEnabled: false});

        assert.deepEqual(counted, ["open"]);
        assert.equal(map[reportCard.getCardId()].primaryValue, "12");
        assert.isTrue(map[reportCard.getCardId()].clickable);
    });

    it("without an action and auto refresh off, a saved failure is shown as saved", () => {
        const reportCard = card("plain");

        const {map, counted} = runRefresh([reportCard], {cached: [savedFailure(reportCard)], autoRefreshEnabled: false});

        assert.deepEqual(counted, [], "other cards are outside this card's scope");
        assert.equal(map[reportCard.getCardId()].primaryValue, "Error");
    });

    it("with Open dashboard, a failed count is counted again on the next load with auto refresh off, and has no arrow", () => {
        const reportCard = openDashboardCard("open");
        const good = ReportCardResult.create("7", null, true);
        good.reportCard = "open";
        good.dashboard = DASHBOARD;
        const cache = new CustomDashboardCache({uuid: "cache-1", dashboard: {uuid: DASHBOARD}, reportCardResults: [good.that], nestedReportCardResults: []});
        const cacheService = realCacheServiceOver(cache);

        const first = runRefresh([reportCard], {fresh: {open: failedQueryTile(reportCard)}, cacheService});
        assert.isFalse(first.map[reportCard.getCardId()].clickable, "the failure on screen has no arrow");
        assert.isUndefined(cache.getReportCardResult(reportCard), "the good count saved before is gone, and no failure is saved");

        const second = runRefresh([reportCard], {fresh: {open: failedQueryTile(reportCard)}, cacheService, autoRefreshEnabled: false});
        assert.deepEqual(second.counted, ["open"], "counted again, not read from the saved counts");
        const tile = second.map[reportCard.getCardId()];
        assert.isTrue(tile.hasErrorMsg);
        assert.isFalse(tile.clickable);
        assert.isUndefined(cache.getReportCardResult(reportCard));
    });

    it("with Open dashboard and nested and auto refresh off, a failed card is still counted fresh, with no arrow, and nested counts are still never saved", () => {
        const reportCard = openDashboardCard("open", {nested: true, countOfCards: 2});

        const {map, counted, cacheService} = runRefresh([reportCard], {fresh: {open: failedQueryTile(reportCard)}, autoRefreshEnabled: false});

        assert.deepEqual(counted, ["open"]);
        [0, 1].forEach((index) => assert.isFalse(map[reportCard.getCardId(index)].clickable, `sub-card ${index}`));
        assert.lengthOf(_.flatMap(cacheService.batches, (b) => b.nested), 0);
    });
});

// From the review of the fix round: the same card in two sections, the time the counts were last saved, error flags
// other than `true`, and a failed and a good card saved in one refresh.
describe("CustomDashboardActions.refreshCount, reviewed edge cases", () => {
    const old = new Date("2026-11-01T10:00:00.000Z");
    const realCacheHolding = (saved, updatedAt = null) => new CustomDashboardCache({
        uuid: "cache-1", dashboard: {uuid: DASHBOARD}, reportCardResults: saved.map((x) => x.that), nestedReportCardResults: [], updatedAt,
    });
    const savedEntries = (cache, cardUUID) => cache.that.reportCardResults.filter((x) => x.reportCard === cardUUID).map((x) => x.primaryValue);
    const savedFor = (cacheService, cardUUID) => ({
        updates: cacheService.updates.filter((x) => x.card === cardUUID),
        batched: _.flatMap(cacheService.batches, (b) => b.single).filter((x) => x.card.uuid === cardUUID),
    });

    [true, false].forEach((autoRefreshEnabled) => {
        it(`counts a card placed in two sections once, and shows that count rather than a saved copy (auto refresh ${autoRefreshEnabled ? "on" : "off"})`, () => {
            // On the older database a saved copy read back in the same refresh is a live record, which the batch save
            // then replaces, and a tile holding it fails to draw.
            const reportCard = card("plain");
            const fresh = {plain: ReportCardResult.fromQueryResult(valueOnly("5"))};
            const cache = realCacheHolding([]);

            const {map, counted} = runRefresh([reportCard, reportCard], {fresh, cacheService: realCacheServiceOver(cache), autoRefreshEnabled});

            assert.deepEqual(counted, ["plain"]);
            assert.strictEqual(map[reportCard.getCardId()], fresh.plain);
            assert.deepEqual(savedEntries(cache, "plain"), ["5"]);
        });
    });

    it("with auto refresh off, a failing Open dashboard card with nothing saved writes nothing and leaves the last-refreshed time", () => {
        const open = openDashboardCard("open");
        const plain = card("plain");
        const service = realCacheServiceOver(realCacheHolding([cachedResult(plain, "5")], old));

        const {map, counted, resultUpdatedAt} = runRefresh([open, plain], {fresh: {open: failedQueryTile(open)}, cacheService: service, autoRefreshEnabled: false});

        assert.deepEqual(counted, ["open"], "only the failing card is counted");
        assert.isFalse(map[open.getCardId()].clickable);
        assert.equal(map[plain.getCardId()].primaryValue, "5");
        assert.equal(service.saves, 0, "nothing is written");
        assert.equal(resultUpdatedAt.getTime(), old.getTime(), "the time the other counts were saved");
    });

    it("with auto refresh off, dropping a failure saved by an earlier build leaves the last-refreshed time", () => {
        const open = openDashboardCard("open");
        const plain = card("plain");
        const cache = realCacheHolding([savedFailure(open), cachedResult(plain, "5")], old);

        const {resultUpdatedAt} = runRefresh([open, plain], {fresh: {open: failedQueryTile(open)}, cacheService: realCacheServiceOver(cache), autoRefreshEnabled: false});

        assert.deepEqual(savedEntries(cache, "open"), [], "the saved failure is dropped");
        assert.equal(resultUpdatedAt.getTime(), old.getTime());
    });

    it("with Open dashboard, a count the query itself flags as an error has no arrow and is not saved, whatever the flag's value", () => {
        [true, "yes", 1].forEach((flag) => {
            const open = openDashboardCard("open");
            const fresh = {open: ReportCardResult.fromQueryResult({primaryValue: "Error", secondaryValue: "Its own error", hasErrorMsg: flag})};

            const {map, cacheService} = runRefresh([open], {fresh});

            assert.isFalse(map[open.getCardId()].clickable, `flag ${flag}`);
            const {updates, batched} = savedFor(cacheService, "open");
            assert.lengthOf(updates, 0, `flag ${flag}: saved on its own`);
            batched.forEach((entry) => assert.isNull(entry.result, `flag ${flag}: saved in the batch`));
        });
    });

    it("with auto refresh on, a failed Open dashboard card and a good card in one refresh: the failure is dropped and the good count saved", () => {
        // Open dashboard first, so a batch that stopped at the dropped entry would never save the good count.
        const open = openDashboardCard("open");
        const plain = card("plain");
        const cache = realCacheHolding([cachedResult(open, "7"), cachedResult(plain, "3")]);
        const fresh = {open: failedQueryTile(open), plain: ReportCardResult.fromQueryResult(valueOnly("5"))};

        runRefresh([open, plain], {fresh, cacheService: realCacheServiceOver(cache)});

        assert.deepEqual(savedEntries(cache, "open"), []);
        assert.deepEqual(savedEntries(cache, "plain"), ["5"]);
    });

    it("with Open dashboard and nested, a failed sub-card that carries a line list has no arrow", () => {
        const reportCard = openDashboardCard("open", {nested: true, countOfCards: 2});
        const queryResults = [valueOnly("3"), {...anError(), lineListFunction: () => []}];
        const fresh = {open: queryResults.map((queryResult, index) => NestedReportCardResult.fromQueryResult(queryResult, reportCard, index))};
        assert.isTrue(fresh.open[1].clickable, "the failed sub-card arrives marked tappable");

        const map = refresh([reportCard], {fresh});

        assert.isTrue(map[reportCard.getCardId(0)].clickable);
        assert.isFalse(map[reportCard.getCardId(1)].clickable);
    });

    it("with auto refresh off, a failure saved by an earlier build is gone once counted again, failing or not", () => {
        const failing = openDashboardCard("open");
        const failingCache = realCacheHolding([savedFailure(failing)]);
        runRefresh([failing], {fresh: {open: failedQueryTile(failing)}, cacheService: realCacheServiceOver(failingCache), autoRefreshEnabled: false});
        assert.deepEqual(savedEntries(failingCache, "open"), []);

        const recovered = openDashboardCard("open");
        const recoveredCache = realCacheHolding([savedFailure(recovered)]);
        runRefresh([recovered], {fresh: {open: ReportCardResult.fromQueryResult(valueOnly("12"))}, cacheService: realCacheServiceOver(recoveredCache), autoRefreshEnabled: false});
        assert.deepEqual(savedEntries(recoveredCache, "open"), ["12"]);
    });
});

// avni-client#2244: on SQLite a card whose count throws used to stop the whole refresh, so no card had a count.
describe("CustomDashboardActions.refreshCount, a card whose count throws", () => {
    const throwing = () => {
        throw new Error("Query not supported");
    };

    it("shows the error on that card only; the cards before and after it keep their counts", () => {
        const before = card("before");
        const failing = card("failing");
        const after = card("after");
        const fresh = {before: ReportCardResult.fromQueryResult(valueOnly("4")), failing: throwing, after: ReportCardResult.fromQueryResult(valueOnly("9"))};

        const map = refresh([before, failing, after], {fresh});

        assert.equal(map[before.getCardId()].primaryValue, "4");
        assert.equal(map[after.getCardId()].primaryValue, "9");
        const tile = map[failing.getCardId()];
        assert.isTrue(tile.hasErrorMsg);
        assert.equal(tile.primaryValue, "Error");
        assert.equal(tile.secondaryValue, "queryExecutionError");
        assert.isFalse(tile.clickable);
    });

    it("does not save the error, so the card is counted again next time; the other cards are saved", () => {
        const failing = card("failing");
        const good = card("good");
        const {cacheService} = runRefresh([failing, good], {fresh: {failing: throwing, good: ReportCardResult.fromQueryResult(valueOnly("2"))}});

        assert.deepEqual(cacheService.updates.map((u) => u.card), ["good"]);
        assert.deepEqual(cacheService.batches[0].single.map((entry) => entry.card.uuid), ["good"]);
    });

    it("a nested card whose count throws shows the error on every sub-card", () => {
        const nested = card("nested", {nested: true, countOfCards: 2});
        const good = card("good");

        const map = refresh([nested, good], {fresh: {nested: throwing, good: ReportCardResult.fromQueryResult(valueOnly("6"))}});

        [0, 1].forEach((index) => {
            assert.isTrue(map[nested.getCardId(index)].hasErrorMsg);
            assert.isFalse(map[nested.getCardId(index)].clickable);
        });
        assert.equal(map[good.getCardId()].primaryValue, "6");
    });

    it("ends the query cache it started, as when no card fails", () => {
        const calls = [];
        const db = {isSqlite: true, beginQueryCache: () => calls.push("begin"), endQueryCache: () => calls.push("end")};

        runRefresh([card("failing"), card("good")], {fresh: {failing: throwing, good: ReportCardResult.fromQueryResult(valueOnly("1"))}, db});

        assert.deepEqual(calls, ["begin", "end"]);
    });
});
