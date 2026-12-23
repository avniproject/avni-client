import Geo from "../../framework/geo";
import ErrorUtil from "../../framework/errorHandling/ErrorUtil";

export default class GeolocationActions {
    static setLocationError(state, action) {
        const error = action.value;
        if(error.code === Geo.ErrorCodes.INTERNAL_ERROR) {
            ErrorUtil.notifyBugsnag(new Error('Internal error in getting location'), "GeolocationActions");
        }
        // Only the code is read, so the same code again changes nothing; keeping the state avoids redrawing the form (#2274).
        if (state.locationError && state.locationError.code === error.code) return state;
        const newState = state.clone();
        newState.locationError = error;
        return newState;
    }
}
