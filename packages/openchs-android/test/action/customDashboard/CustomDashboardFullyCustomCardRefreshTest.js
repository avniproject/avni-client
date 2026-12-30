// avni-client#2300. A card with a custom design keeps its saved number when auto refresh is off, as every other card
// does. The real ReportCardService builds its tile and the real CustomDashboardCacheService saves it, so what one
// load saves is what the next one shows. Only the data rule's run, translation and the database are stubbed.

import {assert} from "chai";
import {CustomCardConfig, CustomDashboardCache, ReportCard, ReportCardResult} from "openchs-models";

jest.mock("../../../src/framework/bean/Service", () => () => (target) => target);

import {CustomDashboardActions} from "../../../src/action/customDashboard/CustomDashboardActions";
import CustomDashboardService from "../../../src/service/customDashboard/CustomDashboardService";
import CustomDashboardCacheService from "../../../src/service/CustomDashboardCacheService";
import UserInfoService from "../../../src/service/UserInfoService";
import ReportCardService from "../../../src/service/customDashboard/ReportCardService";
import MessageService from "../../../src/service/MessageService";
import DashboardFilterService from "../../../src/service/reports/DashboardFilterService";

const DASHBOARD = "dashboard-1";

function customCard(uuid, action = null) {
    const config = new CustomCardConfig();
    config.uuid = `config-${uuid}`;
    config.name = uuid;
    config.voided = false;
    config.dataRule = "rule 1";
    const reportCard = ReportCard.newReportCard();
    reportCard.uuid = uuid;
    reportCard.name = uuid;
    reportCard.action = action;
    reportCard.customCardConfig = config;
    assert.isTrue(reportCard.isFullyCustom());
    return reportCard;
}

const ruleResult = (primaryValue) => ({primaryValue, secondaryValue: "of 50", name: "Children", colors: {background: "#112233", text: "#ffffff"}});
const failure = {hasErrorMsg: true, primaryValue: "Error", secondaryValue: "queryExecutionError"};

// One phone: its saved counts live across loads. `rule` gives what the data rule returns and can be swapped.
function phone(cards, updatedAt = null) {
    const cache = new CustomDashboardCache({
        uuid: "cache-1", dashboard: {uuid: DASHBOARD}, reportCardResults: [], nestedReportCardResults: [], updatedAt,
    });
    const cacheService = Object.create(CustomDashboardCacheService.prototype);
    Object.defineProperty(cacheService, "transactionManager", {value: {write: (fn) => fn()}});
    Object.defineProperty(cacheService, "repository", {value: {persistMutations: () => {}}});
    cacheService.findByFiltered = () => cache;
    cacheService.getDashboardCache = () => ({dashboardCache: cache});

    const self = {cache, rule: () => ruleResult(12)};
    const executeCustomCardDataRule = jest.fn(() => self.rule());
    const reportCardService = Object.create(ReportCardService.prototype);
    Object.defineProperty(reportCardService, "db", {value: null});
    // An ordinary card's query, once the card has no custom design.
    self.getDashboardCardResult = jest.fn(() => ReportCardResult.create(40, null, true));
    reportCardService.getService = () => ({executeCustomCardDataRule, getDashboardCardResult: self.getDashboardCardResult});

    const services = new Map([
        [CustomDashboardService, {getDashboardData: () => ({selectedFilterValues: {}})}],
        [CustomDashboardCacheService, cacheService],
        [UserInfoService, {getUserSettingsObject: () => ({autoRefreshEnabled: self.autoRefreshEnabled})}],
        [ReportCardService, reportCardService],
        [MessageService, {getI18n: () => ({t: (key) => key})}],
        [DashboardFilterService, {toRuleInputObjects: () => []}],
    ]);
    self.load = (autoRefreshEnabled) => {
        self.autoRefreshEnabled = autoRefreshEnabled;
        executeCustomCardDataRule.mockClear();
        const state = {
            ...CustomDashboardActions.getInitialState(),
            dashboards: [{uuid: DASHBOARD}],
            activeDashboardUUID: DASHBOARD,
            reportCardSectionMappings: cards.map((card) => ({card})),
        };
        const newState = CustomDashboardActions.refreshCount(state, {}, {get: (Class) => services.get(Class)});
        return {tile: newState.cardToCountResultMap[cards[0].getCardId()], counts: executeCustomCardDataRule.mock.calls.length, newState};
    };
    // What the refresh button and a filter change do to the saved counts.
    self.clearSaved = () => {
        cache.reportCardResults = [];
        cache.updatedAt = null;
    };
    self.saved = () => cache.that.reportCardResults.map((x) => x.primaryValue);
    return self;
}

const assertTile = (tile, primaryValue) => {
    assert.deepEqual(
        [tile.primaryValue, tile.secondaryValue, tile.cardName, tile.cardColor, tile.textColor],
        [primaryValue, "of 50", "Children", "#112233", "#ffffff"]);
    assert.isTrue(tile.clickable, "the card's page can still be opened");
    assert.isNotOk(tile.hasErrorMsg);
};

describe("CustomDashboardActions.refreshCount, a card with a custom design", () => {
    it("with auto refresh off shows its saved number, second line, name and colours without counting again", () => {
        const p = phone([customCard("a")]);
        assert.equal(p.load(false).counts, 1, "nothing is saved yet, so the first load counts");
        p.rule = () => ruleResult(99);

        const {tile, counts, newState} = p.load(false);

        assert.equal(counts, 0);
        assertTile(tile, "12");
        assert.isNotNull(newState.resultUpdatedAt, "so the refresh button is shown");
    });

    it("with auto refresh off is counted again once refresh or a filter change clears the saved numbers", () => {
        const p = phone([customCard("a")]);
        p.load(false);
        p.clearSaved();
        p.rule = () => ruleResult(99);

        const {tile, counts} = p.load(false);

        assert.equal(counts, 1);
        assertTile(tile, "99");
    });

    it("with auto refresh on is counted on every load", () => {
        const p = phone([customCard("a")]);
        p.load(true);
        p.rule = () => ruleResult(99);

        const {tile, counts} = p.load(true);

        assert.equal(counts, 1);
        assertTile(tile, "99");
        assert.deepEqual(p.saved(), ["99"], "one saved number, the newest");
    });

    it("whose count failed is not saved, and is counted on the next load", () => {
        const old = new Date("2026-11-01T10:00:00.000Z");
        const p = phone([customCard("a")], old);
        p.rule = () => failure;

        const first = p.load(false);
        assert.equal(first.tile.primaryValue, "Error");
        assert.isTrue(first.tile.hasErrorMsg);
        assert.deepEqual(p.saved(), []);
        assert.equal(first.newState.resultUpdatedAt.getTime(), old.getTime(), "a failure does not move the last-refreshed time");

        p.rule = () => ruleResult(12);
        const second = p.load(false);
        assert.equal(second.counts, 1);
        assertTile(second.tile, "12");
    });

    it("whose count fails with auto refresh on loses the number saved before, so it is not shown later as current", () => {
        const p = phone([customCard("a")]);
        p.load(true);
        p.rule = () => failure;
        p.load(true);

        assert.deepEqual(p.saved(), []);
        assert.equal(p.load(false).counts, 1);
    });

    it("in two sections is counted once and saved once", () => {
        const card = customCard("a");
        const p = phone([card, card]);

        const {tile, counts} = p.load(false);

        assert.equal(counts, 1);
        assertTile(tile, "12");
        assert.deepEqual(p.saved(), ["12"]);
    });

    it("saves text for a name or colour the rule gives as another type, as the database holds only text", () => {
        const p = phone([customCard("a")]);
        p.rule = () => ({primaryValue: 0, name: 2026, colors: {background: 1, text: 2}});

        p.load(false);

        const {primaryValue, secondaryValue, cardName, cardColor, textColor} = p.cache.that.reportCardResults[0];
        assert.deepEqual([primaryValue, secondaryValue, cardName, cardColor, textColor], ["0", "", "2026", "1", "2"]);
    });

    it("falls back to the card's own name and colours when the rule gives false or nothing for them", () => {
        [false, null, "", 0].forEach((empty) => {
            const p = phone([customCard("a")]);
            p.rule = () => ({primaryValue: 3, name: empty, colors: {background: empty, text: empty}});

            const {tile} = p.load(true);

            // The tile views use the card's own value when these are empty.
            [tile.cardName, tile.cardColor, tile.textColor].forEach((x) => assert.isNotOk(x, `rule gave ${empty}`));
        });
    });

    it("with auto refresh off is counted again once its data rule changes, and then keeps the new number", () => {
        const card = customCard("a");
        const p = phone([card]);
        p.rule = () => undefined;
        assert.equal(p.load(false).tile.primaryValue, "", "a rule that returns nothing gives a blank tile");
        assert.equal(p.load(false).counts, 0);

        card.customCardConfig.dataRule = "rule 2";
        p.rule = () => ruleResult(12);
        const changed = p.load(false);
        assert.equal(changed.counts, 1);
        assertTile(changed.tile, "12");
        assert.deepEqual(p.saved(), ["12"], "the old rule's number is replaced");
        assert.equal(p.load(false).counts, 0);
    });

    it("with auto refresh off does not show a number saved when the card was an ordinary query card", () => {
        const p = phone([customCard("a")]);
        const old = ReportCardResult.create("40", null, true);
        old.reportCard = "a";
        old.dashboard = DASHBOARD;
        p.cache.reportCardResults = [old];

        const {tile, counts} = p.load(false);

        assert.equal(counts, 1);
        assertTile(tile, "12");
        assert.deepEqual(p.saved(), ["12"]);
    });

    ["removed", "voided"].forEach((how) => {
        it(`with auto refresh off shows the ordinary count, and then keeps it, once the custom design is ${how}`, () => {
            const card = customCard("a");
            const p = phone([card]);
            p.load(false);
            if (how === "removed") card.customCardConfig = null;
            else card.customCardConfig.voided = true;
            assert.isFalse(card.isFullyCustom());

            [1, 2].forEach((load) => {
                const {tile} = p.load(false);
                assert.equal(tile.primaryValue, "40", `load ${load}`);
                assert.isNotOk(tile.cardName);
                assert.isNotOk(tile.cardColor);
            });
            assert.equal(p.getDashboardCardResult.mock.calls.length, 1, "counted once, then read from the saved counts");
            assert.deepEqual(p.saved(), ["40"]);
        });
    });

    it("drops the old rule's number when the new rule fails", () => {
        const card = customCard("a");
        const p = phone([card]);
        p.load(false);
        card.customCardConfig.dataRule = "rule 2";
        p.rule = () => failure;

        assert.isTrue(p.load(false).tile.hasErrorMsg);
        assert.deepEqual(p.saved(), []);
    });

    it("with another action set still only counts its own data rule", () => {
        const p = phone([customCard("a", ReportCard.actionTypes.DoVisit)]);

        const {tile, counts} = p.load(false);

        assert.equal(counts, 1);
        assertTile(tile, "12");
        assert.instanceOf(tile, ReportCardResult);
    });
});
