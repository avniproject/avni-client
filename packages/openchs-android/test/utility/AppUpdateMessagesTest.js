// The update strip's text (avni-client#2279) in every platform language, and in English before the first sync.
const KEYS = ['appUpdateAvailable', 'appUpdateButton', 'appUpdateDownloading', 'appUpdateDownloaded', 'appUpdateRestart', 'appUpdateWaitForSync'];
const LANGUAGES = ['en', 'gu_IN', 'hi_IN', 'ka_IN', 'mr_IN', 'ta_IN'];

describe('app update strip messages', () => {
    LANGUAGES.forEach((language) => {
        it(`has every strip message in ${language}`, () => {
            const file = require(`../../translations/${language}.json`);
            const messages = file.translations;
            KEYS.forEach((key) => expect(typeof messages[key] === 'string' && messages[key].length > 0).toBe(true));
        });
    });

    it('has every strip message in English before the first sync', () => {
        const beforeSync = require('../../config/beforeSyncMessages.en.json');
        expect(beforeSync.appUpdateAvailable).toBe('A new version of the app is available');
        expect(beforeSync.appUpdateWaitForSync).toBe('Restart after sync finishes');
        KEYS.forEach((key) => expect(beforeSync[key]).toBeTruthy());
    });

    it('names an analytics event for each update step', () => {
        jest.unmock('../../src/utility/Analytics');
        jest.doMock('@react-native-firebase/analytics', () => () => ({logEvent: jest.fn(), setUserProperties: jest.fn()}));
        const {firebaseEvents} = jest.requireActual('../../src/utility/Analytics');
        expect(firebaseEvents).toMatchObject({
            APP_UPDATE_SHOWN: 'app_update_shown',
            APP_UPDATE_TAPPED: 'app_update_tapped',
            APP_UPDATE_DOWNLOADED: 'app_update_downloaded',
            APP_UPDATE_RESTART: 'app_update_restart',
            APP_UPDATE_FAILED: 'app_update_failed',
        });
    });
});
