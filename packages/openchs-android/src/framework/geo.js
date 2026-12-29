export default class Geo {
    static ErrorCodes = {
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
        PLAY_SERVICE_NOT_AVAILABLE: 4,
        SETTINGS_NOT_SATISFIED: 5,
        PERMISSION_NEVER_ASK_AGAIN: 6,
        // Not from the OS: set when a request starts, replaced by the fix or the real error.
        REQUEST_PENDING: 100,
        INTERNAL_ERROR: -1
    };

}