import _ from 'lodash';
import AvailableLocales from '../../config/AvailableLocales.json';

// A notice is shown wholly in one language, never a mix: the language picked if the notice is
// complete in it, else the app language if complete, else English if that is complete (#2276).
// Returns null when none of the three is complete: the notice has not synced, so callers
// (documentFor, the consent gate) treat null as "sync first" and show nothing.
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
    return _.includes(complete, ENGLISH) ? ENGLISH : null;
}

// The switch's choices: one per complete language, labelled from the app's locale list and in its
// order; a code the app does not know is labelled with the code and comes last.
export function languageOptions(completeLanguages) {
    const complete = _.uniq(completeLanguageCodes(completeLanguages));
    const known = AvailableLocales
        .filter((mapping) => _.includes(complete, mapping.locale))
        .map((mapping) => ({locale: mapping.locale, label: mapping.displayText}));
    const knownCodes = known.map((option) => option.locale);
    const unknown = complete
        .filter((code) => !_.includes(knownCodes, code))
        .map((code) => ({locale: code, label: code}));
    return [...known, ...unknown];
}
