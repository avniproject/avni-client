// With trackLocation on and GPS off, the location failure must block Next on a general encounter
// as it does on a program encounter. Left non-blocking, the form saves but the decision and
// visit-schedule rules are skipped, so the next planned visit is never created (#2274).

jest.mock("../../src/utility/bugsnag", () => ({__esModule: true, default: {notify: jest.fn()}}));

import {assert} from "chai";
import {Encounter, Individual} from "openchs-models";
import EncounterActionState from "../../src/state/EncounterActionState";
import Wizard from "../../src/state/Wizard";
import Geo from "../../src/framework/geo";
import _ from "lodash";

function stateWithLocationError(trackLocation, code = Geo.ErrorCodes.SETTINGS_NOT_SATISFIED) {
    const individual = Individual.createEmptyInstance();
    individual.registrationDate = new Date(2026, 0, 1);
    const encounter = Encounter.createEmptyInstance();
    encounter.individual = individual;
    encounter.encounterDateTime = new Date();
    const formElementGroup = {formElementIds: [], validate: () => []};
    const state = new EncounterActionState([], formElementGroup, new Wizard(1), true, encounter, [], null, false);
    state.locationError = _.isNil(code) ? undefined : {code};
    const context = {
        get: () => ({
            getSettings: () => ({devSkipValidation: false}),
            getUserSettings: () => ({trackLocation}),
        }),
    };
    return {state, context};
}

describe("EncounterActionState location validation", () => {
    it("blocks Next when location is tracked and could not be captured", () => {
        const {state, context} = stateWithLocationError(true);
        state._handleNextInternal1(context);
        assert.isTrue(state.anyFailedResultForCurrentFEG());
    });

    it("does not block when location is not tracked", () => {
        const {state, context} = stateWithLocationError(false);
        state._handleNextInternal1(context);
        assert.isFalse(state.anyFailedResultForCurrentFEG());
    });

    [
        ["timed out", Geo.ErrorCodes.TIMEOUT, "locationNotFound"],
        ["no location provider", Geo.ErrorCodes.POSITION_UNAVAILABLE, "locationNotFound"],
        ["failed inside the location library", Geo.ErrorCodes.INTERNAL_ERROR, "locationNotFound"],
        ["still waiting for a fix", Geo.ErrorCodes.REQUEST_PENDING, "waitingForLocation"],
    ].forEach(([outcome, code, messageKey]) => {
        it(`blocks Next when the location request ${outcome}`, () => {
            const {state, context} = stateWithLocationError(true, code);
            state._handleNextInternal1(context);
            assert.isTrue(state.anyFailedResultForCurrentFEG());
            const stored = state.validationResults.find(vr => vr.formIdentifier === Encounter.validationKeys.ENCOUNTER_LOCATION);
            assert.equal(stored.messageKey, messageKey);
        });
    });

    it("does not block when no location was requested, as when editing", () => {
        const {state, context} = stateWithLocationError(true, null);
        state._handleNextInternal1(context);
        assert.isFalse(state.anyFailedResultForCurrentFEG());
    });

    it("does not block once a location is captured, even if an earlier request failed", () => {
        const {state, context} = stateWithLocationError(true, Geo.ErrorCodes.TIMEOUT);
        state.encounter.encounterLocation = {x: 1, y: 2};
        state._handleNextInternal1(context);
        assert.isFalse(state.anyFailedResultForCurrentFEG());
    });
});
