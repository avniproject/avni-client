// Run: npx jest --selectProjects integration --testPathPattern DashboardCardQueryErrorTest
// On SQLite a report card's query is read only when it is counted, so a query that cannot run throws then, after the
// rule has returned. Realm throws in the rule. Either way only that card shows "Query rule execution error"; the
// other cards keep their counts (avni-client#2244).
import {assert} from "chai";

jest.mock("../../../../src/framework/bean/Service", () => () => (target) => target);

import {EntityMappingConfig, ReportCard} from "openchs-models";
import SchemaGenerator from "../../../../src/framework/db/SchemaGenerator";
import SqliteProxy from "../../../../src/framework/db/SqliteProxy";
import RuleEvaluationService from "../../../../src/service/RuleEvaluationService";
import ReportCardService from "../../../../src/service/customDashboard/ReportCardService";
import {open} from "@op-engineering/op-sqlite";

// A missing $1 throws on SQLite only when the results are read, as on the phone.
const FAILING_QUERY = "({params}) => params.db.objects('Individual').filtered('firstName CONTAINS $1', 'a')";
const GOOD_QUERY = "({params}) => params.db.objects('Individual').filtered('firstName CONTAINS $0', 'a')";

function reportCard(uuid, query, {nested = false, countOfCards = 1} = {}) {
    const card = ReportCard.newReportCard();
    card.uuid = uuid;
    card.name = uuid;
    card.query = query;
    card.nested = nested;
    card.countOfCards = countOfCards;
    return card;
}

describe("A report card whose query fails when it is counted, on SQLite", () => {
    let rawDb, proxy, rules, failures;

    beforeEach(() => {
        rawDb = open({});
        const cfg = EntityMappingConfig.getInstance();
        const tableMetaMap = SchemaGenerator.generateAll(cfg);
        rawDb.executeSync("PRAGMA foreign_keys = OFF");
        for (const sql of SchemaGenerator.generateCreateTableStatements(tableMetaMap)) rawDb.executeSync(sql);
        proxy = new SqliteProxy(rawDb, cfg, tableMetaMap, SchemaGenerator.buildRealmSchemaMap(cfg));
        proxy.write(() => {
            const create = (schema, data) => proxy.create(schema, data, true, {skipHydration: true});
            create("SubjectType", {uuid: "st", name: "Person", voided: false, active: true, type: "Person"});
            for (const name of ["asha", "bina", "chitra"]) {
                create("Individual", {uuid: name, firstName: name, registrationDate: new Date(2026, 0, 1), voided: false, subjectType: {uuid: "st"}, observations: []});
            }
        });

        // The real rule service, with only translation, the user and failure saving stubbed.
        failures = [];
        rules = Object.create(RuleEvaluationService.prototype);
        Object.defineProperty(rules, "db", {value: proxy});
        rules.I18n = {t: (key) => key};
        rules.saveFailedRules = (error, ruleUUID) => failures.push({ruleUUID, message: error.message});
        rules.getCommonParams = () => ({db: proxy});
    });

    afterEach(() => rawDb && rawDb.close());

    it("the query itself returns without throwing, so the rule's own error handling never sees the failure", () => {
        const results = rules.executeDashboardCardRule(reportCard("failing", FAILING_QUERY), []);
        assert.isUndefined(results.hasErrorMsg);
        assert.throws(() => results.length);
    });

    it("shows the error on that card's tile and saves it as a rule failure", () => {
        const tile = rules.getDashboardCardResult(reportCard("failing", FAILING_QUERY), []);

        assert.isTrue(tile.hasErrorMsg);
        assert.equal(tile.primaryValue, "Error");
        assert.equal(tile.secondaryValue, "queryExecutionError");
        assert.isFalse(tile.clickable);
        assert.deepEqual(failures.map((f) => f.ruleUUID), ["failing"]);
    });

    it("a good card counted after it still has its count", () => {
        rules.getDashboardCardResult(reportCard("failing", FAILING_QUERY), []);
        const tile = rules.getDashboardCardResult(reportCard("good", GOOD_QUERY), []);

        assert.isNotTrue(tile.hasErrorMsg);
        assert.equal(tile.primaryValue, 3);
    });

    it("a nested card whose results fail when counted shows an error on every sub-card", () => {
        const query = `({params}) => ({reportCards: [{cardName: 'one', lineListFunction: () => []}, {cardName: 'two', lineListFunction: () => []}].map((card) => ({...card, get primaryValue() { return params.db.objects('Individual').filtered('firstName CONTAINS $1', 'a').length; }}))})`;
        const tiles = rules.getDashboardCardResult(reportCard("nested", query, {nested: true, countOfCards: 2}), []);

        assert.lengthOf(tiles, 2);
        assert.isTrue(tiles.every((tile) => tile.hasErrorMsg === true));
    });

    it("tapping its tile, as a saved tile can be tapped with auto refresh off, opens nothing and saves the failure", () => {
        const service = Object.create(ReportCardService.prototype);
        service.getService = () => rules;

        const {result} = service.getReportCardResult(reportCard("failing", FAILING_QUERY), []);

        assert.isNull(result);
        assert.deepEqual(failures.map((f) => f.ruleUUID), ["failing"]);
    });

    it("a custom approval card whose query fails when counted shows the error on its tile", () => {
        const service = Object.create(ReportCardService.prototype);
        service.getService = () => rules;

        const tile = service.getCountForCustomApprovalCard(reportCard("approval", FAILING_QUERY), []);

        assert.isTrue(tile.hasErrorMsg);
        assert.equal(tile.secondaryValue, "queryExecutionError");
        assert.deepEqual(failures.map((f) => f.ruleUUID), ["approval"]);
    });
});
