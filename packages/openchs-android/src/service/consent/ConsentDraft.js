import _ from "lodash";
import {Observation} from "openchs-models";
import General from "../../utility/General";

// The consent taken so far on a registration, before the person is saved (#2278). The registration
// state holds it in memory, a draft registration stores it, and the save turns it into a Consent.
// The notice and language are the ones shown when the step opened, never re-read later.
export const CONSENT_DRAFT_FIELDS = [
    "signer", "guardianName", "guardianRelationship", "guardianPhone", "guardianIdentifiedBy",
    "guardianIdentifiedByNote", "guardianshipBasis", "reviewFlagged", "fieldWorkerConfirmed",
];

// Kept in the draft only, never on the Consent record: the answer to "Is this person under 18?" (#2285).
const DRAFT_KEYS = ["publishedNoticeUuid", "noticeLanguage", "versionLabel", "under18", ...CONSENT_DRAFT_FIELDS];

const valueJSONOf = (observation) =>
    _.isString(observation.valueJSON) ? observation.valueJSON : JSON.stringify(observation.valueJSON);

class ConsentDraft {
    // `document` is what PublishedConsentNoticeService.documentFor returned for the notice shown.
    static start(document) {
        return {
            publishedNoticeUuid: document.notice.uuid,
            noticeLanguage: document.language,
            versionLabel: _.get(document, "notice.versionLabel", null),
            consentDate: null,
            under18: null,
            ..._.fromPairs(CONSENT_DRAFT_FIELDS.map((field) => [field, null])),
            observations: [],
        };
    }

    static toStorable(draft) {
        if (_.isNil(draft)) return null;
        return {
            ..._.pick(draft, DRAFT_KEYS),
            consentDate: _.isNil(draft.consentDate) ? null : new Date(draft.consentDate).toISOString(),
            observations: _.map(draft.observations, (observation) => ({conceptUUID: observation.concept.uuid, valueJSON: valueJSONOf(observation)})),
        };
    }

    // conceptLookup(uuid) gives the concept on the phone; an answer whose question is gone is dropped.
    static fromStorable(stored, conceptLookup) {
        if (_.isNil(stored)) return null;
        const observations = _.flatMap(stored.observations, ({conceptUUID, valueJSON}) => {
            const concept = conceptLookup(conceptUUID);
            if (_.isNil(concept)) {
                General.logWarn("ConsentDraft", `Dropping a draft consent answer to question ${conceptUUID}, which is not on the phone`);
                return [];
            }
            return [Observation.create(concept, valueJSON)];
        });
        return {
            ..._.pick(stored, DRAFT_KEYS),
            consentDate: _.isNil(stored.consentDate) ? null : new Date(stored.consentDate),
            observations,
        };
    }
}

export default ConsentDraft;
