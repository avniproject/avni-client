import BaseService from "../BaseService";
import Service from "../../framework/bean/Service";
import _ from "lodash";
import {Concept, DraftSubject, GroupRole, Individual, IndividualRelation, IndividualRelative, ObservationsHolder} from "avni-models";
import FormMappingService from "../FormMappingService";
import IdentifierAssignmentService from "../IdentifierAssignmentService";
import EntityService from "../EntityService";
import IndividualRelationGenderMappingService from "../relationship/IndividualRelationGenderMappingService";
import UpdateMode from "../../repository/UpdateMode";

@Service("draftSubjectService")
class DraftSubjectService extends BaseService {

    constructor(db, context) {
        super(db, context);
    }

    getSchema() {
        return DraftSubject.schema.name;
    }

    saveDraftSubject(subject) {
        ObservationsHolder.convertObsForSave(subject.observations);
        const registrationForm = this.getService(FormMappingService).findRegistrationForm(subject.subjectType);
        this.transactionManager.write(() => {
            this.repository.create(subject, UpdateMode.Modified);
            this.getService(IdentifierAssignmentService).assignPopulatedIdentifiersFromObservations(registrationForm, subject.observations);
        });
    }

    // What Add Member had chosen when the draft was saved, or unavailableReason when the group cannot take the member now.
    getGroupMembership(draftSubjectUUID) {
        const draftSubject = this.findByUUID(draftSubjectUUID);
        if (!draftSubject.hasGroupMembership()) return null;

        const entityService = this.getService(EntityService);
        const groupSubject = entityService.findByUUID(draftSubject.groupSubjectUUID, Individual.schema.name);
        const groupRole = entityService.findByUUID(draftSubject.groupRoleUUID, GroupRole.schema.name);
        if (_.isNil(groupSubject) || groupSubject.voided || _.isNil(groupRole) || groupRole.voided)
            return {unavailableReason: 'draftGroupNotFound'};

        const membersInRole = _.filter(groupSubject.groupSubjects, (gs) => !gs.voided && gs.groupRole.uuid === groupRole.uuid);
        if (_.isNumber(groupRole.maximumNumberOfMembers) && membersInRole.length >= groupRole.maximumNumberOfMembers)
            return {unavailableReason: 'maxLimitReachedMsg'};

        const member = {groupSubject, groupRole, membershipStartDate: {value: draftSubject.membershipStartDate}, membershipEndDate: {}};
        const headOfHousehold = groupSubject.isHousehold() && groupRole.isHeadOfHousehold;
        const individualRelative = IndividualRelative.createEmptyInstance();
        let relativeGender;
        if (!_.isEmpty(draftSubject.relationUUID)) {
            const head = _.get(groupSubject.getHeadOfHouseholdGroupSubject(), 'memberSubject');
            const relation = entityService.findByUUID(draftSubject.relationUUID, IndividualRelation.schema.name);
            if (_.isNil(head) || head.uuid !== draftSubject.headOfHouseholdUUID || _.isNil(relation) || relation.voided)
                return {unavailableReason: 'draftHouseholdRelationChanged'};
            individualRelative.individual = head;
            individualRelative.relation = relation;
            relativeGender = _.map(this.getService(IndividualRelationGenderMappingService).getGenderForRelation(relation), ({gender}) => gender);
        }
        return {member, individualRelative, headOfHousehold, relativeGender};
    }

    // The groups chosen in the form when the draft was saved, and the questions whose group is no longer available.
    getGroupAffiliations(draftSubjectUUID) {
        const entityService = this.getService(EntityService);
        const affiliations = _.map(this.findByUUID(draftSubjectUUID).getGroupAffiliations(), (chosen) => ({
            concept: entityService.findByUUID(chosen.conceptUUID, Concept.schema.name),
            group: entityService.findByUUID(chosen.groupSubjectUUID, Individual.schema.name),
            groupRole: entityService.findByUUID(chosen.groupRoleUUID, GroupRole.schema.name),
            membershipStartDate: new Date(chosen.membershipStartDate)
        })).filter(({concept}) => !_.isNil(concept));
        const [available, unavailable] = _.partition(affiliations,
            ({group, groupRole}) => !_.isNil(group) && !group.voided && !_.isNil(groupRole) && !groupRole.voided);
        return {available, unavailableConcepts: _.map(unavailable, 'concept')};
    }

    deleteDraftSubjectByUUID(subjectUUID) {
        const draftSubject = this.findByUUID(subjectUUID);
        if (draftSubject) {
            this.transactionManager.write(() => {
                this.repository.deleteInTransaction(draftSubject.observations);
                this.safeDelete(draftSubject.registrationLocation);
                this.repository.deleteInTransaction(draftSubject);
            });
        }
    }
}

export default DraftSubjectService;
