// The relative-age check (e.g. a son older than his father) files its failure under the key value
// "RELATIVE", so the blocking list must hold the key values, not the constant names.

jest.mock("../../src/utility/bugsnag", () => ({__esModule: true, default: {notify: jest.fn()}}));

import {assert} from "chai";
import {Individual, ValidationResult} from "openchs-models";
import IndividualRegistrationState from "../../src/state/IndividualRegistrationState";
import HouseholdState from "../../src/state/HouseholdState";
import Wizard from "../../src/state/Wizard";

function firstPageState() {
    const formElementGroup = {formElementIds: [], validate: () => []};
    return new IndividualRegistrationState([], formElementGroup, new Wizard(2), [], null, true, Individual.createEmptyInstance(), null, true, [], null, null);
}

describe("IndividualRegistrationState household relative checks", () => {
    it("blocks Next when the relative's age does not fit the relation", () => {
        const state = firstPageState();
        state.validationResults = [ValidationResult.failure(HouseholdState.validationKeys.RELATIVE_AGE, "sonIsOlder")];
        assert.isTrue(state.anyFailedResultForCurrentFEG());
    });

    it("blocks Next when the relative's gender does not fit the relation", () => {
        const state = firstPageState();
        state.validationResults = [ValidationResult.failure(HouseholdState.validationKeys.RELATIVE_GENDER, "genderDoesNotMatchWithRelativeGender")];
        assert.isTrue(state.anyFailedResultForCurrentFEG());
    });
});
