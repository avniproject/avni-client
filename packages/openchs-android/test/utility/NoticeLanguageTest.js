import {chooseNoticeLanguage, localeCode, ENGLISH} from '../../src/utility/NoticeLanguage';

describe('chooseNoticeLanguage', () => {
    it('opens in the app language when the notice is complete in it', () => {
        expect(chooseNoticeLanguage('hi_IN', ['en', 'hi_IN'])).toBe('hi_IN');
    });

    it('falls back wholly to English when the app language is not complete', () => {
        expect(chooseNoticeLanguage('ka_IN', ['en'])).toBe('en');
    });

    it('shows the language the person picked when it is complete', () => {
        expect(chooseNoticeLanguage('en', ['en', 'hi_IN'], 'hi_IN')).toBe('hi_IN');
    });

    it('ignores a picked language that is not complete', () => {
        expect(chooseNoticeLanguage('hi_IN', ['en', 'hi_IN'], 'ka_IN')).toBe('hi_IN');
    });

    it('reads a locale mapping object as its locale code', () => {
        expect(chooseNoticeLanguage({locale: 'hi_IN'}, ['en', 'hi_IN'])).toBe('hi_IN');
        expect(chooseNoticeLanguage('en', ['en', 'hi_IN'], {locale: 'hi_IN'})).toBe('hi_IN');
    });

    it('gives English when inputs are missing but English is complete', () => {
        expect(chooseNoticeLanguage(undefined, ['en'])).toBe(ENGLISH);
        expect(chooseNoticeLanguage(null, ['en'])).toBe(ENGLISH);
    });

    it('gives null, meaning sync first, when English is not complete either', () => {
        expect(chooseNoticeLanguage(undefined, undefined)).toBeNull();
        expect(chooseNoticeLanguage(null, [])).toBeNull();
        expect(chooseNoticeLanguage('ka_IN', [])).toBeNull();
        expect(chooseNoticeLanguage('ka_IN', ['hi_IN'])).toBeNull();
    });

    it('accepts an array-like list of complete languages, as a stored list arrives', () => {
        const arrayLike = {0: 'en', 1: 'hi_IN', length: 2};
        expect(chooseNoticeLanguage('hi_IN', arrayLike)).toBe('hi_IN');
    });
});

describe('localeCode', () => {
    it('returns a string as it is, a mapping as its locale, and null for nothing', () => {
        expect(localeCode('hi_IN')).toBe('hi_IN');
        expect(localeCode({locale: 'hi_IN'})).toBe('hi_IN');
        expect(localeCode(null)).toBeNull();
        expect(localeCode(undefined)).toBeNull();
    });
});

describe('languageOptions', () => {
    const {languageOptions} = require('../../src/utility/NoticeLanguage');

    it('labels complete languages from the app locale list, in that list order', () => {
        expect(languageOptions(['hi_IN', 'en'])).toEqual([
            {locale: 'en', label: 'English'},
            {locale: 'hi_IN', label: 'Hindi'}
        ]);
    });

    it('labels an unknown code with the code itself, after the known ones', () => {
        expect(languageOptions(['xx_IN', 'en'])).toEqual([
            {locale: 'en', label: 'English'},
            {locale: 'xx_IN', label: 'xx_IN'}
        ]);
    });

    it('accepts an array-like list and missing input', () => {
        expect(languageOptions({0: 'en', length: 1})).toEqual([{locale: 'en', label: 'English'}]);
        expect(languageOptions(undefined)).toEqual([]);
    });
});
