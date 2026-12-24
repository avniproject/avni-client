jest.mock("../../../src/framework/bean/Service", () => () => (target) => target);
jest.mock("../../../src/store/AppStore", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/framework/db/RealmFactory", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/views/common/AlertMessage", () => ({AlertMessage: jest.fn()}));

import _ from "lodash";
import {ApprovalStatus, EntityMappingConfig, GroupRole, Individual, IndividualRelative} from "openchs-models";
import GroupAffiliationState from "../../../src/state/GroupAffiliationState";
import GroupAffiliationActions from "../../../src/action/common/GroupAffiliationActions";
import ObservationsHolderActions from "../../../src/action/common/ObservationsHolderActions";
import {open} from "@op-engineering/op-sqlite";
import SchemaGenerator from "../../../src/framework/db/SchemaGenerator";
import SqliteProxy from "../../../src/framework/db/SqliteProxy";
import RepositoryFactory from "../../../src/repository/RepositoryFactory";
import {PersonRegisterActions} from "../../../src/action/individual/PersonRegisterActions";
import {SubjectRegisterActions} from "../../../src/action/subject/SubjectRegisterActions";
import EntityService from "../../../src/service/EntityService";
import IndividualService from "../../../src/service/IndividualService";
import GroupSubjectService from "../../../src/service/GroupSubjectService";
import FormMappingService from "../../../src/service/FormMappingService";
import MediaQueueService from "../../../src/service/MediaQueueService";
import IdentifierAssignmentService from "../../../src/service/IdentifierAssignmentService";
import MessageService from "../../../src/service/MessageService";
import DraftSubjectService from "../../../src/service/draft/DraftSubjectService";
import EntityApprovalStatusService from "../../../src/service/EntityApprovalStatusService";
import {createRegistrationDraft} from "../../../src/state/RegistrationDraft";
import IndividualRelationshipService from "../../../src/service/relationship/IndividualRelationshipService";
import IndividualRelationshipTypeService from "../../../src/service/relationship/IndividualRelationshipTypeService";
import IndividualRelationGenderMappingService from "../../../src/service/relationship/IndividualRelationGenderMappingService";
import {AlertMessage} from "../../../src/views/common/AlertMessage";

const date = new Date(2026, 11, 1);

describe("Saving a person registered from Add Member, with the real services", () => {
    let rawDb, proxy, context, beanStore, services;

    const create = (schema, data) => proxy.write(() => proxy.create(schema, data, true, {skipHydration: true}));
    const read = (schema, uuid) => proxy.objects(schema).filtered("uuid = $0", uuid)[0];
    const count = (schema) => proxy.objects(schema).length;
    const saved = () => ({person: read("Individual", "son") ? 1 : 0, memberships: count("GroupSubject"), relations: count("IndividualRelationship"), queued: count("EntityQueue")});

    beforeEach(() => {
        AlertMessage.mockClear();
        rawDb = open({});
        rawDb.executeSync("PRAGMA foreign_keys = OFF");
        const cfg = EntityMappingConfig.getInstance();
        const tableMetaMap = SchemaGenerator.generateAll(cfg);
        for (const sql of SchemaGenerator.generateCreateTableStatements(tableMetaMap)) rawDb.executeSync(sql);
        proxy = new SqliteProxy(rawDb, cfg, tableMetaMap, SchemaGenerator.buildRealmSchemaMap(cfg));
        // SQLite allows a write inside a write, Realm does not.
        const write = proxy.write.bind(proxy);
        proxy.write = (fn) => {
            if (proxy.isInTransaction) throw new Error("The Realm is already in a write transaction");
            return write(fn);
        };

        const repositoryFactory = new RepositoryFactory(proxy);
        const noop = () => {};
        services = new Map([
            ["userInfoService", {getUserInfo: () => ({})}],
            [FormMappingService, {findRegistrationForm: noop, isApprovalEnabledForRegistrationForm: () => false}],
            [MediaQueueService, {addMediaToQueue: noop}],
            [IdentifierAssignmentService, {assignPopulatedIdentifiersFromObservations: noop}],
            [MessageService, {getI18n: () => ({t: (key) => key})}],
            [DraftSubjectService, {deleteDraftSubjectByUUID: jest.fn()}],
        ]);
        beanStore = {getRepositoryFactory: () => repositoryFactory, getService: (k) => services.get(k)};
        [EntityService, IndividualService, GroupSubjectService, IndividualRelationshipService, IndividualRelationshipTypeService, IndividualRelationGenderMappingService]
            .forEach((ServiceClass) => services.set(ServiceClass, new ServiceClass(proxy, beanStore)));
        services.get(IndividualService).encounterService = {saveScheduledVisits: noop};
        context = {get: (k) => services.get(k)};

        create("SubjectType", {uuid: "st-house", name: "House", type: "Household", group: true, household: true, voided: false});
        create("SubjectType", {uuid: "st-person", name: "Person", type: "Person", voided: false});
        create("AddressLevel", {uuid: "address", name: "Address", level: 1, voided: false});
        create("Gender", {uuid: "male", name: "Male", voided: false});
        ["father", "son"].forEach((name) => {
            create("IndividualRelation", {uuid: name, name, voided: false});
            create("IndividualRelationGenderMapping", {uuid: `${name}-male`, relation: {uuid: name}, gender: {uuid: "male"}, voided: false});
        });
        create("GroupRole", {uuid: "member-role", role: GroupRole.householdRoles.member, groupSubjectType: {uuid: "st-house"}, memberSubjectType: {uuid: "st-person"},
            minimumNumberOfMembers: 0, maximumNumberOfMembers: 50, voided: false});
        create("Individual", {uuid: "house", firstName: "house", name: "house", subjectType: {uuid: "st-house"}, registrationDate: date, lowestAddressLevel: {uuid: "address"}, voided: false, observations: []});
        create("Individual", {uuid: "head", firstName: "head", name: "head", subjectType: {uuid: "st-person"}, gender: {uuid: "male"}, registrationDate: date, lowestAddressLevel: {uuid: "address"}, voided: false, observations: []});
    });

    afterEach(() => rawDb && rawDb.close());

    const setUpFatherSon = () => create("IndividualRelationshipType", {uuid: "father-son", name: "father-son", individualAIsToBRelation: {uuid: "father"}, individualBIsToARelation: {uuid: "son"}, voided: false});

    const save = (handler, key) => {
        const person = Individual.createEmptySubjectInstance();
        Object.assign(person, {uuid: "son", firstName: "Son", name: "Son", subjectType: read("SubjectType", "st-person"), gender: read("Gender", "male"),
            registrationDate: date, lowestAddressLevel: read("AddressLevel", "address")});
        // Add Member keeps showing this same object while the form is open.
        const member = {uuid: "membership", groupSubject: read("Individual", "house"), memberSubject: {}, groupRole: read("GroupRole", "member-role"),
            membershipStartDate: {value: date}, membershipEndDate: {}};
        const individualRelative = IndividualRelative.createEmptyInstance();
        individualRelative.individual = read("Individual", "head");
        individualRelative.relation = read("IndividualRelation", "son");
        const cb = jest.fn();
        const state = {clone() { return this; }, [key]: person, household: {member, headOfHousehold: false, individualRelative}, groupAffiliation: {}};
        handler(state, {cb, nextScheduledVisits: []}, context);
        return {member, cb};
    };
    const failAfterLinking = () => {
        const service = context.get(GroupSubjectService);
        const addMember = service.addMember.bind(service);
        service.addMember = (...args) => {
            addMember(...args);
            throw new Error("disk full");
        };
    };
    const nothing = {person: 0, memberships: 0, relations: 0, queued: 0};

    it("saves the person, the membership and the relation", () => {
        setUpFatherSon();
        const {cb} = save(PersonRegisterActions.onSave, "individual");
        expect(AlertMessage.mock.calls).toEqual([]);
        expect(saved()).toEqual({person: 1, memberships: 1, relations: 1, queued: 3});
        expect(cb).toHaveBeenCalledTimes(1);
    });

    it("saves nothing when the relation cannot be recorded", () => {
        const {cb} = save(PersonRegisterActions.onSave, "individual");
        expect(AlertMessage.mock.calls).toEqual([["notSavedTitle", "relationNotSetUp"]]);
        expect(saved()).toEqual(nothing);
        expect(cb).not.toHaveBeenCalled();
    });

    [["person", PersonRegisterActions.onSave, "individual"], ["subject", SubjectRegisterActions.onSave, "subject"]].forEach(([name, handler, key]) =>
        it(`${name} registration: a failure after linking saves nothing, and leaves Add Member without the unsaved member`, () => {
            setUpFatherSon();
            failAfterLinking();
            const {member} = save(handler, key);
            expect(AlertMessage).toHaveBeenCalledTimes(1);
            expect(saved()).toEqual(nothing);
            expect(member.memberSubject).toEqual({});
        }));

    it("a retry after a failed save leaves one person, one membership and one pending approval", () => {
        create("ApprovalStatus", {uuid: "pending", status: ApprovalStatus.statuses.Pending, voided: false});
        const approvals = new EntityApprovalStatusService(proxy, beanStore);
        context.get(IndividualService).entityApprovalStatusService = approvals;
        context.get(FormMappingService).isApprovalEnabledForRegistrationForm = () => true;
        const {encounterService} = context.get(IndividualService);
        const {saveScheduledVisits} = encounterService;

        const subject = Individual.createEmptySubjectInstance();
        Object.assign(subject, {uuid: "son", firstName: "Son", name: "Son", subjectType: read("SubjectType", "st-person"), registrationDate: date, lowestAddressLevel: read("AddressLevel", "address")});
        const member = {uuid: "membership", groupSubject: read("Individual", "house"), memberSubject: {}, groupRole: read("GroupRole", "member-role"),
            membershipStartDate: {value: date}, membershipEndDate: {}};
        const state = {clone() { return this; }, subject, household: {member}, groupAffiliation: {}};
        const press = () => SubjectRegisterActions.onSave(state, {cb: jest.fn(), nextScheduledVisits: []}, context);
        const stored = () => ({...saved(), approvals: count("EntityApprovalStatus")});

        encounterService.saveScheduledVisits = () => { throw new Error("disk full"); };
        press();
        press();
        expect(stored()).toEqual({...nothing, approvals: 0});

        encounterService.saveScheduledVisits = saveScheduledVisits;
        press();
        expect(stored()).toEqual({person: 1, memberships: 1, relations: 0, queued: 3, approvals: 1});
        expect(read("Individual", "son").latestEntityApprovalStatus.approvalStatus.status).toBe(ApprovalStatus.statuses.Pending);
    });

    it("a registration left as a draft and finished later is linked to its group", () => {
        const drafts = new DraftSubjectService(proxy, beanStore);
        services.set(DraftSubjectService, drafts);
        const typed = {uuid: "son", firstName: "Son", subjectType: read("SubjectType", "st-person"), registrationDate: date, observations: [], lowestAddressLevel: read("AddressLevel", "address")};
        const chosen = {groupSubject: read("Individual", "house"), groupRole: read("GroupRole", "member-role"), membershipStartDate: {value: date}};
        drafts.saveDraftSubject(createRegistrationDraft(typed, {totalMembers: "", member: chosen}));
        expect(saved()).toEqual(nothing);

        const {member} = drafts.getGroupMembership("son");
        const subject = drafts.findByUUID("son").constructIndividual();
        SubjectRegisterActions.onSave({clone() { return this; }, subject, household: {member}, groupAffiliation: {}}, {cb: jest.fn(), nextScheduledVisits: []}, context);

        expect(proxy.objects("GroupSubject").map((m) => [m.groupSubject.uuid, m.memberSubject.uuid, m.groupRole.uuid])).toEqual([["house", "son", "member-role"]]);
        expect(saved()).toEqual({person: 1, memberships: 1, relations: 0, queued: 2});
        expect(count("DraftSubject")).toBe(0);
    });

    describe("a group chosen in the form", () => {
        const concept = {uuid: "related-house"};
        let groupAffiliation, saveForm, failSave;

        const choose = (house) => {
            const state = {groupAffiliation, observationsHolder: {updatePrimitiveCodedObs: jest.fn()}, validationResults: [], clone() { return this; },
                removeHiddenFormValidationResults: jest.fn(), handleValidationResults: jest.fn()};
            GroupAffiliationActions.updateValue(state, {formElement: {uuid: "fe", concept}, groupSubjectUUID: house, groupSubjectRoleUUID: "member-role"}, context);
        };
        const memberships = () => _.sortBy(proxy.objects("GroupSubject").map(({groupSubject, memberSubject, voided, membershipEndDate}) =>
            [groupSubject.uuid, memberSubject.uuid, voided, !_.isNil(membershipEndDate)]), 0);

        beforeEach(() => {
            jest.spyOn(ObservationsHolderActions, "_getFormElementStatuses").mockReturnValue([]);
            create("Individual", {uuid: "house-2", firstName: "house-2", name: "house-2", subjectType: {uuid: "st-house"}, registrationDate: date, lowestAddressLevel: {uuid: "address"}, voided: false, observations: []});
            groupAffiliation = new GroupAffiliationState();
            const subject = Individual.createEmptySubjectInstance();
            Object.assign(subject, {uuid: "son", firstName: "Son", name: "Son", subjectType: read("SubjectType", "st-person"), registrationDate: date, lowestAddressLevel: read("AddressLevel", "address")});
            saveForm = () => SubjectRegisterActions.onSave({clone() { return this; }, subject, household: {}, groupAffiliation}, {cb: jest.fn(), nextScheduledVisits: []}, context);
            failSave = () => {
                const {encounterService} = context.get(IndividualService);
                const {saveScheduledVisits} = encounterService;
                encounterService.saveScheduledVisits = () => { throw new Error("disk full"); };
                saveForm();
                encounterService.saveScheduledVisits = saveScheduledVisits;
            };
        });
        afterEach(() => jest.restoreAllMocks());

        it("can be changed after a failed save, and only the last choice is stored", () => {
            choose("house");
            failSave();
            expect(saved()).toEqual(nothing);

            choose("house-2");
            saveForm();
            expect(memberships()).toEqual([["house-2", "son", false, false]]);
        });

        const editSavedMember = () => {
            choose("house");
            saveForm();
            groupAffiliation.groupSubjectObservations = [{concept, groupSubject: proxy.objects("GroupSubject")[0]}];
        };

        it("ends the old membership when it is changed", () => {
            editSavedMember();
            choose("house-2");
            saveForm();
            expect(memberships()).toEqual([["house", "son", true, true], ["house-2", "son", false, false]]);
        });

        it("has no end date when the old group is chosen again after a failed save", () => {
            editSavedMember();
            choose("house-2");
            failSave();
            choose("house");
            saveForm();
            expect(memberships()).toEqual([["house", "son", false, false]]);
        });

        it("stays chosen when it is tapped again before the first save", () => {
            choose("house");
            choose("house");
            saveForm();
            expect(memberships()).toEqual([["house", "son", false, false]]);
        });

        it("keeps the saved membership when it is tapped again", () => {
            editSavedMember();
            choose("house");
            saveForm();
            expect(memberships()).toEqual([["house", "son", false, false]]);
        });
    });
});
