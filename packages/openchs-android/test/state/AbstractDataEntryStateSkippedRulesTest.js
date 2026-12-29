// Decision and visit-schedule rules are skipped at the last page whenever any failure is stored.
// That is intended for a failing Validation rule; any other failure reaching the last page means
// the visit will save without its rules, so it must be reported.

jest.mock("../../src/framework/errorHandling/ErrorUtil", () => ({__esModule: true, default: {notifyBugsnag: jest.fn()}}));

import {assert} from "chai";
import {ValidationResult} from "avni-models";
import AbstractDataEntryState from "../../src/state/AbstractDataEntryState";
import ErrorUtil from "../../src/framework/errorHandling/ErrorUtil";

class StubDataEntryState extends AbstractDataEntryState {
    constructor(storedResults) {
        super(storedResults, {formElementIds: [], validate: () => []}, {currentPage: 1, formStartsAt: 1}, true, [], null, null, true);
    }

    getEntityType() {
        return "Encounter";
    }
}

const context = {get: () => ({getSettings: () => ({devSkipValidation: false})})};

function runLastPage(storedResults, ruleResults) {
    const state = new StubDataEntryState(storedResults);
    const action = {completed: jest.fn()};
    state._handleLastPageValidationResults(ruleResults, context, {}, action);
    return action;
}

describe("AbstractDataEntryState last page with stored failures", () => {
    beforeEach(() => ErrorUtil.notifyBugsnag.mockClear());

    it("reports when a non-rule failure makes the rules get skipped", () => {
        const action = runLastPage([ValidationResult.failure("ENCOUNTER_LOCATION", "giveLocationPermissions")], []);
        assert.equal(ErrorUtil.notifyBugsnag.mock.calls.length, 1);
        assert.include(ErrorUtil.notifyBugsnag.mock.calls[0][0].message, "ENCOUNTER_LOCATION");
        assert.isUndefined(action.completed.mock.calls[0][1], "decisions must still be skipped");
    });

    it("does not report when only the Validation rule failed", () => {
        const ruleFailure = ValidationResult.failure(undefined, "ruleSaysNo");
        runLastPage([], [ruleFailure]);
        assert.equal(ErrorUtil.notifyBugsnag.mock.calls.length, 0);
    });
});
