/**
 * avni-client#2285: the consent step records the decision, who consents, the guardian details, the organisation's
 * Consent form answers and the date, and never writes a registration draft on the way.
 *
 * Run: npx jest --selectProjects unit --testPathPattern ConsentFormActionsTest
 */
import moment from "moment";
import {Concept, FormElementStatus, SubjectType} from "openchs-models";
import {ConsentFormActions as A} from "../../../src/action/consent/ConsentFormActions";
import EntityService from "../../../src/service/EntityService";
import UserInfoService from "../../../src/service/UserInfoService";
import PublishedConsentNoticeService from "../../../src/service/consent/PublishedConsentNoticeService";
import FormMappingService from "../../../src/service/FormMappingService";
import RuleEvaluationService from "../../../src/service/RuleEvaluationService";
import SettingsService from "../../../src/service/SettingsService";
import DraftSubjectService from "../../../src/service/draft/DraftSubjectService";
import EntityFactory from "../../EntityFactory";
import {CONSENT_KEYS, GUARDIANSHIP_BASIS, IDENTIFIED_BY, SIGNER} from "../../../src/service/consent/ConsentRules";

const subjectType = (settings) => {
    const st = SubjectType.create("Person", false, false, SubjectType.types.Person);
    st.uuid = "st-1";
    st.getSettings = () => settings;
    return st;
};
const doc = (lang) => ({sections: [{heading: lang, body: lang}], withdrawalSections: []});
const notice = (complete) => ({
    uuid: "n-1", versionLabel: "2026.1", completeLanguages: complete,
    documents: JSON.stringify(Object.fromEntries(complete.map((l) => [l, doc(l)]))),
});

const noticeService = (live) => {
    const service = Object.create(PublishedConsentNoticeService.prototype);
    service.getLive = jest.fn(() => live);
    jest.spyOn(service, "documentFor");
    return service;
};

const contextWith = ({settings = {minorGuardianAllowed: true, disabilityGuardianAllowed: true}, locale = "en", complete = ["en", "hi_IN"], form = null, statuses} = {}) => {
    const st = subjectType(settings);
    const live = notice(complete);
    const draftSubjectService = {saveDraftSubject: jest.fn(), deleteDraftSubjectByUUID: jest.fn(), findByUUID: jest.fn()};
    const services = new Map([
        [EntityService, {findByUUID: jest.fn(() => st)}],
        [UserInfoService, {getUserSettings: () => ({locale})}],
        [PublishedConsentNoticeService, noticeService(live)],
        [FormMappingService, {findConsentForm: jest.fn(() => form)}],
        [RuleEvaluationService, {getFormElementsStatuses: jest.fn(statuses || ((entity, type, feg) => feg.getFormElements().map((fe) => new FormElementStatus(fe.uuid, true))))}],
        [SettingsService, {getSettings: () => ({})}],
        [DraftSubjectService, draftSubjectService],
    ]);
    return {st, live, draftSubjectService, get: (k) => services.get(k)};
};

const load = (context, extra = {}) => A.onLoad(A.getInitialState(), {mode: "registration", subjectTypeUUID: "st-1", registerParams: {workLists: {}}, ...extra}, context);
const agreed = (context, extra) => A.onAgree(load(context, extra), {}, context);
const under18 = (state, value, context) => A.onUnder18(state, {value}, context);
const field = (state, f, value, context) => A.onGuardianField(state, {field: f, value}, context);
const fillGuardian = (state, context) => [["guardianName", "Asha"], ["guardianRelationship", "Mother"], ["guardianIdentifiedBy", IDENTIFIED_BY.idSeen]]
    .reduce((s, [f, v]) => field(s, f, v, context), state);

describe("loading the notice", () => {
    it("shows the phone's language when the notice is complete in it", () => {
        const context = contextWith({locale: "hi_IN", complete: ["en", "hi_IN"]});
        expect(load(context).document.language).toBe("hi_IN");
    });

    it("shows English, and offers no Kannada, when the notice's Kannada is incomplete", () => {
        const context = contextWith({locale: "ka_IN", complete: ["en", "hi_IN"]});
        const state = load(context);
        expect(state.document.language).toBe("en");
        expect(state.document.completeLanguages).not.toContain("ka_IN");
    });

    it("re-asks for the document when the language is changed", () => {
        const context = contextWith({locale: "hi_IN"});
        const service = context.get(PublishedConsentNoticeService);
        const state = A.onLanguageChange(load(context), {locale: "en"}, context);
        expect(service.documentFor).toHaveBeenLastCalledWith(context.live, "hi_IN", "en");
        expect(state.document.language).toBe("en");
    });

    it("decides nothing on load", () => {
        const state = load(contextWith());
        expect(state.decision).toBeNull();
        expect(state.consent.signer).toBeNull();
        expect(state.canContinue).toBe(false);
    });
});

describe("agreeing", () => {
    it("starts the consent on the notice and language shown", () => {
        const context = contextWith({locale: "hi_IN"});
        const switched = A.onLanguageChange(load(context), {locale: "hi_IN"}, context);
        const state = A.onAgree(switched, {}, context);
        expect(state.decision).toBe("agree");
        expect(state.toDraft().noticeLanguage).toBe("hi_IN");
        expect(state.toDraft().publishedNoticeUuid).toBe("n-1");
        expect(state.toDraft().versionLabel).toBe("2026.1");
    });

    it("dates the consent today", () => {
        const state = agreed(contextWith());
        expect(state.consent.consentDate).toEqual(moment().startOf("day").toDate());
    });
});

describe("who consents", () => {
    it("works out the signer from the answers", () => {
        const context = contextWith({settings: {minorGuardianAllowed: true, disabilityGuardianAllowed: true}});
        expect(under18(agreed(context), true, context).consent.signer).toBe(SIGNER.parentOrGuardianOfMinor);
        const adult = under18(agreed(context), false, context);
        expect(adult.askDisability).toBe(true);
        expect(adult.consent.signer).toBeNull();
        expect(A.onDisabilityGuardian(adult, {value: true}, context).consent.signer).toBe(SIGNER.guardianOfPersonWithDisability);
        expect(A.onDisabilityGuardian(adult, {value: false}, context).consent.signer).toBe(SIGNER.self);
    });

    it("with both options off waits for the under-18 answer, and does not move on without it", () => {
        const context = contextWith({settings: {}});
        const state = agreed(context);
        expect(state.under18).toBeNull();
        expect(state.askDisability).toBe(false);
        expect(state.consent.signer).toBeNull();
        const onComplete = jest.fn();
        const refused = A.onSignerNext(state, {onComplete}, context);
        expect(onComplete).not.toHaveBeenCalled();
        expect(refused.validationResults.filter((r) => !r.success).map((r) => r.formIdentifier)).toEqual([CONSENT_KEYS.signer]);
    });

    it("with both options off an adult consents for themselves, and the answer goes into the draft", () => {
        const context = contextWith({settings: {}});
        const state = under18(agreed(context), false, context);
        expect(state.consent.signer).toBe(SIGNER.self);
        expect(state.toDraft().under18).toBe(false);
        const onComplete = jest.fn();
        A.onSignerNext(state, {onComplete}, context);
        expect(onComplete).toHaveBeenCalled();
    });

    it("with both options off a person under 18 is stopped, and nothing can be handed over", () => {
        const context = contextWith({settings: {}});
        const state = A.onConfirmTick(under18(agreed(context), true, context), {value: true}, context);
        expect(state.blockedMessageKey).toBe("consentParentOptionOff");
        expect(state.consent.signer).toBeNull();
        const handedOver = jest.fn();
        A.onSignerNext(state, {onComplete: handedOver}, context);
        A.onConfirm(state, {onConfirmed: handedOver}, context);
        expect(handedOver).not.toHaveBeenCalled();
    });

    it("blocks with the administrator message when the parent option is off", () => {
        const context = contextWith({settings: {disabilityGuardianAllowed: true}});
        const state = under18(agreed(context), true, context);
        expect(state.blockedMessageKey).toBe("consentParentOptionOff");
        expect(state.consent.signer).toBeNull();
        expect(state.canContinue).toBe(false);
        expect(under18(state, false, context).blockedMessageKey).toBeNull();
    });

    it("refuses to move on without the guardian's name, relationship and how identified", () => {
        const context = contextWith();
        const onComplete = jest.fn();
        const state = A.onSignerNext(under18(agreed(context), true, context), {onComplete}, context);
        const failed = state.validationResults.filter((r) => !r.success).map((r) => r.formIdentifier);
        expect(failed).toEqual([CONSENT_KEYS.guardianName, CONSENT_KEYS.guardianRelationship, CONSENT_KEYS.guardianIdentifiedBy]);
        expect(state.signerComplete).toBe(false);
        expect(onComplete).not.toHaveBeenCalled();
    });

    it("moves on once the guardian is filled in, to the form page when there is one", () => {
        const context = contextWith();
        const onComplete = jest.fn();
        const state = A.onSignerNext(fillGuardian(under18(agreed(context), true, context), context), {onComplete}, context);
        expect(state.signerComplete).toBe(true);
        expect(state.validationResults.filter((r) => !r.success)).toEqual([]);
        expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({page: "confirm"}));
    });

    it("no formal order flags the consent for review, and another basis clears it", () => {
        const context = contextWith();
        const flagged = field(agreed(context), "guardianshipBasis", GUARDIANSHIP_BASIS.noFormalOrder, context);
        expect(flagged.consent.reviewFlagged).toBe(true);
        expect(field(flagged, "guardianshipBasis", GUARDIANSHIP_BASIS.courtOrder, context).consent.reviewFlagged).toBe(false);
    });

    it("changing to a person consenting for themselves clears every guardian field", () => {
        const context = contextWith();
        let state = fillGuardian(A.onDisabilityGuardian(under18(agreed(context), false, context), {value: true}, context), context);
        state = field(field(state, "guardianPhone", "9999", context), "guardianshipBasis", GUARDIANSHIP_BASIS.noFormalOrder, context);
        state = A.onDisabilityGuardian(state, {value: false}, context);
        ["guardianName", "guardianRelationship", "guardianPhone", "guardianIdentifiedBy", "guardianIdentifiedByNote", "guardianshipBasis"]
            .forEach((f) => expect([f, state.consent[f]]).toEqual([f, null]));
        expect(state.consent.reviewFlagged).toBe(false);
    });

    it("ignores a field that is not a guardian field", () => {
        const context = contextWith();
        const state = field(agreed(context), "signer", SIGNER.self, context);
        expect(state.consent.signer).not.toBe(SIGNER.self);
    });
});

describe("the last page", () => {
    const ready = (context) => A.onSignerNext(fillGuardian(under18(agreed(context), true, context), context), {}, context);

    it("refuses a future date", () => {
        const context = contextWith();
        const state = A.onConsentDate(A.onConfirmTick(ready(context), {value: true}, context), {value: moment().add(1, "day").toDate()}, context);
        const date = state.validationResults.find((r) => r.formIdentifier === CONSENT_KEYS.consentDate);
        expect(date.messageKey).toBe("consentDateInFuture");
        expect(state.canContinue).toBe(false);
    });

    it("keeps Continue disabled until everything required is done", () => {
        const context = contextWith();
        let state = agreed(context);
        expect(state.canContinue).toBe(false);
        state = A.onConfirmTick(state, {value: true}, context);
        expect(state.canContinue).toBe(false);
        state = under18(state, true, context);
        expect(state.canContinue).toBe(false);
        state = A.onSignerNext(fillGuardian(state, context), {}, context);
        expect(state.canContinue).toBe(true);
        expect(A.onConfirmTick(state, {value: false}, context).canContinue).toBe(false);
    });

    it("hands the draft over on Continue only when everything is done", () => {
        const context = contextWith();
        const onConfirmed = jest.fn();
        A.onConfirm(ready(context), {onConfirmed}, context);
        expect(onConfirmed).not.toHaveBeenCalled();
        A.onConfirm(A.onConfirmTick(ready(context), {value: true}, context), {onConfirmed}, context);
        expect(onConfirmed).toHaveBeenCalledWith(expect.objectContaining({publishedNoticeUuid: "n-1", signer: SIGNER.parentOrGuardianOfMinor, fieldWorkerConfirmed: true}), expect.anything());
    });
});

const formWith = () => {
    const form = EntityFactory.createForm("Consent");
    form.uuid = "f-1";
    const group = EntityFactory.createFormElementGroup("Evidence", 1, form);
    group.uuid = "g-1";
    const shown = EntityFactory.createFormElement("Witness", true, EntityFactory.createConcept("Witness", Concept.dataType.Text), 1);
    const hidden = EntityFactory.createFormElement("Thumb", true, EntityFactory.createConcept("Thumb", Concept.dataType.Text), 2);
    shown.formElementGroup = group;
    hidden.formElementGroup = group;
    group.addFormElement(shown);
    group.addFormElement(hidden);
    return {form, shown, hidden};
};

describe("the organisation's Consent form", () => {

    it("is skipped when none is mapped", () => {
        expect(load(contextWith({form: null})).hasFormPages).toBe(false);
    });

    it("applies its rules and mandatory settings: only the question shown blocks Next", () => {
        const {form, shown, hidden} = formWith();
        const statuses = () => [new FormElementStatus(shown.uuid, true), new FormElementStatus(hidden.uuid, false)];
        const context = contextWith({form, statuses});
        let state = A.onSignerNext(fillGuardian(under18(agreed(context), true, context), context), {}, context);
        expect(state.hasFormPages).toBe(true);
        expect(state.page).toBe("form");
        const completed = jest.fn();
        state = A.onNext(state, {completed}, context);
        const failed = state.validationResults.filter((r) => !r.success).map((r) => r.formIdentifier);
        expect(failed).toEqual([shown.uuid]);
        expect(completed).not.toHaveBeenCalled();
        expect(state.formComplete).toBe(false);
        expect(A.onConfirmTick(state, {value: true}, context).canContinue).toBe(false);

        state = A.onPrimitiveValueChange(state, {formElement: shown, value: "Ravi"}, context);
        state = A.onNext(state, {completed}, context);
        expect(completed).toHaveBeenCalled();
        expect(state.formComplete).toBe(true);
        expect(A.onConfirmTick(state, {value: true}, context).canContinue).toBe(true);
    });

    it("a failing form rule blocks Next with the rule's message", () => {
        const {form, shown, hidden} = formWith();
        const statuses = () => [new FormElementStatus(shown.uuid, true, undefined, [], ["Witness must be an adult"]), new FormElementStatus(hidden.uuid, false)];
        const context = contextWith({form, statuses});
        let state = A.onSignerNext(fillGuardian(under18(agreed(context), true, context), context), {}, context);
        state = A.onPrimitiveValueChange(state, {formElement: shown, value: "Ravi"}, context);
        const completed = jest.fn();
        state = A.onNext(state, {completed}, context);
        expect(completed).not.toHaveBeenCalled();
        expect(state.validationResults.find((r) => r.formIdentifier === shown.uuid && !r.success).messageKey).toBe("Witness must be an adult");
    });
});

describe("back from the last page onto the form", () => {
    it("Next on the form checks only the form, not the tick and date, and reports nothing to Bugsnag", () => {
        const ErrorUtil = require("../../../src/framework/errorHandling/ErrorUtil").default;
        const notify = jest.spyOn(ErrorUtil, "notifyBugsnag").mockImplementation(() => {});
        const {form, shown, hidden} = formWith();
        const statuses = () => [new FormElementStatus(shown.uuid, true), new FormElementStatus(hidden.uuid, false)];
        const context = contextWith({form, statuses});
        let state = A.onSignerNext(fillGuardian(under18(agreed(context), true, context), context), {}, context);
        state = A.onPrimitiveValueChange(state, {formElement: shown, value: "Ravi"}, context);
        state = A.onNext(state, {completed: jest.fn()}, context);
        state = A.onShowPage(state, {page: "confirm"}, context);
        state = A.onConfirmTick(state, {value: false}, context);
        // Back on the form page, which stays mounted, so nothing announces the page.
        const completed = jest.fn();
        state = A.onNext(state, {completed}, context);
        expect(state.validationResults.filter((r) => !r.success).map((r) => r.formIdentifier)).toEqual([]);
        expect(notify).not.toHaveBeenCalled();
        expect(completed).toHaveBeenCalled();
        expect(state.page).toBe("confirm");
        notify.mockRestore();
    });

    it("Previous within the form puts the step on the form page", () => {
        const form = EntityFactory.createForm("Consent");
        const groups = [1, 2].map((order) => {
            const group = EntityFactory.createFormElementGroup(`Page ${order}`, order, form);
            const element = EntityFactory.createFormElement(`Q${order}`, false, EntityFactory.createConcept(`Q${order}`, Concept.dataType.Text), 1);
            element.formElementGroup = group;
            group.addFormElement(element);
            return group;
        });
        const context = contextWith({form});
        let state = A.onSignerNext(fillGuardian(under18(agreed(context), true, context), context), {}, context);
        state = A.onNext(state, {completed: jest.fn()}, context);
        expect(state.formElementGroup.uuid).toBe(groups[1].uuid);
        state = A.onShowPage(state, {page: "confirm"}, context);
        state = A.onPrevious(state, {}, context);
        expect(state.formElementGroup.uuid).toBe(groups[0].uuid);
        expect(state.page).toBe("form");
    });
});

describe("the consent step never writes a registration draft", () => {
    it("across a whole run", () => {
        const context = contextWith();
        let state = A.onConfirmTick(A.onSignerNext(fillGuardian(under18(agreed(context), true, context), context), {}, context), {value: true}, context);
        A.onConfirm(state, {onConfirmed: jest.fn()}, context);
        Object.values(context.draftSubjectService).forEach((fn) => expect(fn).not.toHaveBeenCalled());
    });
});

describe("changing the consent from the registration", () => {
    it("opens on the questions with everything entered kept, and keeps the original notice", () => {
        const context = contextWith();
        const draft = {publishedNoticeUuid: "n-0", noticeLanguage: "en", versionLabel: "2025.2", signer: SIGNER.self, under18: false,
            fieldWorkerConfirmed: true, consentDate: new Date("2026-12-20"), observations: []};
        const state = A.onLoad(A.getInitialState(), {mode: "change", subjectTypeUUID: "st-1", consentDraft: draft, individual: {uuid: "p-1"}}, context);
        expect(state.decision).toBe("agree");
        expect(state.page).toBe("signer");
        expect(state.under18).toBe(false);
        expect(state.consent.consentDate).toEqual(new Date("2026-12-20"));
        expect(state.originalDraft).toBe(draft);
        expect(context.get(PublishedConsentNoticeService).getLive).not.toHaveBeenCalled();
        const changed = under18(state, true, context);
        expect(changed.consent.signer).toBe(SIGNER.parentOrGuardianOfMinor);
        expect(changed.toDraft().publishedNoticeUuid).toBe("n-0");
    });

    const changing = (settings, draft) => {
        const context = contextWith({settings});
        return A.onLoad(A.getInitialState(), {mode: "change", subjectTypeUUID: "st-1", individual: {uuid: "p-1"},
            consentDraft: {publishedNoticeUuid: "n-0", noticeLanguage: "en", fieldWorkerConfirmed: true, consentDate: new Date("2026-12-20"), observations: [], ...draft}}, context);
    };

    it("asks again when the draft has no under-18 answer, whichever options are on", () => {
        [{}, {minorGuardianAllowed: true}].forEach((settings) => {
            const state = changing(settings, {signer: SIGNER.self});
            expect(state.under18).toBeNull();
            expect(state.consent.signer).toBeNull();
            expect(state.signerComplete).toBe(false);
        });
    });

    it("stops a parent's consent once the parent option is off", () => {
        const state = changing({}, {signer: SIGNER.parentOrGuardianOfMinor, under18: true, guardianName: "Asha", guardianRelationship: "Mother", guardianIdentifiedBy: IDENTIFIED_BY.idSeen});
        expect(state.under18).toBe(true);
        expect(state.blockedMessageKey).toBe("consentParentOptionOff");
        expect(state.canContinue).toBe(false);
    });
});

describe("the reducer", () => {
    it("is registered under its own key with the consent action map", () => {
        const source = require("fs").readFileSync(require("path").join(__dirname, "../../../src/reducer/index.js"), "utf8");
        expect(source).toMatch(/consentForm: "ConsentForm"/);
        expect(source).toMatch(/reducerMap\[Reducers\.reducerKeys\.consentForm\] = Reducers\._add\(ConsentFormActionMap, ConsentFormActions, beanStore\)/);
    });

    it("names every action under its own prefix, with a handler for each", () => {
        const {ConsentFormActionNames, ConsentFormActionMap} = require("../../../src/action/consent/ConsentFormActions");
        Object.values(ConsentFormActionNames).forEach((name) => {
            expect(name.startsWith("ConsentForm.")).toBe(true);
            expect(typeof ConsentFormActionMap.get(name)).toBe("function");
        });
    });
});
