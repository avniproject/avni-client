import _ from "lodash";
import {InteractionManager} from "react-native";
import {Concept, Format, Gender, Individual, Observation, PrimitiveValue, SubjectType, WorkItem, WorkList, WorkLists} from "avni-models";
import {PersonRegisterActions} from "../../../src/action/individual/PersonRegisterActions";
import EntityFactory from "../../EntityFactory";
import EntityService from "../../../src/service/EntityService";
import FormMappingService from "../../../src/service/FormMappingService";
import IdentifierAssignmentService from "../../../src/service/IdentifierAssignmentService";
import GroupSubjectService from "../../../src/service/GroupSubjectService";
import OrganisationConfigService from "../../../src/service/OrganisationConfigService";
import DraftConfigService from "../../../src/service/DraftConfigService";
import IndividualService from "../../../src/service/IndividualService";
import UserInfoService from "../../../src/service/UserInfoService";
import ConceptService from "../../../src/service/ConceptService";
import MessageService from "../../../src/service/MessageService";
import AbhaService from "../../../src/service/AbhaService";
import DraftSubjectService from "../../../src/service/draft/DraftSubjectService";
import SettingsService from "../../../src/service/SettingsService";

const subjectType = Object.assign(SubjectType.create("Person"), {uuid: "st-person", type: "Person"});
const abhaNumberConcept = EntityFactory.createConcept("ABHA Number", Concept.dataType.Text, "c-abha-number");
const abhaAddressConcept = EntityFactory.createConcept("ABHA Address", Concept.dataType.Text, "c-abha-address");
const otherConcept = EntityFactory.createConcept("Occupation", Concept.dataType.Text, "c-occupation");
const gender = (name) => Object.assign(Gender.create(name), {uuid: `g-${name}`});
const GENDERS = [gender("Female"), gender("Male")];

function registrationForm(concepts) {
    const form = EntityFactory.createForm("Person registration");
    const group = EntityFactory.createFormElementGroup("Details", 1, form);
    concepts.forEach((concept, index) => group.addFormElement(EntityFactory.createFormElement(concept.name, false, concept, index + 1)));
    return form;
}

const NO_LOCKS = {firstName: false, middleName: false, lastName: false, dateOfBirth: false, gender: false};
const abhaForm = () => registrationForm([otherConcept, abhaNumberConcept, abhaAddressConcept]);

function savedPerson(observations = []) {
    const person = Individual.createEmptySubjectInstance();
    person.subjectType = subjectType;
    person.observations = observations;
    return person;
}

const workLists = () => new WorkLists(new WorkList("Registration", [new WorkItem("w-1", WorkItem.type.REGISTRATION, {subjectTypeName: "Person"})]));

jest.mock("../../../src/views/common/AlertMessage", () => ({AlertMessage: jest.fn()}));

function contextWith({abhaOn = false, hipId = null, form = abhaForm(), saved = null, type = subjectType, sameName = []} = {}) {
    const services = new Map([
        [EntityService, {findByKey: () => type, getAll: () => []}],
        [FormMappingService, {findRegistrationForm: () => form}],
        [IdentifierAssignmentService, {populateIdentifiers: jest.fn()}],
        [GroupSubjectService, {populateGroups: jest.fn()}],
        [OrganisationConfigService, {getCustomRegistrationLocationsForSubjectType: () => undefined, isAbhaEnabled: jest.fn(() => abhaOn)}],
        [DraftConfigService, {shouldSaveDraft: () => false}],
        [IndividualService, {findByUUID: () => saved && {cloneForEdit: () => saved}, register: jest.fn(), runInTransaction: (save) => save(), getSubjectWithTheNameAndType: () => sameName}],
        [DraftSubjectService, {deleteDraftSubjectByUUID: jest.fn()}],
        [AbhaService, {resendUnsentEvents: jest.fn(() => Promise.resolve([]))}],
        [MessageService, {getI18n: () => ({t: (key) => key})}],
        [SettingsService, {getSettings: () => ({})}],
        [UserInfoService, {getUserSettings: jest.fn(() => (hipId ? {abhaHipId: hipId, locale: "en"} : {locale: "en"}))}],
        [ConceptService, {getConceptByName: (name) => [abhaNumberConcept, abhaAddressConcept].find((c) => c.name === name)}],
    ]);
    return {get: (serviceClass) => services.get(serviceClass)};
}

// The ABHA flow names the patient whose screen asked for the profile; the reducer fills only that patient.
const onAbhaProfile = (state, action, context) =>
    PersonRegisterActions.onAbhaProfile(state, {subjectUUID: state.individual.uuid, ...action}, context);

const load = (context, individualUUID) => PersonRegisterActions.onLoad(
    PersonRegisterActions.getInitialState({get: () => ({getAll: () => GENDERS})}),
    {individualUUID, workLists: workLists(), isDraftEntity: false}, context);

describe("PersonRegisterActions, ABHA", () => {
    beforeEach(() => jest.spyOn(InteractionManager, "runAfterInteractions").mockImplementation(() => {}));
    afterEach(() => jest.restoreAllMocks());

    describe("on load", () => {
        it("onLoadAbhaStateForFourCombinations: the options are for a user with a health centre in an organisation with ABHA on", () => {
            [[true, "hip-1", true], [true, null, false], [false, "hip-1", false], [false, null, false]].forEach(([abhaOn, hipId, expected]) =>
                expect([abhaOn, hipId, load(contextWith({abhaOn, hipId})).abha.enabledForUser]).toEqual([abhaOn, hipId, expected]));
        });

        it("formWithoutConceptsMarksNotSetUp, either question missing", () => {
            expect(load(contextWith({abhaOn: true, hipId: "hip-1"})).abha.formHasConcepts).toBe(true);
            expect(load(contextWith({abhaOn: true, hipId: "hip-1", form: registrationForm([abhaNumberConcept])})).abha.formHasConcepts).toBe(false);
            expect(load(contextWith({abhaOn: true, hipId: "hip-1", form: registrationForm([abhaAddressConcept])})).abha.formHasConcepts).toBe(false);
        });

        it("a new patient is not linked and no option is chosen yet", () => {
            expect(load(contextWith({abhaOn: true, hipId: "hip-1"})).abha).toEqual(
                {enabledForUser: true, formHasConcepts: true, linked: false, locked: false, lockedFields: NO_LOCKS, filledByAbha: {}, dobVerifiedByAbha: false, choice: null});
        });

        it("a patient being edited is linked when they have either ABHA answer", () => {
            const withNumber = savedPerson([Observation.create(abhaNumberConcept, new PrimitiveValue("91-1234-5678-9012"))]);
            const withAddressOnly = savedPerson([Observation.create(abhaAddressConcept, new PrimitiveValue("asha@abdm"))]);
            expect(load(contextWith({abhaOn: true, hipId: "hip-1", saved: withNumber}), withNumber.uuid).abha.linked).toBe(true);
            expect(load(contextWith({abhaOn: true, hipId: "hip-1", saved: withAddressOnly}), withAddressOnly.uuid).abha.linked).toBe(true);
            expect(load(contextWith({abhaOn: true, hipId: "hip-1", saved: savedPerson()}), "x").abha.linked).toBe(false);
        });

        it("keeps the ABHA state through every clone", () => {
            const state = load(contextWith({abhaOn: true, hipId: "hip-1"}));
            expect(state.clone().abha).toEqual({enabledForUser: true, formHasConcepts: true, linked: false, locked: false, lockedFields: NO_LOCKS, filledByAbha: {}, dobVerifiedByAbha: false, choice: null});
        });

        it("with ABHA off, never reads the user's settings and leaves the rest of the load as it was", () => {
            const off = contextWith({abhaOn: false, hipId: "hip-1"});
            const state = load(off);
            expect(off.get(UserInfoService).getUserSettings).not.toHaveBeenCalled();
            expect(state.abha).toEqual({enabledForUser: false, formHasConcepts: false, linked: false, locked: false, lockedFields: NO_LOCKS, filledByAbha: {}, dobVerifiedByAbha: false, choice: null});
            const {abha, ...rest} = state;
            const {abha: abhaOn, ...restOn} = load(contextWith({abhaOn: true, hipId: "hip-1"}));
            expect(Object.keys(rest).sort()).toEqual(Object.keys(restOn).sort());
        });
    });

    describe("the worker's choice and the ABHA's details", () => {
        const PROFILE = {
            firstName: "Asha", middleName: "K", lastName: "Rao", genderName: "Female", dateOfBirth: new Date(1990, 3, 23),
            abhaNumber: "91-1234-5678-9012", abhaAddress: "asha.rao@abdm", ekaOid: "oid-1", ekaTxnId: "txn-1", route: "aadhaar", action: "linked",
        };
        const loaded = (saved) => load(contextWith({abhaOn: true, hipId: "hip-1", saved}), saved && saved.uuid);
        const answer = (state, conceptName) => state.individual.findObservation(conceptName);

        it("withoutChoiceHidesOptions", () => {
            const context = contextWith({abhaOn: true, hipId: "hip-1"});
            const state = load(context);
            expect(PersonRegisterActions.abhaOptionsShown(state.abha)).toBe(true);

            const without = PersonRegisterActions.onAbhaChoice(state, {choice: "without"}, context);

            expect(without.abha.choice).toBe("without");
            expect(PersonRegisterActions.abhaOptionsShown(without.abha)).toBe(false);
            expect(without.individual.observations).toHaveLength(0);
        });

        it("shows no options with ABHA off, or for a patient already linked", () => {
            expect(PersonRegisterActions.abhaOptionsShown(load(contextWith({abhaOn: false, hipId: "hip-1"})).abha)).toBe(false);
            expect(PersonRegisterActions.abhaOptionsShown(undefined)).toBe(false);
            const linked = savedPerson([Observation.create(abhaAddressConcept, new PrimitiveValue("asha@abdm"))]);
            expect(PersonRegisterActions.abhaOptionsShown(loaded(linked).abha)).toBe(false);
        });

        it("prefillCallsNameDobGenderHandlers, so validation runs as if typed", () => {
            const handlers = ["enterFirstName", "enterMiddleName", "enterLastName", "enterIndividualDOB", "enterIndividualGender"]
                .map((name) => jest.spyOn(PersonRegisterActions, name));
            const context = contextWith({abhaOn: true, hipId: "hip-1"});

            const state = onAbhaProfile(load(context), {profile: PROFILE, choice: "create"}, context);

            handlers.forEach((handler) => expect(handler).toHaveBeenCalledTimes(1));
            expect(PersonRegisterActions.enterFirstName.mock.calls[0][1]).toEqual({value: "Asha"});
            expect(PersonRegisterActions.enterIndividualDOB.mock.calls[0][1]).toEqual({value: PROFILE.dateOfBirth});
            expect(state.individual).toMatchObject({firstName: "Asha", middleName: "K", lastName: "Rao", dateOfBirth: PROFILE.dateOfBirth});
            expect(state.individual.gender.name).toBe("Female");
        });

        it("prefillWritesBothAnswersWithAutoSource, the number as Eka writes it", () => {
            const context = contextWith({abhaOn: true, hipId: "hip-1"});
            const state = onAbhaProfile(load(context), {profile: PROFILE, choice: "link"}, context);

            expect(answer(state, "ABHA Number").getValue()).toBe("91-1234-5678-9012");
            expect(answer(state, "ABHA Address").getValue()).toBe("asha.rao@abdm");
            expect(answer(state, "ABHA Number").getValueWrapper().answerSource).toBe(Observation.AnswerSource.Auto);
            expect(answer(state, "ABHA Address").getValueWrapper().answerSource).toBe(Observation.AnswerSource.Auto);
            expect(state.abha).toMatchObject({linked: true, choice: "link"});
            expect(PersonRegisterActions.abhaOptionsShown(state.abha)).toBe(false);
        });

        it("fills nothing into a patient other than the one whose screen asked, since the registration store is shared", () => {
            const context = contextWith({abhaOn: true, hipId: "hip-1"});
            const other = load(context);
            const otherPatient = other.individual.uuid;

            [{subjectUUID: "patient-on-a-closed-screen"}, {}].forEach((naming) => {
                const after = PersonRegisterActions.onAbhaProfile(other, {profile: PROFILE, choice: "create", ...naming}, context);
                expect(after === other).toBe(true);
                expect(after.individual.uuid).toBe(otherPatient);
                expect(after.individual.firstName).not.toBe("Asha");
                expect(answer(after, "ABHA Number")).toBeUndefined();
                expect(after.abha).toMatchObject({linked: false, locked: false, choice: null});
            });
        });

        it("holds the options back while an ABHA from Eka's screens is being checked, until it fills in", () => {
            const context = contextWith({abhaOn: true, hipId: "hip-1"});
            const state = load(context);
            const busy = PersonRegisterActions.onAbhaBusy(state, {subjectUUID: state.individual.uuid, busy: true}, context);
            expect(busy.abha.busy).toBe(true);
            expect(PersonRegisterActions.abhaOptionsShown(busy.abha)).toBe(false);

            expect(onAbhaProfile(busy, {profile: PROFILE, choice: "create"}, context).abha.busy).toBe(false);
            const settled = PersonRegisterActions.onAbhaBusy(busy, {subjectUUID: state.individual.uuid, busy: false}, context);
            expect(PersonRegisterActions.abhaOptionsShown(settled.abha)).toBe(true);
        });

        it("ignores being held busy for a patient whose screen has closed", () => {
            const context = contextWith({abhaOn: true, hipId: "hip-1"});
            const state = load(context);
            expect(PersonRegisterActions.onAbhaBusy(state, {subjectUUID: "patient-on-a-closed-screen", busy: true}, context) === state).toBe(true);
        });

        it("an ABHA with an address only removes an ABHA number the patient had", () => {
            const person = savedPerson([Observation.create(abhaNumberConcept, new PrimitiveValue("11-1111-1111-1111"))]);
            const context = contextWith({abhaOn: true, hipId: "hip-1", saved: person});
            const state = onAbhaProfile(load(context, person.uuid),
                {profile: {...PROFILE, abhaNumber: null, abhaAddress: "asha@abdm"}, choice: "link"}, context);

            expect(answer(state, "ABHA Number")).toBeUndefined();
            expect(answer(state, "ABHA Address").getValue()).toBe("asha@abdm");
        });

        it("unknownGenderLeftBlank, for the worker to pick", () => {
            const context = contextWith({abhaOn: true, hipId: "hip-1"});
            const genderHandler = jest.spyOn(PersonRegisterActions, "enterIndividualGender");

            const other = onAbhaProfile(load(context), {profile: {...PROFILE, genderName: "Other"}}, context);
            const none = onAbhaProfile(load(context), {profile: {...PROFILE, genderName: null}}, context);

            expect(genderHandler).not.toHaveBeenCalled();
            expect(other.individual.gender).toBeNull();
            expect(none.individual.gender).toBeNull();
            expect(other.individual.firstName).toBe("Asha");
        });

        it("fills only what the ABHA gives, keeping the rest as it was", () => {
            const context = contextWith({abhaOn: true, hipId: "hip-1"});
            const typed = PersonRegisterActions.enterLastName(load(context), {value: "Typed"}, context);
            const state = onAbhaProfile(typed, {profile: {...PROFILE, lastName: null, dateOfBirth: null}}, context);
            expect(state.individual.lastName).toBe("Typed");
            expect(state.individual.firstName).toBe("Asha");
        });

        it("removeLinkClearsBothAnswers, and the options show again", () => {
            const person = savedPerson([
                Observation.create(otherConcept, new PrimitiveValue("Farmer")),
                Observation.create(abhaNumberConcept, new PrimitiveValue("91-1234-5678-9012")),
                Observation.create(abhaAddressConcept, new PrimitiveValue("asha.rao@abdm")),
            ]);
            const context = contextWith({abhaOn: true, hipId: "hip-1", saved: person});
            const state = PersonRegisterActions.onAbhaLinkRemoved(load(context, person.uuid), {}, context);

            expect(answer(state, "ABHA Number")).toBeUndefined();
            expect(answer(state, "ABHA Address")).toBeUndefined();
            expect(answer(state, "Occupation").getValue()).toBe("Farmer");
            expect(state.abha).toMatchObject({linked: false, choice: null});
            expect(PersonRegisterActions.abhaOptionsShown(state.abha)).toBe(true);
        });
    });

    describe("the lock on the details an ABHA verified", () => {
        const PROFILE = {
            firstName: "Asha", lastName: "Rao", genderName: "Female", dateOfBirth: new Date(1990, 3, 23),
            abhaNumber: "91-1234-5678-9012", abhaAddress: "asha.rao@abdm", route: "aadhaar", action: "linked",
        };
        const MOBILE_ONLY = {...PROFILE, abhaNumber: null, route: "mobile"};
        const withNumber = () => savedPerson([Observation.create(abhaNumberConcept, new PrimitiveValue("91-1234-5678-9012"))]);
        const lockedOnLoad = (saved, options = {}) =>
            load(contextWith({abhaOn: true, hipId: "hip-1", saved, ...options}), saved && saved.uuid).abha.locked;

        it("lockedWhenAbhaNumberPresent: a saved ABHA number locks on every later edit, the lock coming from the answer", () => {
            expect(lockedOnLoad(withNumber())).toBe(true);
        });

        it("notLockedForAddressOnly, for a new patient, and for a patient with no ABHA", () => {
            expect(lockedOnLoad(savedPerson([Observation.create(abhaAddressConcept, new PrimitiveValue("asha@abdm"))]))).toBe(false);
            expect(lockedOnLoad(savedPerson())).toBe(false);
            expect(lockedOnLoad(null)).toBe(false);
        });

        it("the lock follows the saved ABHA number for a user with no health centre while the organisation has ABHA on", () => {
            const saved = Object.assign(withNumber(), {firstName: "Asha", dateOfBirth: new Date(1990, 3, 23)});
            const {abha} = load(contextWith({abhaOn: true, hipId: null, saved}), saved.uuid);
            expect([abha.locked, abha.lockedFields]).toEqual([true, {firstName: true, middleName: false, lastName: false, dateOfBirth: true, gender: false}]);
            // Remove ABHA link, which lifts the lock, is for users with a health centre.
            expect(abha.enabledForUser).toBe(false);
            expect(PersonRegisterActions.abhaOptionsShown(abha)).toBe(false);
        });

        // Remove ABHA link is hidden with ABHA off, so a lock there could never be lifted.
        it("the lock follows the organisation's switch: with ABHA off a saved ABHA number locks nothing, ABHA questions included", () => {
            const person = () => Object.assign(withNumber(), {firstName: "Asha", dateOfBirth: new Date(1990, 3, 23)});
            [{abhaOn: false, hipId: "hip-1"}, {abhaOn: false, hipId: null}].forEach((options) => {
                const saved = person();
                const {abha} = load(contextWith({...options, saved}), saved.uuid);
                expect([options, abha.locked, abha.lockedFields]).toEqual([options, false, NO_LOCKS]);
                expect(abha.linked).toBe(true);
                const formElements = abhaForm().getFormElementGroups()[0].getFormElements();
                expect(PersonRegisterActions.abhaFormElements(formElements, abha)).toBe(formElements);
            });
        });

        it("with ABHA off, a patient with no ABHA number locks nothing, as before", () => {
            expect(lockedOnLoad(savedPerson(), {abhaOn: false})).toBe(false);
            expect(lockedOnLoad(savedPerson([Observation.create(abhaAddressConcept, new PrimitiveValue("asha@abdm"))]), {abhaOn: false})).toBe(false);
        });

        it("locks straight after an ABHA with a number fills the details, and not for the mobile route", () => {
            const context = contextWith({abhaOn: true, hipId: "hip-1"});
            expect(onAbhaProfile(load(context), {profile: PROFILE}, context).abha.locked).toBe(true);
            expect(onAbhaProfile(load(context), {profile: MOBILE_ONLY}, context).abha.locked).toBe(false);
        });

        it("a mobile-only ABHA replacing a verified one unlocks", () => {
            const person = withNumber();
            const context = contextWith({abhaOn: true, hipId: "hip-1", saved: person});
            const state = onAbhaProfile(load(context, person.uuid), {profile: MOBILE_ONLY}, context);
            expect(state.abha.locked).toBe(false);
        });

        it("unlockedAfterRemoveLink", () => {
            const person = withNumber();
            const context = contextWith({abhaOn: true, hipId: "hip-1", saved: person});
            const state = load(context, person.uuid);
            expect(state.abha.locked).toBe(true);
            expect(PersonRegisterActions.onAbhaLinkRemoved(state, {}, context).abha.locked).toBe(false);
        });

        it("dobVerifiedSetWhenAbhaNumberPresent, even when the ABHA gives no date, and left alone for the mobile route", () => {
            // Typing a date of birth already ticks "verified" in the model; an ABHA with no date must still tick it.
            const context = contextWith({abhaOn: true, hipId: "hip-1"});
            const noDate = {...PROFILE, dateOfBirth: null};
            expect(onAbhaProfile(load(context), {profile: noDate}, context).individual.dateOfBirthVerified).toBe(true);
            expect(onAbhaProfile(load(context), {profile: {...noDate, abhaNumber: null}}, context).individual.dateOfBirthVerified).toBeFalsy();
        });

        it("the lock survives a clone", () => {
            expect(load(contextWith({abhaOn: true, hipId: "hip-1", saved: withNumber()}), "x").clone().abha.locked).toBe(true);
        });
    });

    describe("locking only what the ABHA filled", () => {
        const FULL = {
            firstName: "Asha", middleName: "K", lastName: "Rao", genderName: "Female", dateOfBirth: new Date(1990, 3, 23),
            abhaNumber: "91-1234-5678-9012", abhaAddress: "asha.rao@abdm", route: "aadhaar", action: "linked",
        };
        const MOBILE = {...FULL, abhaNumber: null, route: "mobile"};
        const context = () => contextWith({abhaOn: true, hipId: "hip-1"});
        const fill = (profile, from) => onAbhaProfile(from || load(context()), {profile}, context());

        it("locks each name part on its own: a verified profile with no last name leaves the last name editable", () => {
            expect(fill({...FULL, lastName: null}).abha.lockedFields).toEqual({firstName: true, middleName: true, lastName: false, dateOfBirth: true, gender: true});
        });

        it("a verified profile with no date of birth leaves it editable, and a gender the organisation does not use stays editable", () => {
            expect(fill({...FULL, dateOfBirth: null}).abha.lockedFields.dateOfBirth).toBe(false);
            expect(fill({...FULL, genderName: "Other"}).abha.lockedFields.gender).toBe(false);
            expect(fill(FULL).abha.lockedFields).toEqual({firstName: true, middleName: true, lastName: true, dateOfBirth: true, gender: true});
        });

        it("the mobile route locks nothing", () => {
            expect(fill(MOBILE).abha.lockedFields).toEqual(NO_LOCKS);
        });

        it("on edit, locks the parts the saved patient has, and only with an ABHA number", () => {
            const person = savedPerson([Observation.create(abhaNumberConcept, new PrimitiveValue("91-1234-5678-9012"))]);
            person.firstName = "Asha";
            person.dateOfBirth = new Date(1990, 3, 23);
            const state = load(contextWith({abhaOn: true, hipId: "hip-1", saved: person}), person.uuid);
            expect(state.abha.lockedFields).toEqual({firstName: true, middleName: false, lastName: false, dateOfBirth: true, gender: false});
            const addressOnly = savedPerson([Observation.create(abhaAddressConcept, new PrimitiveValue("a@abdm"))]);
            addressOnly.firstName = "Asha";
            expect(load(contextWith({abhaOn: true, hipId: "hip-1", saved: addressOnly}), addressOnly.uuid).abha.lockedFields).toEqual(NO_LOCKS);
        });

        describe("a detail the ABHA gave that fails the form's own checks stays editable, so the worker can get past the page", () => {
            const strictType = () => Object.assign(SubjectType.create("Person"), {uuid: "st-person", type: "Person",
                validFirstNameFormat: Format.fromResource({regex: "^[a-z]+$", descriptionKey: "lowercaseOnly"})});

            it("a name in a format the subject type refuses, and a date of birth the form refuses", () => {
                const strict = contextWith({abhaOn: true, hipId: "hip-1", type: strictType()});
                const filled = onAbhaProfile(load(strict), {profile: {...FULL, dateOfBirth: new Date(2999, 0, 1)}}, strict);
                expect(filled.individual.firstName).toBe("Asha");
                expect(filled.abha.lockedFields).toEqual({firstName: false, middleName: true, lastName: true, dateOfBirth: false, gender: true});
            });

            it("a name the subject type keeps unique and another patient already has leaves every name part editable", () => {
                const unique = contextWith({abhaOn: true, hipId: "hip-1", type: Object.assign(strictType(), {validFirstNameFormat: null, uniqueName: true}), sameName: [{uuid: "s-other"}]});
                const filled = onAbhaProfile(load(unique), {profile: FULL}, unique);
                expect(filled.abha.lockedFields).toEqual({firstName: false, middleName: false, lastName: false, dateOfBirth: true, gender: true});
            });

            it("on edit, a saved detail that fails the form's checks", () => {
                const type = strictType();
                const person = savedPerson([Observation.create(abhaNumberConcept, new PrimitiveValue("91-1234-5678-9012"))]);
                Object.assign(person, {subjectType: type, firstName: "Asha", lastName: "rao", dateOfBirth: new Date(1990, 3, 23)});
                const state = load(contextWith({abhaOn: true, hipId: "hip-1", saved: person, type}), person.uuid);
                expect(state.abha.lockedFields).toEqual({firstName: false, middleName: false, lastName: true, dateOfBirth: true, gender: false});
            });
        });

        it("a last name typed after a single-name ABHA fill does not lock the box under the worker", () => {
            const state = PersonRegisterActions.enterLastName(fill({...FULL, lastName: null}), {value: "Rao"}, context());
            expect(state.abha.lockedFields.lastName).toBe(false);
        });

        it("replacing a verified ABHA with a mobile one, or removing the link, unticks verified when the ABHA ticked it", () => {
            const verified = fill({...FULL, dateOfBirth: null});
            expect(verified.individual.dateOfBirthVerified).toBe(true);
            expect(fill(MOBILE, verified).individual.dateOfBirthVerified).toBe(false);
            expect(PersonRegisterActions.onAbhaLinkRemoved(verified, {}, context()).individual.dateOfBirthVerified).toBe(false);
            expect(PersonRegisterActions.onAbhaLinkRemoved(verified, {}, context()).abha.dobVerifiedByAbha).toBe(false);
        });

        it("an ABHA that gives a date of birth, on a patient with no tick yet, still counts the tick as its own", () => {
            const verified = fill(FULL);
            expect(verified.abha.dobVerifiedByAbha).toBe(true);
            expect(PersonRegisterActions.onAbhaLinkRemoved(verified, {}, context()).individual.dateOfBirthVerified).toBe(false);
        });

        it("a tick the worker gave before the ABHA stays when the ABHA is replaced or removed", () => {
            const ticked = PersonRegisterActions.enterIndividualDOBVerified(load(context()), {value: true}, context());
            const verified = fill({...FULL, dateOfBirth: null}, ticked);
            expect(verified.abha.dobVerifiedByAbha).toBe(false);
            expect(fill(MOBILE, verified).individual.dateOfBirthVerified).toBe(true);
            expect(PersonRegisterActions.onAbhaLinkRemoved(verified, {}, context()).individual.dateOfBirthVerified).toBe(true);
        });

        it("a verified ABHA replacing a verified one keeps knowing the tick is the ABHA's", () => {
            const again = fill({...FULL, dateOfBirth: null}, fill({...FULL, dateOfBirth: null}));
            expect(again.abha.dobVerifiedByAbha).toBe(true);
        });
    });

    // Two ABHAs mixed on one patient would save, sync and share a name that is nobody's.
    describe("what an ABHA filled leaves with it", () => {
        const SITA = {
            firstName: "Sita", middleName: "Kumar", lastName: "Devi", genderName: "Female", dateOfBirth: new Date(1990, 3, 23),
            abhaNumber: "91-1234-5678-9012", abhaAddress: "sita@abdm", route: "aadhaar", action: "linked",
        };
        const RANI = {...SITA, firstName: "Rani", middleName: null, lastName: null, abhaNumber: "91-9999-8888-7777", abhaAddress: "rani@abdm"};
        const personType = (allowMiddleName) => Object.assign(SubjectType.create("Person"), {uuid: "st-person", type: "Person", allowMiddleName});
        const context = (options = {}) => contextWith({abhaOn: true, hipId: "hip-1", ...options});
        const fill = (profile, from, ctx = context()) => onAbhaProfile(from, {profile}, ctx);
        const removed = (state, ctx = context()) => PersonRegisterActions.onAbhaLinkRemoved(state, {}, ctx);
        const savedSita = (type) => Object.assign(savedPerson([Observation.create(abhaNumberConcept, new PrimitiveValue(SITA.abhaNumber))]),
            {subjectType: type, firstName: "Sita", middleName: "Kumar", lastName: "Devi", gender: GENDERS[0], dateOfBirth: SITA.dateOfBirth});

        it("a second ABHA with one name leaves none of the first person's name", () => {
            const {individual} = fill(RANI, fill(SITA, load(context())));
            expect(individual.nameString).toBe("Rani");
            expect(individual.name).toBe("Rani");
        });

        it("a second ABHA leaves none of the first one's name when the first was removed in between", () => {
            expect(fill(RANI, removed(fill(SITA, load(context())))).individual.nameString).toBe("Rani");
        });

        it("a second ABHA with no date of birth, or a gender the organisation does not use, leaves both for the worker", () => {
            const {individual, abha} = fill({...RANI, dateOfBirth: null, genderName: "Other"}, fill(SITA, load(context())));
            expect(individual.dateOfBirth).toBeNull();
            expect(individual.gender).toBeNull();
            expect(abha.lockedFields).toMatchObject({dateOfBirth: false, gender: false});
        });

        it("a saved patient's verified ABHA, replaced by another, takes its name along", () => {
            const saved = savedSita(personType(false));
            const ctx = context({saved, type: saved.subjectType});
            expect(fill(RANI, load(ctx, saved.uuid), ctx).individual.nameString).toBe("Rani");
            const again = savedSita(personType(false));
            const ctxAgain = context({saved: again, type: again.subjectType});
            expect(fill(RANI, removed(load(ctxAgain, again.uuid), ctxAgain), ctxAgain).individual.nameString).toBe("Rani");
        });

        it("a detail the worker typed over the first ABHA's stays", () => {
            const typed = PersonRegisterActions.enterLastName(removed(fill(SITA, load(context()))), {value: "Kumari"}, context());
            expect(fill(RANI, typed).individual.nameString).toBe("Rani Kumari");
        });

        it("removing the ABHA takes off a middle name the form does not show, and leaves the rest to be corrected on the form", () => {
            const hidden = context({type: personType(false)});
            expect(removed(fill(SITA, load(hidden), hidden), hidden).individual.nameString).toBe("Sita Devi");
            const saved = savedSita(personType(false));
            const editing = context({saved, type: saved.subjectType});
            expect(removed(load(editing, saved.uuid), editing).individual.nameString).toBe("Sita Devi");

            const shown = context({type: personType(true)});
            expect(removed(fill(SITA, load(shown), shown), shown).individual.nameString).toBe("Sita Kumar Devi");
        });
    });

    // A hand-edited ABHA number would link the patient to a number Eka never verified.
    describe("the ABHA questions on the form pages", () => {
        const formElements = () => abhaForm().getFormElementGroups().flatMap((group) => group.getFormElements());
        const byName = (elements, name) => elements.find((fe) => fe.concept.name === name);

        it("are read-only while the ABHA is locked, and every other question is left as it was", () => {
            const elements = formElements();
            const shown = PersonRegisterActions.abhaFormElements(elements, {locked: true});

            expect(byName(shown, "ABHA Number").editable).toBe(false);
            expect(byName(shown, "ABHA Address").editable).toBe(false);
            expect(byName(shown, "ABHA Number").uuid).toBe(byName(elements, "ABHA Number").uuid);
            expect(byName(shown, "Occupation")).toBe(byName(elements, "Occupation"));
            expect(byName(elements, "ABHA Number").editable).toBe(true);
        });

        it("are left as they are when the ABHA is not locked, or ABHA is not in use", () => {
            const elements = formElements();
            expect(PersonRegisterActions.abhaFormElements(elements, {locked: false})).toBe(elements);
            expect(PersonRegisterActions.abhaFormElements(elements, undefined)).toBe(elements);
        });
    });

    describe("on save", () => {
        it("a failed save keeps the linked ABHA and its locks on the form", () => {
            const context = contextWith({abhaOn: true, hipId: "hip-1"});
            const profile = {firstName: "Sita", lastName: "Devi", genderName: "Female", dateOfBirth: new Date(1990, 3, 23),
                abhaNumber: "91-1234-5678-9012", abhaAddress: "sita@abdm", route: "aadhaar", action: "linked"};
            const filled = onAbhaProfile(load(context), {profile}, context);
            const answers = ({individual}) => ["ABHA Number", "ABHA Address"].map((name) => individual.findObservation(name).valueJSON);
            const before = {abha: _.cloneDeep(filled.abha), answers: _.cloneDeep(answers(filled)), name: filled.individual.nameString};
            expect(before.abha).toMatchObject({linked: true, locked: true});

            context.get(IndividualService).register.mockImplementation((person) => {
                person.observations.forEach((o) => o.valueJSON = JSON.stringify(o.valueJSON));
                throw new Error("disk full");
            });
            const cb = jest.fn();
            const after = PersonRegisterActions.onSave(filled, {cb}, context);

            expect({abha: after.abha, answers: answers(after), name: after.individual.nameString}).toEqual(before);
            expect(cb).not.toHaveBeenCalled();
        });

        it("with ABHA on, saves without sending anything: unsent ABHA records go from the screen once saved, and with sync", () => {
            const context = contextWith({abhaOn: true, hipId: "hip-1"});
            const cb = jest.fn();
            PersonRegisterActions.onSave(load(context), {cb}, context);
            expect(context.get(IndividualService).register).toHaveBeenCalledTimes(1);
            expect(context.get(AbhaService).resendUnsentEvents).not.toHaveBeenCalled();
            expect(cb).toHaveBeenCalledTimes(1);
        });

        it("with ABHA off, saves as before and never touches ABHA", () => {
            const context = contextWith({abhaOn: false, hipId: "hip-1"});
            const cb = jest.fn();
            PersonRegisterActions.onSave(load(context), {cb}, context);
            expect(context.get(IndividualService).register).toHaveBeenCalledTimes(1);
            expect(context.get(AbhaService).resendUnsentEvents).not.toHaveBeenCalled();
            expect(cb).toHaveBeenCalledTimes(1);
        });
    });
});
