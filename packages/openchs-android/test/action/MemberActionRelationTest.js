import {Individual, IndividualRelation, IndividualRelative} from "openchs-models";
import {MemberAction} from "../../src/action/groupSubject/MemberAction";
import IndividualRelationshipTypeService from "../../src/service/relationship/IndividualRelationshipTypeService";
import IndividualRelationshipService from "../../src/service/relationship/IndividualRelationshipService";
import IndividualRelationGenderMappingService from "../../src/service/relationship/IndividualRelationGenderMappingService";

const relationNamed = (name) => {
    const relation = new IndividualRelation();
    relation.uuid = name;
    relation.name = name;
    return relation;
};
const son = relationNamed("son");
const daughter = relationNamed("daughter");
const params = {name: "Ravi Kumar", relation: "son"};
const services = new Map([
    [IndividualRelationshipTypeService, {findRelationProblem: ({relation}) => relation.uuid === "son" ? {messageKey: "relativeHasNoGender", params} : null}],
    [IndividualRelationGenderMappingService, {getGenderForRelation: () => [], getRelationsForGender: () => [son]}],
    [IndividualRelationshipService, {getRelatives: () => []}],
]);
const context = {get: (k) => services.get(k)};
const state = () => ({
    member: {groupSubject: {}, memberSubject: {}, groupRole: {isHouseholdMember: true}, membershipStartDate: {value: new Date()}},
    validationResults: [],
    individualRelative: IndividualRelative.createEmptyInstance(),
});

describe("Choosing the relation on Add Member", () => {
    it("shows why the relation cannot be used, and clears it when another one is chosen", () => {
        const blocked = MemberAction.selectRelation(state(), {value: son}, context);
        expect(blocked.validationResults).toEqual([expect.objectContaining(
            {success: false, formIdentifier: IndividualRelative.validationKeys.RELATION, messageKey: "relativeHasNoGender", extra: params})]);
        expect(MemberAction.selectRelation(blocked, {value: daughter}, context).validationResults).toEqual([]);
    });

    it("ignores a person left behind in a registration form that was not saved", () => {
        const afterGoingBack = state();
        const leftBehind = Individual.createEmptyInstance();
        Object.assign(leftBehind, {uuid: "left-behind", name: "Left Behind", gender: {uuid: "male", name: "Male"}});
        afterGoingBack.individualRelative.relative = leftBehind;
        const newState = MemberAction.selectRelation(afterGoingBack, {value: daughter}, context);
        expect(newState.validationResults).toEqual([]);
        expect(newState.individualRelative.relative.uuid).not.toBe("left-behind");
    });

    it("still checks the relation against an existing person who has been chosen", () => {
        const withMember = state();
        const chosen = Individual.createEmptyInstance();
        Object.assign(chosen, {uuid: "chosen", name: "Chosen", gender: {uuid: "male", name: "Male"}});
        withMember.member.memberSubject = chosen;
        expect(MemberAction.selectRelation(withMember, {value: daughter}, context).validationResults)
            .toContainEqual(expect.objectContaining({messageKey: "relativeRelationGenderMismatch"}));
    });
});
