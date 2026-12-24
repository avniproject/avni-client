import BaseService from "./../BaseService";
import Service from "../../framework/bean/Service";
import {IndividualRelationshipType} from 'avni-models';
import _ from 'lodash';
import IndividualRelationGenderMappingService from "./IndividualRelationGenderMappingService";
import {AlertMessage} from "../../views/common/AlertMessage";
import MessageService from "../MessageService";

@Service("individualRelationshipTypeService")
class IndividualRelationshipService extends BaseService {
    constructor(db, context) {
        super(db, context);
    }

    getSchema() {
        return IndividualRelationshipType.schema.name;
    }


    isRelationshipTypeApplicable(relationshipType, possibleRelationsWithIndividual, relation) {
        return _.some(possibleRelationsWithIndividual, (possibleRelation) =>
            (possibleRelation.uuid === relationshipType.individualAIsToBRelation.uuid && relation.uuid === relationshipType.individualBIsToARelation.uuid) || (possibleRelation.uuid === relationshipType.individualBIsToARelation.uuid && relation.uuid === relationshipType.individualAIsToBRelation.uuid));
    }

    getApplicableRelationshipTypes({individual, relation}) {
        const relationshipTypes = this.repository.findAll()
            .filtered(`voided=false`)
            .filtered(`individualAIsToBRelation.uuid="${relation.uuid}" OR individualBIsToARelation.uuid="${relation.uuid}"`);
        const possibleRelationsWithIndividual = this.getService(IndividualRelationGenderMappingService).getRelationsForGender(individual.gender);
        return relationshipTypes.filter(rt => this.isRelationshipTypeApplicable(rt, possibleRelationsWithIndividual, relation));
    }

    // Why the relation cannot be recorded for this individual, or null when it can.
    findRelationProblem(individualRelative) {
        const {individual, relation} = individualRelative;
        const I18n = this.getService(MessageService).getI18n();
        const problem = (messageKey) => ({
            messageKey,
            params: {
                relation: I18n.t(relation.name),
                name: individual.nameString,
                gender: I18n.t(_.get(individual, 'gender.name', ''))
            }
        });
        if (_.isEmpty(_.get(individual, 'gender.uuid'))) return problem('relativeHasNoGender');
        const applicableCount = this.getApplicableRelationshipTypes(individualRelative).length;
        if (applicableCount === 0) return problem('relationNotSetUp');
        if (applicableCount > 1) return problem('relationSetUpMoreThanOnce');
        return null;
    }

    getRelationshipType(individualRelative) {
        const problem = this.findRelationProblem(individualRelative);
        if (_.isNil(problem)) return this.getApplicableRelationshipTypes(individualRelative)[0];

        const I18n = this.getService(MessageService).getI18n();
        AlertMessage(I18n.t('notSavedTitle'), I18n.t(problem.messageKey, problem.params));
        // The alert names the person; the error is logged and reported, so it does not.
        const error = new Error(problem.messageKey);
        // Callers must not show another alert over this one.
        error.userAlerted = true;
        throw error;
    }
}

export default IndividualRelationshipService;
