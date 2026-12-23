import _ from "lodash";
import DraftSubjectService from "../../service/draft/DraftSubjectService";
import IndividualService from "../../service/IndividualService";

// Leaving a registration that carries a consent (#2285): the consent's photos and recordings are kept only while a
// draft or the saved person points at them; otherwise they are deleted, as they are when leaving the consent step.
// A page that holds the consent in its props, as the summary does, passes it in.
export function discardConsentEvidenceIfUnkept(view, entity, consentDraft = _.get(view, "state.consentDraft")) {
    if (_.isNil(consentDraft) || _.isEmpty(consentDraft.observations) || _.isNil(entity)) return;
    const context = view.context;
    if (!_.isNil(context.getService(DraftSubjectService).findByUUID(entity.uuid))) return;
    if (!_.isNil(context.getService(IndividualService).findByUUID(entity.uuid))) return;
    context.getService("consentService").discardUnsavedEvidence(consentDraft.observations);
}
