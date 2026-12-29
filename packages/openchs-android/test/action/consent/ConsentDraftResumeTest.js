/**
 * avni-client#2278: a draft registration keeps the consent taken so far, and asks for it again when a newer notice
 * that needs fresh consent has reached the phone, or when the draft's notice is no longer on it.
 *
 * Run: npx jest --selectProjects unit --testPathPattern ConsentDraftResumeTest
 */
jest.mock("../../../src/action/common/QuickFormEditingActions", () => ({
    __esModule: true,
    default: {moveToPage: (state) => state, moveToPageAsync: () => {}},
}));

import {DraftSubject, Individual, SubjectType, WorkItem, WorkList, WorkLists} from "avni-models";
import EntityService from "../../../src/service/EntityService";
import {PersonRegisterActions} from "../../../src/action/individual/PersonRegisterActions";
import {SubjectRegisterActions} from "../../../src/action/subject/SubjectRegisterActions";
import ConsentService from "../../../src/service/consent/ConsentService";
import ConsentDraft from "../../../src/service/consent/ConsentDraft";
import PublishedConsentNoticeService from "../../../src/service/consent/PublishedConsentNoticeService";
import IndividualService from "../../../src/service/IndividualService";
import DraftSubjectService from "../../../src/service/draft/DraftSubjectService";
import FormMappingService from "../../../src/service/FormMappingService";
import IdentifierAssignmentService from "../../../src/service/IdentifierAssignmentService";
import GroupSubjectService from "../../../src/service/GroupSubjectService";
import OrganisationConfigService from "../../../src/service/OrganisationConfigService";
import DraftConfigService from "../../../src/service/DraftConfigService";

const notice = (uuid, versionOrder, reconsentRequired) => ({uuid, subjectTypeUuid: "st", versionOrder, reconsentRequired, voided: false});
const v1 = notice("2026.1.0", 1, false);
const stored = () => ConsentDraft.toStorable({...ConsentDraft.start({notice: {uuid: "2026.1.0", versionLabel: "2026.1.0"}, language: "en"}), signer: "SELF", under18: false});
const subjectType = () => {
    const st = SubjectType.create("Person", false, false, SubjectType.types.Person);
    st.uuid = "st";
    return st;
};
const draftSubject = (consentDraft) => {
    const subject = Individual.createEmptyInstance();
    subject.uuid = "d1";
    subject.firstName = "Asha";
    subject.subjectType = subjectType();
    subject.registrationDate = new Date();
    return DraftSubject.create(subject, undefined, consentDraft);
};
const consentServiceWith = (notices) => {
    const services = new Map([[PublishedConsentNoticeService, {allFor: () => notices}]]);
    const service = new ConsentService(null, {getService: (k) => services.get(k)});
    service.findByUUID = () => null;
    return service;
};

describe("resuming a draft's consent", () => {
    it("asks again when a newer notice that needs fresh consent has arrived", () => {
        expect(consentServiceWith([v1, notice("2026.2.0", 2, true)]).consentDraftForResume(draftSubject(stored()))).toBeNull();
    });

    it("keeps the consent and its notice when the newer notice does not need fresh consent", () => {
        const resumed = consentServiceWith([v1, notice("2026.2.0", 2, false)]).consentDraftForResume(draftSubject(stored()));
        expect(resumed).toMatchObject({publishedNoticeUuid: "2026.1.0", noticeLanguage: "en", signer: "SELF", under18: false});
    });

    it("asks again when a person consented for themselves and was never asked whether they are under 18", () => {
        const {under18, ...neverAsked} = stored();
        expect(under18).toBe(false);
        expect(consentServiceWith([v1]).consentDraftForResume(draftSubject(neverAsked))).toBeNull();
        expect(consentServiceWith([v1]).consentDraftForResume(draftSubject({...neverAsked, under18: null}))).toBeNull();
    });

    it("keeps a guardian's consent, whose signer already says the answer", () => {
        ["PARENT_OR_GUARDIAN_OF_MINOR", "GUARDIAN_OF_PERSON_WITH_DISABILITY"].forEach((signer) =>
            expect(consentServiceWith([v1]).consentDraftForResume(draftSubject({...stored(), signer, under18: undefined})).signer).toBe(signer));
    });

    it("keeps the consent when no newer notice has arrived", () => {
        expect(consentServiceWith([v1]).consentDraftForResume(draftSubject(stored())).publishedNoticeUuid).toBe("2026.1.0");
    });

    it("asks again when the draft's notice is no longer on the phone", () => {
        expect(consentServiceWith([notice("2026.2.0", 2, false)]).consentDraftForResume(draftSubject(stored()))).toBeNull();
    });

    it("a draft without a consent stays without one", () => {
        const draft = draftSubject(ConsentDraft.toStorable(null));
        expect(draft.consentDraft).toBeNull();
        expect(consentServiceWith([v1]).consentDraftForResume(draft)).toBeNull();
    });

    it("a draft whose stored consent cannot be read asks again instead of failing", () => {
        const draft = draftSubject(null);
        draft.consentDraft = "{broken";
        expect(consentServiceWith([v1]).consentDraftForResume(draft)).toBeNull();
    });

    it("asks again when working out the notices or rebuilding the draft throws", () => {
        const noNotices = consentServiceWith([v1]);
        noNotices._noticeService = () => ({allFor: () => { throw new Error("notices failed"); }});
        expect(noNotices.consentDraftForResume(draftSubject(stored()))).toBeNull();

        const noConcept = consentServiceWith([v1]);
        noConcept.findByUUID = () => { throw new Error("concept lookup failed"); };
        const withPhoto = draftSubject(ConsentDraft.toStorable({...ConsentDraft.start({notice: {uuid: "2026.1.0", versionLabel: "2026.1.0"}, language: "en"}), signer: "Self"}));
        jest.spyOn(ConsentDraft, "fromStorable").mockImplementationOnce(() => { throw new Error("rebuild failed"); });
        expect(noConcept.consentDraftForResume(withPhoto)).toBeNull();
    });
});

describe("every draft save carries the consent taken so far", () => {
    let created;
    beforeEach(() => {
        created = [];
        jest.spyOn(DraftSubject, "create").mockImplementation((...args) => { created.push(args); return {}; });
    });
    afterEach(() => jest.restoreAllMocks());

    const consentDraft = {publishedNoticeUuid: "2026.1.0", noticeLanguage: "en", signer: "Self", observations: []};
    const contextWith = () => {
        const services = new Map([
            [DraftSubjectService, {saveDraftSubject: jest.fn()}],
            [IndividualService, {findByUUID: () => null}],
        ]);
        return {get: (k) => services.get(k)};
    };
    const subject = () => ({uuid: "s1", firstName: "Asha", registrationDate: new Date(), lowestAddressLevel: {uuid: "village"}});
    const storedForm = expect.objectContaining({publishedNoticeUuid: "2026.1.0", signer: "Self"});

    it("a person's draft saved on Next", async () => {
        const state = {saveDrafts: true, hasValidationError: false, individual: subject(), consentDraft, handleNextAsync: () => Promise.resolve()};
        state.clone = () => state;
        await PersonRegisterActions.onNextAsync(state, {onCompletion: jest.fn()}, contextWith());
        expect(created[0][2]).toEqual(storedForm);
    });

    it("a person's draft saved when the app goes to the background", () => {
        PersonRegisterActions.onAppBackground({saveDrafts: true, wizard: {}, individual: subject(), consentDraft}, {}, contextWith());
        expect(created[0][2]).toEqual(storedForm);
    });

    it("a subject's draft saved on Next", () => {
        const state = {saveDrafts: true, hasValidationError: false, subject: subject(), consentDraft, household: {totalMembers: "3"},
            wizard: {isLastPage: () => false}, handleNext: () => {}};
        state.clone = () => state;
        SubjectRegisterActions.onNext(state, {}, contextWith());
        expect(created[0][1]).toBe("3");
        expect(created[0][2]).toEqual(storedForm);
    });

    it("a subject's draft saved when the app goes to the background", () => {
        SubjectRegisterActions.onAppBackground({saveDrafts: true, wizard: {}, subject: subject(), consentDraft, household: {totalMembers: "3"}}, {}, contextWith());
        expect(created[0][2]).toEqual(storedForm);
    });

    it("a draft with no consent stores none", () => {
        SubjectRegisterActions.onAppBackground({saveDrafts: true, wizard: {}, subject: subject(), consentDraft: null, household: {}}, {}, contextWith());
        expect(created[0][2]).toBeNull();
    });
});

describe("opening a draft puts its consent back on the registration", () => {
    const resumed = {publishedNoticeUuid: "2026.1.0"};
    const form = {numberOfPages: 1, nonVoidedFormElementGroups: () => []};
    const contextWith = (draft) => {
        const services = new Map([
            [DraftSubjectService, {findByUUID: () => draft}],
            [ConsentService, {consentDraftForResume: jest.fn(() => resumed)}],
            [FormMappingService, {findRegistrationForm: () => form}],
            [IdentifierAssignmentService, {populateIdentifiers: () => {}}],
            [GroupSubjectService, {populateGroups: () => {}}],
            [OrganisationConfigService, {getCustomRegistrationLocationsForSubjectType: () => null}],
            [DraftConfigService, {shouldSaveDraft: () => true, isDraftEnabled: () => true}],
            [IndividualService, {findByUUID: () => null}],
        ]);
        return {get: (k) => services.get(k)};
    };

    it("for a person", () => {
        const draft = draftSubject(stored());
        const context = contextWith(draft);
        const state = PersonRegisterActions.onLoad({genders: []}, {isDraftEntity: true, individualUUID: "d1"}, context);
        expect(state.consentDraft).toBe(resumed);
        expect(context.get(ConsentService).consentDraftForResume).toHaveBeenCalledWith(draft);
    });

    it("for a subject", () => {
        const draft = draftSubject(stored());
        const state = SubjectRegisterActions.onLoad({}, {isDraftEntity: true, subjectUUID: "d1"}, contextWith(draft));
        expect(state.consentDraft).toBe(resumed);
    });

    it("a new registration starts with no consent and reads no draft", () => {
        const context = contextWith(null);
        const workLists = new WorkLists(new WorkList("w", [new WorkItem("1", WorkItem.type.REGISTRATION, {subjectTypeName: "Person"})]));
        const state = SubjectRegisterActions.onLoad({}, {isDraftEntity: false, subjectUUID: undefined, workLists}, {
            get: (k) => (k === EntityService ? {findByKey: () => subjectType()} : context.get(k)),
        });
        expect(state.consentDraft).toBeNull();
        expect(context.get(ConsentService).consentDraftForResume).not.toHaveBeenCalled();
    });
});
