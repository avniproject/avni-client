import GroupSubjectService from "../../service/GroupSubjectService";
import _ from 'lodash';
import {ActionEligibilityResponse} from "rules-config";
import {Individual, IndividualRelation, IndividualRelative, SubjectType, ValidationResult} from 'avni-models';
import EntityService from "../../service/EntityService";
import IndividualRelationshipService from "../../service/relationship/IndividualRelationshipService";
import IndividualRelationshipTypeService from "../../service/relationship/IndividualRelationshipTypeService";
import IndividualRelationGenderMappingService from "../../service/relationship/IndividualRelationGenderMappingService";
import General from '../../utility/General';
import {IndividualRegistrationDetailsActions} from "../individual/IndividualRegistrationDetailsActions";

export class MemberAction {

    static getInitialState(context) {
        const relations = context.get(EntityService).loadAllNonVoided(IndividualRelation.schema.name);
        return {
            member: {
                groupSubject: {},
                memberSubject: {},
                groupRole: {},
                membershipStartDate: {value: new Date()},
                membershipEndDate: {},
                removalReasonConceptUUID: null
            },
            groupRoles: [],
            validationResults: [],
            messageDisplayed: true,
            relations,
            individualRelative: IndividualRelative.createEmptyInstance(),
            workListUpdated: false
        }
    }

    static clone(state) {
        const validationResults = [];
        state.validationResults.forEach((validationResult) => {
            validationResults.push(ValidationResult.clone(validationResult));
        });
        const member = MemberAction.cloneMember(state.member);
        return {
            member,
            groupRoles: state.groupRoles,
            relations: state.relations,
            individualRelative: state.individualRelative.cloneForEdit(),
            validationResults: validationResults,
            messageDisplayed: state.messageDisplayed,
            workListUpdated: state.workListUpdated,
            relativeGender: state.relativeGender,
        };
    }

    static cloneMember(member) {
        return {
            uuid: member.uuid,
            groupSubject: member.groupSubject,
            memberSubject: member.memberSubject,
            groupRole: member.groupRole,
            membershipStartDate: member.membershipStartDate,
            membershipEndDate: member.membershipEndDate,
            removalReasonConceptUUID: member.removalReasonConceptUUID,
        }
    }

    static onLoad(state, action, context) {
        const newState = MemberAction.getInitialState(context);
        if (!_.isNil(action.params)) {
            const groupSubject = action.params.groupSubject;
            newState.member = MemberAction.cloneMember(context.get(GroupSubjectService).findByUUID(groupSubject.uuid));
            newState.member.membershipStartDate = {value: groupSubject.membershipStartDate};
            newState.member.membershipEndDate = {value: groupSubject.membershipEndDate};
            newState.member.removalReasonConceptUUID = groupSubject.removalReasonConceptUUID;
            MemberAction._getRelative(newState.member.groupSubject, newState.member.memberSubject, newState, context);
            newState.groupRoles = context.get(GroupSubjectService).getGroupRoles(newState.member.groupSubject.subjectType);
        } else {
            const groupSubject = action.groupSubject;
            newState.groupRoles = context.get(GroupSubjectService).getGroupRoles(groupSubject.subjectType);
            newState.member.groupSubject = groupSubject;
        }
        MemberAction.autoAssignRoleIfRequired(newState, newState.member.groupSubject, newState.groupRoles, context);
        return newState;
    }

    static _getRelative(groupSubject, memberSubject, state, context) {
        if (!groupSubject.isHousehold() || _.isEmpty(groupSubject.getHeadOfHouseholdGroupSubject())) {
            return;
        }
        const headOfHousehold = groupSubject.getHeadOfHouseholdGroupSubject().memberSubject;
        const relatives = context.get(IndividualRelationshipService).getRelatives(headOfHousehold);
        const subjectRelative = relatives.filter(({relative}) => relative.uuid === memberSubject.uuid);
        if (subjectRelative.length > 0) {
            const relationship = subjectRelative[0];
            state.individualRelative.individual = headOfHousehold;
            state.individualRelative.relation = relationship.relation;
            state.individualRelative.relative = memberSubject;
        } else {
            state.individualRelative = IndividualRelative.createEmptyInstance();
            state.individualRelative.individual = headOfHousehold;
        }
    }

    static autoAssignRoleIfRequired(state, groupSubject, groupRoles, context) {
        if (groupSubject.isHousehold() && _.isEmpty(state.member.groupRole)) {
            const groupSubjects = groupSubject.groupSubjects.filter(({voided}) => !voided);
            const headOfHouseholdGroupSubject = groupSubject.getHeadOfHouseholdGroupSubject();
            if (groupSubjects.length === 0 || _.isEmpty(headOfHouseholdGroupSubject)) {
                state.member.groupRole = _.find(groupRoles, groupRole => groupRole.isHeadOfHousehold)
            } else {
                state.member.groupRole = _.find(groupRoles, groupRole => groupRole.isHouseholdMember);
                state.individualRelative.individual = headOfHouseholdGroupSubject.memberSubject;
            }
        }
    }

    static selectRelation(state, action, context) {
        const newState = MemberAction.clone(state);
        newState.individualRelative.relation = action.value;
        newState.relativeGender = _.map(context.get(IndividualRelationGenderMappingService).getGenderForRelation(action.value), ({gender}) => gender);
        // Without a chosen member this may still hold the person from a registration form the user backed out of.
        newState.individualRelative.relative = _.isEmpty(newState.member.memberSubject.uuid) ? Individual.createEmptyInstance() : newState.member.memberSubject;
        MemberAction.handleValidationResults(newState, MemberAction.validateRelative(newState, context));
        const problem = context.get(IndividualRelationshipTypeService).findRelationProblem(newState.individualRelative);
        if (!_.isNil(problem))
            MemberAction.handleValidationResult(newState, ValidationResult.failure(IndividualRelative.validationKeys.RELATION, problem.messageKey, problem.params));
        return newState;
    }

    static handleValidationResult(state, validationResult) {
        _.remove(state.validationResults, (existingValidationResult) => existingValidationResult.formIdentifier === validationResult.formIdentifier);
        if (!validationResult.success) {
            state.validationResults.push(validationResult);
        }
    }

    static handleValidationResults(state, validationResults) {
        state.validationResults = validationResults.filter(validationResult => !validationResult.success);
    }
    
    static checkMemberEligibility(member, group, context) {
        try {
            return IndividualRegistrationDetailsActions.checkMemberAdditionEligibility(
                member, group, context
            );
        } catch (error) {
            return ActionEligibilityResponse.createAllowedResponse();
        }
    }

    static validateFieldForEmpty(value, key) {
        if (value instanceof Date) {
            return _.isNil(value) ? ValidationResult.failure(key, 'emptyValidationMessage') : ValidationResult.successful(key);
        }
        return _.isEmpty(value) ? ValidationResult.failure(key, 'emptyValidationMessage') : ValidationResult.successful(key);
    }

    static checkValidationErrors(state, validationResults) {
        const validationErrors = validationResults;
        if (_.isEmpty(state.member.groupRole))
            validationErrors.push(ValidationResult.failure('ROLE', 'emptyValidationMessage'));
        if (_.isNil(state.member.membershipStartDate.value))
            validationErrors.push(ValidationResult.failure('MEMBERSHIP_START_DATE', 'emptyValidationMessage'));
        MemberAction.handleValidationResults(state, validationErrors);
    }

    static onSave(state, action, context) {
        try {
            const newState = MemberAction.clone(state);
            const groupRole = state.member.groupRole;
            MemberAction.checkValidationErrors(newState, MemberAction.validateRelative(newState, context));
            if (_.isEmpty(newState.validationResults)) {
                context.get(GroupSubjectService).addMember(newState.member, groupRole.isHouseholdMember, newState.individualRelative);
                action.cb();
            }
            return newState;
        } catch (error) {
            General.logError('MemberAction.onSave', error);
            return MemberAction.clone(state);
        }
    }

    static validateRelative(state, context) {
        const {member, individualRelative} = state;
        if (!member.groupRole.isHouseholdMember || !individualRelative.relativeAndRelationSelected()) {
            return []
        }
        const validRelations = context.get(IndividualRelationGenderMappingService).getRelationsForGender(state.individualRelative.relative.gender);
        const existingRelatives = context.get(IndividualRelationshipService).getRelatives(state.individualRelative.individual);
        return state.individualRelative.validateSelectedRelation(validRelations, existingRelatives);
    }

    static addRole(state, action, context) {
        const newState = MemberAction.clone(state);
        newState.member.groupRole = action.value;
        MemberAction.handleValidationResult(newState, MemberAction.validateFieldForEmpty(action.value, 'ROLE'));
        const groupSubjects = newState.member.groupSubject.groupSubjects;
        const currentMemberCount = _.filter(groupSubjects, groupSubject => groupSubject.voided === false && groupSubject.groupRole.uuid === action.value.uuid).length;
        const maximumNumberOfMembers = newState.member.groupRole.maximumNumberOfMembers;
        const validationError = currentMemberCount === maximumNumberOfMembers ? ValidationResult.failure('ROLE', 'maxLimitReachedMsg') : ValidationResult.successful('ROLE');
        MemberAction.handleValidationResult(newState, validationError);
        return newState;
    }

    static addMember(state, action, context) {
        const allValidationResults = [];
        const newState = MemberAction.clone(state);
        newState.member.memberSubject = action.value;
        newState.individualRelative.relative = action.value;
        
        const groupSubjects = newState.member.groupSubject.groupSubjects;
        
        // Check if member is already present in the group
        const alreadyPresent = _.find(groupSubjects, groupSubject => 
            groupSubject.memberSubject.uuid === newState.member.memberSubject.uuid && 
            groupSubject.voided === false);
        
        const validationError = !_.isEmpty(alreadyPresent) ? 
            ValidationResult.failure('GROUP_MEMBER', 'memberAlreadyAddedMessage') : 
            ValidationResult.successful('GROUP_MEMBER');

        // Add the member validation error for already present member
        if (validationError && !validationError.success) {
            allValidationResults.push(validationError);
        }

        // Check member addition eligibility
        const eligibilityResult = MemberAction.checkMemberEligibility(newState.member.memberSubject, newState.member.groupSubject, context);
        if (eligibilityResult.isDisallowed()) {
            allValidationResults.push(ValidationResult.failure('GROUP_MEMBER', eligibilityResult.getMessage()));
        }
        
        // Get validation results from relation validation if applicable
        const relationValidationResults = newState.member.groupRole.isHouseholdMember ? 
            MemberAction.validateRelative(newState, context) : [];
        allValidationResults.push(...relationValidationResults);

        
        // Add role validation error
        const roleValidationError = MemberAction.validateFieldForEmpty(newState.member.groupRole, 'ROLE');
        if (!roleValidationError.success) {
            allValidationResults.push(roleValidationError);
        }
        
        // Check role member count limit
        if (newState.member.groupRole) {
            const groupSubjects = newState.member.groupSubject.groupSubjects;
            const currentMemberCount = _.filter(groupSubjects, groupSubject => 
                groupSubject.voided === false && 
                groupSubject.groupRole.uuid === newState.member.groupRole.uuid
            ).length;
            const maximumNumberOfMembers = newState.member.groupRole.maximumNumberOfMembers;
            if (currentMemberCount === maximumNumberOfMembers) {
                allValidationResults.push(ValidationResult.failure('ROLE', 'maxLimitReachedMsg'));
            }
        }
        
        // Set all validation errors in state
        MemberAction.handleValidationResults(newState, allValidationResults);
        return newState;
    }

    static addMembershipStartDate(state, action, context) {
        const newState = MemberAction.clone(state);
        newState.member.membershipStartDate = {value: action.value};
        MemberAction.handleValidationResult(newState, MemberAction.validateFieldForEmpty(action.value, 'MEMBERSHIP_START_DATE'));
        return newState;
    }

    static addMembershipEndDate(state, action) {
        const newState = MemberAction.clone(state);
        newState.member.membershipEndDate = {value: action.value};
        MemberAction.handleValidationResult(newState, MemberAction.validateFieldForEmpty(action.value, 'MEMBERSHIP_END_DATE'));
        return newState;
    }

    static displayMessage(state) {
        const newState = MemberAction.clone(state);
        newState.messageDisplayed = false;
        return newState;
    }

    static onDeleteMember(state, action, context) {
        const newState = MemberAction.clone(state);
        MemberAction.handleValidationResult(newState,
            _.isNil(state.member.membershipEndDate.value)
                ? ValidationResult.failure('MEMBERSHIP_END_DATE', 'emptyValidationMessage')
                : ValidationResult.successful('MEMBERSHIP_END_DATE'));

        const groupSubjectType = newState.member.groupSubject.subjectType;
        const removalReasonParentUUID = groupSubjectType
            && _.isFunction(groupSubjectType.getSetting)
            && groupSubjectType.getSetting(SubjectType.settingKeys.removalReasonConceptUuid);
        MemberAction.handleValidationResult(newState,
            removalReasonParentUUID && _.isNil(newState.member.removalReasonConceptUUID)
                ? ValidationResult.failure('REMOVAL_REASON', 'emptyValidationMessage')
                : ValidationResult.successful('REMOVAL_REASON'));

        if (_.isEmpty(newState.validationResults)) {
            context.get(GroupSubjectService).deleteMember(newState.member);
            action.cb();
        }
        return newState;
    }

    static onRemovalReasonSelect(state, action) {
        const newState = MemberAction.clone(state);
        newState.member.removalReasonConceptUUID = action.value;
        _.remove(newState.validationResults, vr => vr.formIdentifier === 'REMOVAL_REASON');
        return newState;
    }
}

const ActionPrefix = 'AddNewMember';
const AddNewMemberActions = {
    ON_LOAD: `${ActionPrefix}.ON_LOAD`,
    ON_ROLE_SELECT: `${ActionPrefix}.ON_ROLE_SELECT`,
    ON_MEMBER_SELECT: `${ActionPrefix}.ON_MEMBER_SELECT`,
    ON_MEMBERSHIP_START_DATE_SELECT: `${ActionPrefix}.ON_MEMBERSHIP_START_DATE_SELECT`,
    ON_MEMBERSHIP_END_DATE_SELECT: `${ActionPrefix}.ON_MEMBERSHIP_END_DATE_SELECT`,
    ON_SAVE: `${ActionPrefix}.ON_SAVE`,
    ON_DELETE_MEMBER: `${ActionPrefix}.ON_DELETE_MEMBER`,
    ON_REMOVAL_REASON_SELECT: `${ActionPrefix}.ON_REMOVAL_REASON_SELECT`,
    DISPLAY_MESSAGE: `${ActionPrefix}.DISPLAY_MESSAGE`,
    ON_RELATION_SELECT: `${ActionPrefix}.ON_RELATION_SELECT`,
};

const AddMemberActionMap = new Map([
    [AddNewMemberActions.ON_LOAD, MemberAction.onLoad],
    [AddNewMemberActions.ON_SAVE, MemberAction.onSave],
    [AddNewMemberActions.ON_DELETE_MEMBER, MemberAction.onDeleteMember],
    [AddNewMemberActions.ON_REMOVAL_REASON_SELECT, MemberAction.onRemovalReasonSelect],
    [AddNewMemberActions.ON_MEMBER_SELECT, MemberAction.addMember],
    [AddNewMemberActions.ON_MEMBERSHIP_START_DATE_SELECT, MemberAction.addMembershipStartDate],
    [AddNewMemberActions.ON_MEMBERSHIP_END_DATE_SELECT, MemberAction.addMembershipEndDate],
    [AddNewMemberActions.ON_ROLE_SELECT, MemberAction.addRole],
    [AddNewMemberActions.DISPLAY_MESSAGE, MemberAction.displayMessage],
    [AddNewMemberActions.ON_RELATION_SELECT, MemberAction.selectRelation],
]);

export {AddNewMemberActions, AddMemberActionMap}
