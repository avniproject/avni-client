import _ from 'lodash';

// A notice is shown wholly in one language, never a mix: the language picked if the notice is
// complete in it, else the app language if complete, else English (#2276).
export const ENGLISH = 'en';

// A locale may arrive as a code or as a LocaleMapping ({locale}); reduce both to the code.
export function localeCode(locale) {
    if (_.isNil(locale)) return null;
    if (_.isString(locale)) return locale;
    return _.isString(locale.locale) ? locale.locale : null;
}

// completeLanguages may be a stored list (Realm list or SQLite proxy), not a plain array.
export function completeLanguageCodes(completeLanguages) {
    return _.isNil(completeLanguages) ? [] : _.toArray(completeLanguages).map(localeCode).filter(_.isString);
}

export function chooseNoticeLanguage(appLocale, completeLanguages, chosenLocale) {
    const complete = completeLanguageCodes(completeLanguages);
    const chosen = localeCode(chosenLocale);
    if (chosen && _.includes(complete, chosen)) return chosen;
    const app = localeCode(appLocale);
    if (app && _.includes(complete, app)) return app;
    return ENGLISH;
}
