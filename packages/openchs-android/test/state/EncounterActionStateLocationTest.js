// With trackLocation on and GPS off, the location failure must block Next on a general encounter
// as it does on a program encounter. Left non-blocking, the form saves but the decision and
// visit-schedule rules are skipped, so the next planned visit is never created (#2274).

jest.mock("../../src/utility/bugsnag", () => ({__esModule: true, default: {notify: jest.fn()}}));

import {assert} from "chai";
import {Encounter, Individual} from "openchs-models";
import EncounterActionState from "../../src/state/EncounterActionState";
import Wizard from "../../src/state/Wizard";
import Geo from "../../src/framework/geo";

function stateWithLocationError(trackLocation) {
    const individual = Individual.createEmptyInstance();
    individual.registrationDate = new Date(2026, 0, 1);
    const encounter = Encounter.createEmptyInstance();
    encounter.individual = individual;
    encounter.encounterDateTime = new Date();
    const formElementGroup = {formElementIds: [], validate: () => []};
    const state = new EncounterActionState([], formElementGroup, new Wizard(1), true, encounter, [], null, false);
    state.locationError = {code: Geo.ErrorCodes.SETTINGS_NOT_SATISFIED};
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
});
