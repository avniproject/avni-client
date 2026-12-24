jest.mock("../../../src/framework/bean/Service", () => () => (target) => target);
jest.mock("../../../src/store/AppStore", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/framework/db/RealmFactory", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/views/common/AlertMessage", () => ({AlertMessage: jest.fn()}));

import {EntityMappingConfig, GroupRole, GroupSubject} from "openchs-models";
import {open} from "@op-engineering/op-sqlite";
import MigrationRunner from "../../../src/framework/db/MigrationRunner";
import {journal, sqlFiles} from "../../../src/framework/db/migrations/drizzleMigrations";
import SchemaGenerator from "../../../src/framework/db/SchemaGenerator";
import SqliteProxy from "../../../src/framework/db/SqliteProxy";
import RepositoryFactory from "../../../src/repository/RepositoryFactory";
import EntityService from "../../../src/service/EntityService";
import IndividualRelationGenderMappingService from "../../../src/service/relationship/IndividualRelationGenderMappingService";
import DraftSubjectService from "../../../src/service/draft/DraftSubjectService";
import UpdateMode from "../../../src/repository/UpdateMode";
import {createRegistrationDraft} from "../../../src/state/RegistrationDraft";
import GroupAffiliationState from "../../../src/state/GroupAffiliationState";
import GroupAffiliationActions from "../../../src/action/common/GroupAffiliationActions";
import MessageService from "../../../src/service/MessageService";
import {AlertMessage} from "../../../src/views/common/AlertMessage";

const upTo = (idx) => ({entries: journal.entries.filter(e => e.idx <= idx)});
const startDate = new Date(2026, 11, 1);

describe("The group membership kept on a registration draft, on a migrated SQLite database", () => {
    let rawDb, proxy, service;

    beforeEach(() => {
        rawDb = open({});
        rawDb.executeSync("PRAGMA foreign_keys = OFF");
        new MigrationRunner(rawDb).runMigrations(upTo(10), sqlFiles);
        rawDb.executeSync("INSERT INTO draft_subject (uuid, first_name, registration_date, updated_on) VALUES ('old-draft', 'Old', 1, 1)");
        new MigrationRunner(rawDb).runMigrations(journal, sqlFiles);

        const cfg = EntityMappingConfig.getInstance();
        proxy = new SqliteProxy(rawDb, cfg, SchemaGenerator.generateAll(cfg), SchemaGenerator.buildRealmSchemaMap(cfg));
        const repositoryFactory = new RepositoryFactory(proxy);
        const services = new Map();
        const context = {getRepositoryFactory: () => repositoryFactory, getService: (k) => services.get(k)};
        services.set(EntityService, new EntityService(proxy, context));
        services.set(IndividualRelationGenderMappingService, new IndividualRelationGenderMappingService(proxy, context));
        service = new DraftSubjectService(proxy, context);

        create("SubjectType", {uuid: "st-village", name: "Village", type: "Group", group: true});
        create("SubjectType", {uuid: "st-house", name: "House", type: "Household", group: true, household: true});
        create("SubjectType", {uuid: "st-member", name: "Member", type: "Person"});
        create("AddressLevel", {uuid: "address", name: "Address", level: 1, voided: false});
        addRole("role", "st-village", "Distribution", 2);
        addRole("head-role", "st-house", GroupRole.householdRoles.head, 1);
        addRole("member-role", "st-house", GroupRole.householdRoles.member, 50);
        addSubject("village", "st-village");
        addSubject("house", "st-house");
    });

    afterEach(() => rawDb && rawDb.close());

    const create = (schema, data) => proxy.write(() => proxy.create(schema, data, true, {skipHydration: true}));
    const addRole = (uuid, type, role, maximumNumberOfMembers) => create("GroupRole", {uuid, role,
        groupSubjectType: {uuid: type}, memberSubjectType: {uuid: "st-member"}, minimumNumberOfMembers: 0, maximumNumberOfMembers, voided: false});
    const addSubject = (uuid, type, overrides) => create("Individual", {uuid, firstName: uuid, name: uuid,
        subjectType: {uuid: type}, registrationDate: startDate, voided: false, ...overrides});
    const addMembership = (uuid, group, role) => {
        addSubject(`${uuid}-person`, "st-member");
        create("GroupSubject", {uuid, groupSubject: {uuid: group}, memberSubject: {uuid: `${uuid}-person`}, groupRole: {uuid: role}, voided: false});
    };
    const addSonRelation = () => {
        create("Gender", {uuid: "male", name: "Male", voided: false});
        create("IndividualRelation", {uuid: "son", name: "son", voided: false});
        create("IndividualRelationGenderMapping", {uuid: "son-male", relation: {uuid: "son"}, gender: {uuid: "male"}, voided: false});
    };
    const saveDraft = (household, groupAffiliation) => {
        const subject = {uuid: "s1", subjectType: proxy.objectForPrimaryKey("SubjectType", "st-member"), firstName: "Asha", registrationDate: startDate, observations: [],
            lowestAddressLevel: proxy.objectForPrimaryKey("AddressLevel", "address")};
        const draft = createRegistrationDraft(subject, {totalMembers: "", ...household}, groupAffiliation);
        proxy.write(() => service.repository.create(draft, UpdateMode.Modified));
    };
    const memberOf = (group, role) => ({groupSubject: {uuid: group}, groupRole: {uuid: role}, membershipStartDate: {value: startDate}});

    it("opens a draft saved before the upgrade as one without a group", () => {
        expect(service.getGroupMembership("old-draft")).toBeNull();
    });

    it("restores the group, role and start date", () => {
        saveDraft({member: memberOf("village", "role")});
        const {member, headOfHousehold, relativeGender} = service.getGroupMembership("s1");
        expect(member.groupSubject.uuid).toBe("village");
        expect(member.groupRole.uuid).toBe("role");
        expect(member.membershipStartDate.value).toEqual(startDate);
        expect(headOfHousehold).toBe(false);
        expect(relativeGender).toBeUndefined();
    });

    it("clears the group when the same draft is saved again without one", () => {
        saveDraft({member: memberOf("village", "role")});
        saveDraft({});
        expect(service.getGroupMembership("s1")).toBeNull();
    });

    it("reports a group that is voided or gone from the phone", () => {
        saveDraft({member: memberOf("not-here", "role")});
        expect(service.getGroupMembership("s1")).toEqual({unavailableReason: "draftGroupNotFound"});
        saveDraft({member: memberOf("village", "role")});
        addSubject("village", "st-village", {voided: true});
        expect(service.getGroupMembership("s1")).toEqual({unavailableReason: "draftGroupNotFound"});
    });

    it("reports a role that has filled up since the draft was saved", () => {
        saveDraft({member: memberOf("village", "role")});
        addMembership("gs1", "village", "role");
        expect(service.getGroupMembership("s1").member.groupRole.uuid).toBe("role");
        addMembership("gs2", "village", "role");
        expect(service.getGroupMembership("s1")).toEqual({unavailableReason: "maxLimitReachedMsg"});
    });

    it("restores a head of household", () => {
        saveDraft({member: memberOf("house", "head-role")});
        expect(service.getGroupMembership("s1").headOfHousehold).toBe(true);
    });

    it("restores a household member's relation to the head", () => {
        addSonRelation();
        addMembership("gs-head", "house", "head-role");
        saveDraft({member: memberOf("house", "member-role"), individualRelative: {relation: {uuid: "son"}, individual: {uuid: "gs-head-person"}}});
        const {headOfHousehold, individualRelative, relativeGender} = service.getGroupMembership("s1");
        expect(headOfHousehold).toBe(false);
        expect(individualRelative.individual.uuid).toBe("gs-head-person");
        expect(individualRelative.relation.uuid).toBe("son");
        expect(relativeGender.map(({uuid}) => uuid)).toEqual(["male"]);
    });

    describe("groups chosen in the form", () => {
        const choose = (group, role = "role") => {
            const groupSubject = GroupSubject.createEmptyInstance();
            Object.assign(groupSubject, {groupSubject: {uuid: group}, groupRole: {uuid: role}, membershipStartDate: startDate, memberSubject: null});
            return new GroupAffiliationState([{concept: {uuid: "related-village"}, groupSubject}]);
        };
        const reopen = (uuid = "s1") => {
            const state = new GroupAffiliationState();
            const context = {get: (k) => k === DraftSubjectService ? service : k === MessageService ? {getI18n: () => ({t: (key, params) => params ? `${key}: ${params.questions}` : key})} : null};
            GroupAffiliationActions.restoreFromDraft(uuid, state, context);
            return state.groupSubjectObservations;
        };

        beforeEach(() => {
            AlertMessage.mockClear();
            create("Concept", {uuid: "related-village", name: "Related Village", datatype: "GroupAffiliation", voided: false});
        });

        it("come back as a new choice, with the date they were chosen", () => {
            saveDraft({}, choose("village"));
            const [{concept, groupSubject}, ...others] = reopen();
            expect(others).toEqual([]);
            expect(concept.uuid).toBe("related-village");
            expect(groupSubject.groupSubject.uuid).toBe("village");
            expect(groupSubject.groupRole.uuid).toBe("role");
            expect(groupSubject.membershipStartDate).toEqual(startDate);
            expect(groupSubject.memberSubject).toBeNull();
            expect(groupSubject.voided).toBe(false);
            expect(AlertMessage).not.toHaveBeenCalled();
        });

        it("tell the user which question to answer again when the group is voided or gone", () => {
            const alert = [["draftCannotAddToGroupTitle", "draftGroupChoiceNotFound: Related Village"]];
            saveDraft({}, choose("not-here"));
            expect(reopen()).toEqual([]);
            expect(AlertMessage.mock.calls).toEqual(alert);
            AlertMessage.mockClear();
            saveDraft({}, choose("village"));
            addSubject("village", "st-village", {voided: true});
            expect(reopen()).toEqual([]);
            expect(AlertMessage.mock.calls).toEqual(alert);
        });

        it("stay empty for a draft saved before the upgrade or with the group unselected", () => {
            expect(reopen("old-draft")).toEqual([]);
            saveDraft({}, choose("village"));
            saveDraft({}, new GroupAffiliationState());
            expect(reopen()).toEqual([]);
            expect(AlertMessage).not.toHaveBeenCalled();
        });
    });

    it("does not apply the relation to a different head, or when the household has none", () => {
        addSonRelation();
        const household = {member: memberOf("house", "member-role"), individualRelative: {relation: {uuid: "son"}, individual: {uuid: "earlier-head"}}};
        saveDraft(household);
        expect(service.getGroupMembership("s1")).toEqual({unavailableReason: "draftHouseholdRelationChanged"});
        addMembership("gs-head", "house", "head-role");
        expect(service.getGroupMembership("s1")).toEqual({unavailableReason: "draftHouseholdRelationChanged"});
    });
});
