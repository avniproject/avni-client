/**
 * #2268: a disabled user must be told the account is disabled, not "Authentication failure".
 * Cognito refuses a disabled user and a wrong password with the same NotAuthorizedException;
 * only the message tells them apart.
 *
 * Run: npx jest test/service/CognitoDisabledUserLoginTest.js --selectProjects unit
 */
jest.mock('react-native-randombytes', () => ({
    randomBytes: (n, cb) => { const b = new Uint8Array(n || 16); if (cb) cb(null, b); return b; },
}));
jest.mock('react-native-zip-archive', () => ({
    zip: jest.fn(), unzip: jest.fn(), subscribe: jest.fn(() => ({remove: jest.fn()})),
}));
jest.mock('react-native-keychain', () => ({
    getGenericPassword: jest.fn(async () => false),
    setGenericPassword: jest.fn(async () => {}),
    resetGenericPassword: jest.fn(async () => {}),
}));
jest.mock('../../src/utility/General', () => ({
    __esModule: true,
    default: {logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logDebug: jest.fn()},
}));
jest.mock('../../src/utility/Analytics', () => ({firebaseEvents: {}, logEvent: jest.fn()}));

// AuthService first: the auth providers import each other, and loading a provider first leaves its base class undefined.
const {LoginActions} = require('../../src/action/LoginActions');
const AuthService = require('../../src/service/AuthService').default;
const CognitoAuthService = require('../../src/service/CognitoAuthService').default;
const {USER_DISABLED, requiresReLogin} = require('../../src/service/AuthenticationError');
// The login screen comes before the first sync, so it can only show the messages bundled with the app.
const beforeSyncMessages = require('../../config/beforeSyncMessages.en.json');
const platformMessages = require('../../translations/en.json').translations;

function cognitoError(code, message) {
    const err = new Error(message);
    err.code = code;
    err.name = code;
    return err;
}

function authenticateFailingWith(cognitoErr) {
    const fakeService = {
        _createCognitoUser: () => ({
            authenticateUser: (details, callbacks) => callbacks.onFailure(cognitoErr),
        }),
    };
    return CognitoAuthService.prototype._authenticate.call(fakeService, 'u@org', 'p', {});
}

function loginMessageFor(cognitoErr) {
    const provider = {authenticate: () => authenticateFailingWith(cognitoErr)};
    const context = {get: (s) => (s === AuthService ? {getAuthProviderService: () => provider} : undefined)};
    return new Promise((resolve) => {
        LoginActions.onLoginStarted({userId: 'u@org', password: 'p'}, {failure: resolve}, context);
    });
}

describe('login as a disabled Cognito user', () => {
    it('reports the account as disabled', async () => {
        const msg = await loginMessageFor(cognitoError('NotAuthorizedException', 'User is disabled.'));
        expect(msg).toBe(USER_DISABLED);
        expect(beforeSyncMessages[msg]).toBe('User disabled, contact administrator');
        expect(platformMessages[msg]).toBe('User disabled, contact administrator');
    });

    it('still ends the session, as the generic failure did', async () => {
        const error = await authenticateFailingWith(cognitoError('NotAuthorizedException', 'User is disabled.')).catch(e => e);
        expect(error.authErrCode).toBe(USER_DISABLED);
        expect(requiresReLogin(error)).toBe(true);
    });

    it('leaves a wrong password as "Authentication failure"', async () => {
        const msg = await loginMessageFor(cognitoError('NotAuthorizedException', 'Incorrect username or password.'));
        expect(msg).toBe('Authentication failure');
    });

    it('leaves other Cognito refusals as "Authentication failure"', async () => {
        const msg = await loginMessageFor(cognitoError('UserNotFoundException', 'User is disabled.'));
        expect(msg).toBe('Authentication failure');
    });
});
