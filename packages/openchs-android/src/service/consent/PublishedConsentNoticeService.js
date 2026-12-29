import _ from "lodash";
import {PublishedConsentNotice} from "openchs-models";
import Service from "../../framework/bean/Service";
import BaseService from "../BaseService";
import General from "../../utility/General";
import {chooseNoticeLanguage, completeLanguageCodes, ENGLISH} from "../../utility/NoticeLanguage";

const first = (results) => (results.length === 0 ? null : results[0]);

// The phone keeps every notice version it syncs, so an old consent can always name the notice it was given on (#2278).
// Notice text comes only from a notice's documents, never from platform translations.
@Service("publishedConsentNoticeService")
class PublishedConsentNoticeService extends BaseService {
    constructor(db, context) {
        super(db, context);
    }

    getSchema() {
        return PublishedConsentNotice.schema.name;
    }

    _forSubjectType(subjectType) {
        return this.findAll().filtered("voided = false AND subjectTypeUuid = $0", subjectType.uuid);
    }

    getLive(subjectType) {
        if (_.isNil(subjectType)) return null;
        return first(this._forSubjectType(subjectType).filtered("status = $0", PublishedConsentNotice.status.live).sorted("versionOrder", true));
    }

    // The highest version on the phone, live or not: a notice may arrive out of order.
    getNewest(subjectType) {
        if (_.isNil(subjectType)) return null;
        return first(this._forSubjectType(subjectType).sorted("versionOrder", true));
    }

    allFor(subjectType) {
        if (_.isNil(subjectType)) return [];
        return [...this._forSubjectType(subjectType).sorted("versionOrder", false)];
    }

    // Any status, voided included: an old consent still names its notice.
    findByUuid(uuid) {
        if (_.isEmpty(uuid)) return null;
        return first(this.findAll().filtered("uuid = $0", uuid));
    }

    // A notice whose text cannot be read is treated as not synced: the caller asks for a sync, never crashes.
    _documents(notice) {
        if (_.isEmpty(notice.documents)) return {};
        try {
            const documents = JSON.parse(notice.documents);
            return _.isPlainObject(documents) ? documents : {};
        } catch (e) {
            General.logWarn("PublishedConsentNoticeService", `Notice ${notice.uuid} has text that cannot be read: ${e.message}`);
            return {};
        }
    }

    // The notice wholly in one language, or null when there is nothing to show (null means "sync first").
    documentFor(notice, appLocale, chosenLocale) {
        if (_.isNil(notice)) return null;
        const chosen = chooseNoticeLanguage(appLocale, notice.completeLanguages, chosenLocale);
        if (_.isNil(chosen)) return null;
        const documents = this._documents(notice);
        const language = _.isPlainObject(documents[chosen]) ? chosen : (_.isPlainObject(documents[ENGLISH]) ? ENGLISH : null);
        if (_.isNil(language)) return null;
        const document = documents[language];
        return {
            notice,
            language,
            completeLanguages: completeLanguageCodes(notice.completeLanguages),
            sections: document.sections || [],
            withdrawalSections: document.withdrawalSections || [],
            hash: _.isNil(document.hash) ? null : document.hash,
        };
    }

    // A withdrawal shows the newest notice on the phone; null when the phone has none.
    withdrawalDocumentFor(subjectType, appLocale, chosenLocale) {
        return this.documentFor(this.getNewest(subjectType), appLocale, chosenLocale);
    }
}

export default PublishedConsentNoticeService;
