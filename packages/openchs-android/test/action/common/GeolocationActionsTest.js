jest.mock("../../../src/framework/errorHandling/ErrorUtil", () => ({__esModule: true, default: {notifyBugsnag: jest.fn()}}));

import GeolocationActions from "../../../src/action/common/GeolocationActions";
import ErrorUtil from "../../../src/framework/errorHandling/ErrorUtil";
import Geo from "../../../src/framework/geo";

// avni-client#2274: each location-error dispatch cloned the form state, and a new state object redraws the form,
// even when the error was the one already stored.
describe("GeolocationActions.setLocationError", () => {
    const stateWith = (locationError) => {
        const state = {locationError, clone: () => ({...state, clone: state.clone})};
        return state;
    };

    beforeEach(() => ErrorUtil.notifyBugsnag.mockClear());

    it("keeps the same state when the code is unchanged", () => {
        const state = stateWith({code: Geo.ErrorCodes.REQUEST_PENDING});
        expect(GeolocationActions.setLocationError(state, {value: {code: Geo.ErrorCodes.REQUEST_PENDING}})).toBe(state);
    });

    it("stores a different code in a new state", () => {
        const state = stateWith({code: Geo.ErrorCodes.REQUEST_PENDING});
        const next = GeolocationActions.setLocationError(state, {value: {code: Geo.ErrorCodes.TIMEOUT}});
        expect(next).not.toBe(state);
        expect(next.locationError.code).toBe(Geo.ErrorCodes.TIMEOUT);
    });

    it("stores the first error", () => {
        const state = stateWith(undefined);
        const next = GeolocationActions.setLocationError(state, {value: {code: Geo.ErrorCodes.REQUEST_PENDING}});
        expect(next.locationError.code).toBe(Geo.ErrorCodes.REQUEST_PENDING);
    });

    it("still reports a repeated internal error to Bugsnag", () => {
        const state = stateWith({code: Geo.ErrorCodes.INTERNAL_ERROR});
        GeolocationActions.setLocationError(state, {value: {code: Geo.ErrorCodes.INTERNAL_ERROR}});
        expect(ErrorUtil.notifyBugsnag).toHaveBeenCalledTimes(1);
    });
});
