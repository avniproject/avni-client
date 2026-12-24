import {Individual, SubjectType} from "openchs-models";
import {canSaveRegistrationDraft, createRegistrationDraft} from "../../src/state/RegistrationDraft";

describe("RegistrationDraft", () => {
    const subject = (overrides) => ({firstName: "Asha", registrationDate: new Date(), lowestAddressLevel: {uuid: "village"}, ...overrides});

    it("saves a draft once the name, registration date and lowest address are filled", () => {
        expect(canSaveRegistrationDraft(subject())).toBe(true);
    });

    it("does not save a draft while the address is only partly picked", () => {
        expect(canSaveRegistrationDraft(subject({lowestAddressLevel: undefined}))).toBe(false);
    });

    it("does not save a draft without a registration date or a name", () => {
        expect(canSaveRegistrationDraft(subject({registrationDate: null}))).toBe(false);
        expect(canSaveRegistrationDraft(subject({firstName: ""}))).toBe(false);
    });

    it("does not save a draft while the address is still the placeholder a new subject starts with", () => {
        expect(canSaveRegistrationDraft(subject({lowestAddressLevel: {uuid: Individual.getAddressLevelDummyUUID()}}))).toBe(false);
    });

    const draftSource = () => subject({uuid: "s1", subjectType: SubjectType.create("Distribution"), lowestAddressLevel: undefined, observations: []});

    it("keeps the group, role, start date and relation chosen on Add Member", () => {
        const startDate = new Date(2026, 11, 1);
        const draft = createRegistrationDraft(draftSource(), {
            totalMembers: "",
            member: {groupSubject: {uuid: "village"}, groupRole: {uuid: "role"}, membershipStartDate: {value: startDate}},
            individualRelative: {relation: {uuid: "son"}, individual: {uuid: "head"}}
        });
        expect(draft.that).toMatchObject({groupSubjectUUID: "village", groupRoleUUID: "role", membershipStartDate: startDate, relationUUID: "son", headOfHouseholdUUID: "head"});
    });

    it("sets the membership to null for a subject registered on its own, so an earlier draft's group is cleared", () => {
        const draft = createRegistrationDraft(draftSource(), {totalMembers: "3"});
        expect(draft.that).toMatchObject({totalMembers: "3", groupSubjectUUID: null, groupRoleUUID: null, membershipStartDate: null, relationUUID: null, headOfHouseholdUUID: null});
    });

    it("keeps the groups chosen in the form, and clears them once unselected", () => {
        const membershipStartDate = new Date(2026, 11, 1);
        const chosen = {groupSubjectObservations: [{concept: {uuid: "related-village"}, groupSubject: {groupSubject: {uuid: "village"}, groupRole: {uuid: "role"}, membershipStartDate}}]};
        expect(createRegistrationDraft(draftSource(), {}, chosen).getGroupAffiliations())
            .toEqual([{conceptUUID: "related-village", groupSubjectUUID: "village", groupRoleUUID: "role", membershipStartDate: membershipStartDate.toISOString()}]);
        expect(createRegistrationDraft(draftSource(), {}, {groupSubjectObservations: []}).that.groupAffiliations).toBeNull();
    });
});
