import _ from 'lodash';
import General from "../../utility/General";
import EntityService from "../../service/EntityService";
import {GroupRole, GroupSubject, Individual, ValidationResult} from 'avni-models';
import ObservationsHolderActions from "./ObservationsHolderActions";
import DraftSubjectService from "../../service/draft/DraftSubjectService";
import MessageService from "../../service/MessageService";
import {AlertMessage} from "../../views/common/AlertMessage";

export default class GroupAffiliationActions {

    static updateValue(state, action, context) {
        const newState = state.clone();
        const {formElement, groupSubjectUUID, groupSubjectRoleUUID} = action;
        const entityService = context.get(EntityService);
        const groupRole = entityService.findByUUID(groupSubjectRoleUUID, GroupRole.schema.name);
        const groupSubject = entityService.findByUUID(groupSubjectUUID, Individual.schema.name);
        if (_.isEmpty(groupRole) || _.isEmpty(groupSubject)) {
            General.logDebug("GroupAffiliationActions", "Group role, group subject or member subject not found skipping");
            return newState;
        }
        const existingGroupSubjectObs = _.find(newState.groupAffiliation.groupSubjectObservations,
            (obs) => !_.isNil(_.get(obs, "groupSubject.groupSubject.uuid")) && obs.concept.uuid === formElement.concept.uuid && groupSubject.uuid === obs.groupSubject.groupSubject.uuid);
        let groupSubjectEntity = null;
        if (!_.isNil(existingGroupSubjectObs) && !existingGroupSubjectObs.groupSubject.voided) {
            // Tapping the selected group clears it, as in other single-select questions.
            newState.groupAffiliation.groupSubjectObservations = newState.groupAffiliation.clearGroupSubjectObservation(formElement.concept);
        } else {
            groupSubjectEntity = _.isNil(existingGroupSubjectObs) ? GroupAffiliationActions.createEmptyGroupSubject(groupRole, groupSubject) : existingGroupSubjectObs.groupSubject;
            newState.groupAffiliation.groupSubjectObservations = newState.groupAffiliation.updateGroupSubjectObservations(formElement.concept, groupSubjectEntity);
        }
        const formElementStatuses = ObservationsHolderActions._getFormElementStatuses(newState, context);
        const hiddenFormElementStatus = _.filter(formElementStatuses, (form) => form.visibility === false);
        newState.observationsHolder.updatePrimitiveCodedObs(newState.filteredFormElements, formElementStatuses);
        newState.removeHiddenFormValidationResults(hiddenFormElementStatus);
        newState.handleValidationResults(GroupAffiliationActions._validate(formElement, groupSubjectEntity, newState.validationResults), context);
        return newState;
    }

    static restoreFromDraft(draftSubjectUUID, groupAffiliationState, context) {
        const {available, unavailableConcepts} = context.get(DraftSubjectService).getGroupAffiliations(draftSubjectUUID);
        available.forEach(({concept, group, groupRole, membershipStartDate}) => {
            const groupSubject = GroupAffiliationActions.createEmptyGroupSubject(groupRole, group);
            groupSubject.membershipStartDate = membershipStartDate;
            groupAffiliationState.groupSubjectObservations.push({concept, groupSubject});
        });
        if (!_.isEmpty(unavailableConcepts)) {
            const I18n = context.get(MessageService).getI18n();
            const questions = unavailableConcepts.map(({name}) => I18n.t(name)).join(', ');
            AlertMessage(I18n.t('draftCannotAddToGroupTitle'), I18n.t('draftGroupChoiceNotFound', {questions}));
        }
    }

    static createEmptyGroupSubject(groupRole, groupSubject) {
        const groupSubjectEntity = GroupSubject.createEmptyInstance();
        groupSubjectEntity.groupRole = groupRole;
        groupSubjectEntity.groupSubject = groupSubject;
        groupSubjectEntity.membershipStartDate = new Date();
        groupSubjectEntity.memberSubject = null;
        groupSubjectEntity.voided = false;
        return groupSubjectEntity;
    }

    static _validate(formElement, groupSubjectEntity, previousErrors) {
        const otherValidationErrors = previousErrors.filter(({formIdentifier, success}) => (formElement.uuid !== formIdentifier && !success));
        if (formElement.mandatory && _.isEmpty(groupSubjectEntity)) {
            otherValidationErrors.push(new ValidationResult(false, formElement.uuid, "emptyValidationMessage"));
        } else {
            otherValidationErrors.push(new ValidationResult(true, formElement.uuid));
        }
        return otherValidationErrors;
    }
}
