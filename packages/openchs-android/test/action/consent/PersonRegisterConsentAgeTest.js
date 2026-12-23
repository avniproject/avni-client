/**
 * avni-client#2285: once the date of birth is in, a child consenting for themselves cannot move past the first page,
 * and changing the consent keeps everything entered.
 *
 * Run: npx jest --selectProjects unit --testPathPattern PersonRegisterConsentAgeTest
 */
import {Individual, SubjectType, StaticFormElementGroup} from "openchs-models";
import IndividualRegistrationState from "../../../src/state/IndividualRegistrationState";
import {PersonRegisterActions, Actions} from "../../../src/action/individual/PersonRegisterActions";
import Wizard from "../../../src/state/Wizard";
import GroupAffiliationState from "../../../src/state/GroupAffiliationState";
import {CONSENT_KEYS, SIGNER} from "../../../src/service/consent/ConsentRules";
import {SET_REGISTRATION_CONSENT_DRAFT} from "../../../src/views/consent/ConsentPaths";

const subjectType = (settings = {minorGuardianAllowed: true}) => {
    const st = SubjectType.create("Person", false, false, SubjectType.types.Person);
    st.uuid = "st-1";
    st.settings = JSON.stringify(settings);
    return st;
};
const sixteenYearOld = (st) => {
    const person = Individual.createEmptySubjectInstance();
    person.subjectType = st;
    person.firstName = "Ravi";
    person.lastName = "K";
    person.dateOfBirth = new Date("2010-06-01");
    return person;
};
const draft = (signer) => ({publishedNoticeUuid: "n-1", noticeLanguage: "en", signer, consentDate: new Date("2026-12-23"), observations: []});
const pageOne = (person, consentDraft) => {
    const state = new IndividualRegistrationState([], new StaticFormElementGroup({}), new Wizard(3, 2), [], null, true, person, null, true, [], person.subjectType, null, null);
    state.groupAffiliation = new GroupAffiliationState();
    state.consentDraft = consentDraft;
    return state;
};
const ageResult = (state) => state.validateEntity({get: () => ({getSubjectWithTheNameAndType: () => [], getUserSettings: () => ({})})})
    .find((r) => r.formIdentifier === CONSENT_KEYS.signerAge);

describe("the age recheck on the first page", () => {
    it("refuses a child consenting for themselves, and blocks Next on the first page", () => {
        const state = pageOne(sixteenYearOld(subjectType()), draft(SIGNER.self));
        const result = ageResult(state);
        expect(result.success).toBe(false);
        expect(result.messageKey).toBe("consentMinorNeedsGuardian");
        state.handleValidationResult(result);
        expect(state.staticFormElementIds).toContain(CONSENT_KEYS.signerAge);
        expect(state.anyFailedResultForCurrentFEG()).toBe(true);
    });

    it("names the administrator when the parent option is off", () => {
        expect(ageResult(pageOne(sixteenYearOld(subjectType({})), draft(SIGNER.self))).messageKey).toBe("consentParentOptionOff");
    });

    it("lets a guardian signer, or an adult, through", () => {
        expect(ageResult(pageOne(sixteenYearOld(subjectType()), draft(SIGNER.parentOrGuardianOfMinor))).success).toBe(true);
        const adult = sixteenYearOld(subjectType());
        adult.dateOfBirth = new Date("1990-01-01");
        expect(ageResult(pageOne(adult, draft(SIGNER.self))).success).toBe(true);
    });

    it("never checks a registration without a consent, such as an edit", () => {
        expect(ageResult(pageOne(sixteenYearOld(subjectType()), null)).success).toBe(true);
    });
});

describe("Change consent", () => {
    it("the registration takes the new consent, the age failure goes, and everything entered stays", () => {
        const person = sixteenYearOld(subjectType());
        const state = pageOne(person, draft(SIGNER.self));
        state.handleValidationResult(ageResult(state));
        const changed = draft(SIGNER.parentOrGuardianOfMinor);
        const newState = PersonRegisterActions.onSetConsentDraft(state, {consentDraft: changed});
        expect(newState.consentDraft).toBe(changed);
        expect(newState.validationResults.filter((r) => !r.success)).toEqual([]);
        expect(newState.individual).toBe(person);
        expect(newState.individual.firstName).toBe("Ravi");
        expect(newState.individual.dateOfBirth).toEqual(new Date("2010-06-01"));
    });

    it("is the action the consent step dispatches", () => {
        expect(SET_REGISTRATION_CONSENT_DRAFT).toBe("REGISTRATION_SET_CONSENT_DRAFT");
        expect(Actions.SET_CONSENT_DRAFT).toBe(SET_REGISTRATION_CONSENT_DRAFT);
    });
});
