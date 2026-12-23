import _ from "lodash";
import moment from "moment";
import {Consent, SubjectType, ValidationResult} from "openchs-models";
import ConsentFormState, {CONSENT_MODE, CONSENT_PAGE} from "../../state/ConsentFormState";
import ObservationsHolderActions from "../common/ObservationsHolderActions";
import PhoneNumberVerificationActions from "../common/PhoneNumberVerificationActions";
import RuleEvaluationService from "../../service/RuleEvaluationService";
import EntityService from "../../service/EntityService";
import UserInfoService from "../../service/UserInfoService";
import FormMappingService from "../../service/FormMappingService";
import PublishedConsentNoticeService from "../../service/consent/PublishedConsentNoticeService";
import ConsentService from "../../service/consent/ConsentService";
import IndividualService from "../../service/IndividualService";
import {
    CONSENT_KEYS, IDENTIFIED_BY, SIGNER, guardianOptions, questionsToAsk, reviewFlaggedFor, signerFor,
    validateConfirmation, validateSigner, validateSignerAge
} from "../../service/consent/ConsentRules";

const AGREE = "agree";
const GUARDIAN_FIELDS = ["guardianName", "guardianRelationship", "guardianPhone", "guardianIdentifiedBy", "guardianIdentifiedByNote", "guardianshipBasis"];
const SIGNER_KEYS = [CONSENT_KEYS.signer, CONSENT_KEYS.guardianName, CONSENT_KEYS.guardianRelationship, CONSENT_KEYS.guardianIdentifiedBy,
    CONSENT_KEYS.guardianIdentifiedByNote, CONSENT_KEYS.guardianshipBasis];
const isConsentKey = (key) => _.includes(_.values(CONSENT_KEYS), key);
const allPass = (results) => _.every(results, (result) => result.success);

// The consent step (#2285): the notice, who consents, the organisation's Consent form and the confirmation. Nothing
// here writes anything: not the person, not a registration draft, not the consent. The finished consent leaves as a
// draft (ConsentFormState.toDraft) through onConfirm's callback.
class ConsentFormActions {
    static getInitialState() {
        const state = new ConsentFormState(ConsentFormState.newConsent(), [], null, null, []);
        state.decision = null;
        return state;
    }

    static _firstVisibleGroup(form, consent, entityContext, context) {
        if (_.isNil(form)) return null;
        return _.find(_.sortBy(form.nonVoidedFormElementGroups(), (group) => group.displayOrder), (group) => {
            const statuses = context.get(RuleEvaluationService).getFormElementsStatuses(consent, Consent.schema.name, group, entityContext);
            return group.filterElements(statuses).length !== 0;
        });
    }

    static _stateWithForm(consent, form, entityContext, context) {
        const firstGroup = ConsentFormActions._firstVisibleGroup(form, consent, entityContext, context);
        if (_.isNil(firstGroup)) return {state: ConsentFormState.createWithoutFormPages(consent, form), hasFormPages: false};
        const statuses = context.get(RuleEvaluationService).getFormElementsStatuses(consent, Consent.schema.name, firstGroup, entityContext);
        const filtered = firstGroup.filterElements(statuses);
        return {state: ConsentFormState.createWithForm(consent, form, firstGroup, filtered, statuses), hasFormPages: true};
    }

    // Change mode reopens the questions from the draft the registration holds, so the answers can be set back.
    static _answersFromSigner(signer, options) {
        const {askUnder18, askDisability} = questionsToAsk({under18: signer === SIGNER.parentOrGuardianOfMinor ? true : false}, options);
        if (!askUnder18) return {under18: null, disabilityGuardian: null};
        if (signer === SIGNER.parentOrGuardianOfMinor) return {under18: true, disabilityGuardian: null};
        return {under18: false, disabilityGuardian: askDisability ? signer === SIGNER.guardianOfPersonWithDisability : null};
    }

    // action: {mode, subjectTypeUUID or subjectType, individual, consentDraft (change mode), registerParams, notBefore}.
    // Profile mode (Capture consent, #2286) passes only individualUUID: the person is read afresh, and a new consent may
    // not be dated before their latest consent or withdrawal.
    static onLoad(state, action, context) {
        const mode = action.mode || CONSENT_MODE.registration;
        if (mode === CONSENT_MODE.profile) {
            const person = context.get(IndividualService).findByUUID(action.individualUUID);
            action = {...action, individual: person, subjectType: person.subjectType, notBefore: context.get(ConsentService).latestRecordDate(person)};
        }
        const subjectType = action.subjectType || context.get(EntityService).findByUUID(action.subjectTypeUUID, SubjectType.schema.name);
        const changing = mode === CONSENT_MODE.change;
        const consent = changing ? ConsentFormState.consentFromDraft(action.consentDraft) : ConsentFormState.newConsent();
        if (!changing) {
            consent.reviewFlagged = false;
            consent.fieldWorkerConfirmed = false;
            consent.signer = null;
        }
        const contextIndividual = ConsentFormState.contextIndividualFor(mode, subjectType, action.individual);
        const form = context.get(FormMappingService).findConsentForm(subjectType);
        const {state: newState, hasFormPages} = ConsentFormActions._stateWithForm(consent, form, {individual: contextIndividual}, context);

        newState.mode = mode;
        newState.subjectType = subjectType;
        newState.individual = _.isNil(action.individual) ? null : action.individual;
        newState.contextIndividual = contextIndividual;
        newState.form = form;
        newState.hasFormPages = hasFormPages;
        newState.formComplete = false;
        newState.registerParams = action.registerParams || null;
        newState.notBefore = action.notBefore || null;
        newState.options = guardianOptions(subjectType);
        newState.appLocale = _.get(context.get(UserInfoService).getUserSettings(), "locale");
        newState.blockedMessageKey = null;
        if (changing) {
            newState.originalDraft = action.consentDraft;
            newState.notice = null;
            newState.document = null;
            newState.decision = AGREE;
            newState.page = CONSENT_PAGE.signer;
            Object.assign(newState, ConsentFormActions._answersFromSigner(consent.signer, newState.options));
        } else {
            const noticeService = context.get(PublishedConsentNoticeService);
            newState.originalDraft = null;
            newState.notice = noticeService.getLive(subjectType);
            newState.document = noticeService.documentFor(newState.notice, newState.appLocale);
            newState.decision = null;
            newState.page = CONSENT_PAGE.notice;
            newState.under18 = null;
            newState.disabilityGuardian = null;
        }
        return ConsentFormActions._refresh(newState);
    }

    static onLanguageChange(state, action, context) {
        const newState = state.clone();
        newState.document = context.get(PublishedConsentNoticeService).documentFor(newState.notice, newState.appLocale, action.locale);
        return newState;
    }

    // The consent is on the notice and language on screen when Agrees was pressed.
    static onAgree(state, action, context) {
        const newState = state.clone();
        newState.decision = AGREE;
        newState.consent.publishedNoticeUuid = newState.document.notice.uuid;
        newState.consent.noticeLanguage = newState.document.language;
        if (_.isNil(newState.consent.consentDate)) newState.consent.consentDate = moment().startOf("day").toDate();
        newState.page = CONSENT_PAGE.signer;
        ConsentFormActions._applySigner(newState);
        ConsentFormActions._refresh(newState);
        if (_.isFunction(action.cb)) action.cb(newState);
        return newState;
    }

    static onUnder18(state, action) {
        const newState = state.clone();
        newState.under18 = action.value;
        if (action.value !== false) newState.disabilityGuardian = null;
        ConsentFormActions._applySigner(newState);
        return ConsentFormActions._refresh(newState);
    }

    static onDisabilityGuardian(state, action) {
        const newState = state.clone();
        newState.disabilityGuardian = action.value;
        ConsentFormActions._applySigner(newState);
        return ConsentFormActions._refresh(newState);
    }

    static _clearGuardian(consent) {
        GUARDIAN_FIELDS.forEach((field) => consent[field] = null);
        consent.reviewFlagged = false;
    }

    static _applySigner(state) {
        const result = signerFor({under18: state.under18, disabilityGuardian: state.disabilityGuardian}, state.options);
        state.blockedMessageKey = result.blocked || null;
        const signer = result.signer || null;
        state.consent.signer = signer;
        if (_.isNil(signer) || signer === SIGNER.self) {
            ConsentFormActions._clearGuardian(state.consent);
        } else if (signer !== SIGNER.guardianOfPersonWithDisability) {
            state.consent.guardianshipBasis = null;
            state.consent.reviewFlagged = false;
        }
        if (ConsentFormActions._showingSignerErrors(state)) ConsentFormActions._setSignerValidation(state);
    }

    static _showingSignerErrors(state) {
        return _.some(state.validationResults, (result) => !result.success && _.includes(SIGNER_KEYS, result.formIdentifier));
    }

    static _setSignerValidation(state) {
        validateSigner(state.consent).forEach((result) => state.handleValidationResult(result));
    }

    static onGuardianField(state, action) {
        if (!_.includes(GUARDIAN_FIELDS, action.field)) return state;
        const newState = state.clone();
        const value = _.isString(action.value) && _.isEmpty(action.value.trim()) ? null : action.value;
        newState.consent[action.field] = value;
        if (action.field === "guardianshipBasis") newState.consent.reviewFlagged = reviewFlaggedFor(value);
        if (action.field === "guardianIdentifiedBy" && value !== IDENTIFIED_BY.other) newState.consent.guardianIdentifiedByNote = null;
        if (ConsentFormActions._showingSignerErrors(newState)) ConsentFormActions._setSignerValidation(newState);
        return ConsentFormActions._refresh(newState);
    }

    // action.onComplete(state) runs when the questions are done, so the screen can open the next page.
    static onSignerNext(state, action) {
        const newState = state.clone();
        ConsentFormActions._setSignerValidation(newState);
        ConsentFormActions._refresh(newState);
        if (newState.signerComplete) {
            newState.page = newState.hasFormPages ? CONSENT_PAGE.form : CONSENT_PAGE.confirm;
            if (_.isFunction(action.onComplete)) action.onComplete(newState);
        }
        return newState;
    }

    // The organisation's form pages run through the shared wizard, so its rules and mandatory questions apply as on any form.
    // The step's own results are kept out of the wizard's way and put back afterwards. Next and Previous are pressed on a
    // form page, which stays mounted when the last page closes, so they set the page: the tick and date are not checked here.
    static onNext(state, action, context) {
        const newState = state.clone();
        newState.page = CONSENT_PAGE.form;
        const ownResults = _.remove(newState.validationResults, (result) => isConsentKey(result.formIdentifier));
        let completed = false;
        newState.handleNext({...action, completed: () => completed = true}, context);
        newState.validationResults.push(...ownResults);
        newState.formComplete = completed;
        if (completed) newState.page = CONSENT_PAGE.confirm;
        ConsentFormActions._refresh(newState);
        if (completed && _.isFunction(action.completed)) action.completed(newState);
        return newState;
    }

    static onPrevious(state, action, context) {
        const onForm = state.clone();
        onForm.page = CONSENT_PAGE.form;
        const newState = onForm.handlePrevious(action, context);
        newState.formComplete = false;
        return ConsentFormActions._refresh(newState);
    }

    static onConfirmTick(state, action) {
        const newState = state.clone();
        newState.consent.fieldWorkerConfirmed = action.value === true;
        return ConsentFormActions._refresh(newState);
    }

    static onConsentDate(state, action) {
        const newState = state.clone();
        newState.consent.consentDate = _.isNil(action.value) ? null : moment(action.value).startOf("day").toDate();
        newState.handleValidationResult(_.find(validateConfirmation(newState.consent, {notBefore: newState.notBefore}), (result) => result.formIdentifier === CONSENT_KEYS.consentDate));
        return ConsentFormActions._refresh(newState);
    }

    static onShowPage(state, action) {
        if (state.page === action.page) return state;
        const newState = state.clone();
        newState.page = action.page;
        return newState;
    }

    // action.onConfirmed(draft, state) gets the finished consent; nothing is handed over until every required part is done.
    static onConfirm(state, action) {
        const newState = state.clone();
        newState.page = CONSENT_PAGE.confirm;
        validateConfirmation(newState.consent, {notBefore: newState.notBefore}).forEach((result) => newState.handleValidationResult(result));
        newState.handleValidationResult(validateSignerAge(newState.individual, newState.consent, newState.options));
        ConsentFormActions._refresh(newState);
        if (newState.canContinue && _.isFunction(action.onConfirmed)) action.onConfirmed(newState.toDraft(), newState);
        return newState;
    }

    static _refresh(state) {
        const {askUnder18, askDisability} = questionsToAsk({under18: state.under18}, state.options || {});
        state.askUnder18 = askUnder18;
        state.askDisability = askDisability;
        state.signerComplete = state.decision === AGREE && _.isNil(state.blockedMessageKey) && allPass(validateSigner(state.consent));
        state.canContinue = state.signerComplete
            && (!state.hasFormPages || state.formComplete === true)
            && allPass(validateConfirmation(state.consent, {notBefore: state.notBefore}))
            && validateSignerAge(state.individual, state.consent, state.options).success;
        return state;
    }

    // Any change to an answer means the form has to be paged through again before Continue.
    static _formChanged(handler) {
        return (state, action, context) => {
            const newState = handler(state, action, context);
            newState.formComplete = false;
            return ConsentFormActions._refresh(newState);
        };
    }
}

ConsentFormActions.onToggleMultiSelectAnswer = ConsentFormActions._formChanged(ObservationsHolderActions.toggleMultiSelectAnswer);
ConsentFormActions.onToggleSingleSelectAnswer = ConsentFormActions._formChanged(ObservationsHolderActions.toggleSingleSelectAnswer);
ConsentFormActions.onPrimitiveValueChange = ConsentFormActions._formChanged(ObservationsHolderActions.onPrimitiveObsUpdateValue);
ConsentFormActions.onPrimitiveValueEndEditing = ConsentFormActions._formChanged(ObservationsHolderActions.onPrimitiveObsEndEditing);
ConsentFormActions.onDateDurationChange = ConsentFormActions._formChanged(ObservationsHolderActions.onDateDurationChange);
ConsentFormActions.onDurationChange = ConsentFormActions._formChanged(ObservationsHolderActions.onDurationChange);
ConsentFormActions.onPhoneNumberChange = ConsentFormActions._formChanged(ObservationsHolderActions.onPhoneNumberChange);
ConsentFormActions.onGroupQuestionChange = ConsentFormActions._formChanged(ObservationsHolderActions.onGroupQuestionChange);
ConsentFormActions.onRepeatableGroupQuestionChange = ConsentFormActions._formChanged(ObservationsHolderActions.onRepeatableGroupQuestionChange);

const ActionPrefix = "ConsentForm";

const ConsentFormActionNames = {
    ON_LOAD: `${ActionPrefix}.ON_LOAD`,
    ON_LANGUAGE_CHANGE: `${ActionPrefix}.ON_LANGUAGE_CHANGE`,
    ON_AGREE: `${ActionPrefix}.ON_AGREE`,
    ON_UNDER_18: `${ActionPrefix}.ON_UNDER_18`,
    ON_DISABILITY_GUARDIAN: `${ActionPrefix}.ON_DISABILITY_GUARDIAN`,
    ON_GUARDIAN_FIELD: `${ActionPrefix}.ON_GUARDIAN_FIELD`,
    ON_SIGNER_NEXT: `${ActionPrefix}.ON_SIGNER_NEXT`,
    ON_NEXT: `${ActionPrefix}.ON_NEXT`,
    ON_PREVIOUS: `${ActionPrefix}.ON_PREVIOUS`,
    ON_CONFIRM_TICK: `${ActionPrefix}.ON_CONFIRM_TICK`,
    ON_CONSENT_DATE: `${ActionPrefix}.ON_CONSENT_DATE`,
    ON_SHOW_PAGE: `${ActionPrefix}.ON_SHOW_PAGE`,
    ON_CONFIRM: `${ActionPrefix}.ON_CONFIRM`,
    TOGGLE_MULTISELECT_ANSWER: `${ActionPrefix}.TOGGLE_MULTISELECT_ANSWER`,
    TOGGLE_SINGLESELECT_ANSWER: `${ActionPrefix}.TOGGLE_SINGLESELECT_ANSWER`,
    PRIMITIVE_VALUE_CHANGE: `${ActionPrefix}.PRIMITIVE_VALUE_CHANGE`,
    PRIMITIVE_VALUE_END_EDITING: `${ActionPrefix}.PRIMITIVE_VALUE_END_EDITING`,
    DATE_DURATION_CHANGE: `${ActionPrefix}.DATE_DURATION_CHANGE`,
    DURATION_CHANGE: `${ActionPrefix}.DURATION_CHANGE`,
    PHONE_NUMBER_CHANGE: `${ActionPrefix}.PHONE_NUMBER_CHANGE`,
    // PhoneNumberFormElement dispatches these as it mounts; both must exist for a form with a phone question to open.
    ON_SUCCESS_OTP_VERIFICATION: `${ActionPrefix}.ON_SUCCESS_OTP_VERIFICATION`,
    ON_SKIP_VERIFICATION: `${ActionPrefix}.ON_SKIP_VERIFICATION`,
    GROUP_QUESTION_VALUE_CHANGE: `${ActionPrefix}.GROUP_QUESTION_VALUE_CHANGE`,
    REPEATABLE_GROUP_QUESTION_VALUE_CHANGE: `${ActionPrefix}.REPEATABLE_GROUP_QUESTION_VALUE_CHANGE`,
};

const ConsentFormActionMap = new Map([
    [ConsentFormActionNames.ON_LOAD, ConsentFormActions.onLoad],
    [ConsentFormActionNames.ON_LANGUAGE_CHANGE, ConsentFormActions.onLanguageChange],
    [ConsentFormActionNames.ON_AGREE, ConsentFormActions.onAgree],
    [ConsentFormActionNames.ON_UNDER_18, ConsentFormActions.onUnder18],
    [ConsentFormActionNames.ON_DISABILITY_GUARDIAN, ConsentFormActions.onDisabilityGuardian],
    [ConsentFormActionNames.ON_GUARDIAN_FIELD, ConsentFormActions.onGuardianField],
    [ConsentFormActionNames.ON_SIGNER_NEXT, ConsentFormActions.onSignerNext],
    [ConsentFormActionNames.ON_NEXT, ConsentFormActions.onNext],
    [ConsentFormActionNames.ON_PREVIOUS, ConsentFormActions.onPrevious],
    [ConsentFormActionNames.ON_CONFIRM_TICK, ConsentFormActions.onConfirmTick],
    [ConsentFormActionNames.ON_CONSENT_DATE, ConsentFormActions.onConsentDate],
    [ConsentFormActionNames.ON_SHOW_PAGE, ConsentFormActions.onShowPage],
    [ConsentFormActionNames.ON_CONFIRM, ConsentFormActions.onConfirm],
    [ConsentFormActionNames.TOGGLE_MULTISELECT_ANSWER, ConsentFormActions.onToggleMultiSelectAnswer],
    [ConsentFormActionNames.TOGGLE_SINGLESELECT_ANSWER, ConsentFormActions.onToggleSingleSelectAnswer],
    [ConsentFormActionNames.PRIMITIVE_VALUE_CHANGE, ConsentFormActions.onPrimitiveValueChange],
    [ConsentFormActionNames.PRIMITIVE_VALUE_END_EDITING, ConsentFormActions.onPrimitiveValueEndEditing],
    [ConsentFormActionNames.DATE_DURATION_CHANGE, ConsentFormActions.onDateDurationChange],
    [ConsentFormActionNames.DURATION_CHANGE, ConsentFormActions.onDurationChange],
    [ConsentFormActionNames.PHONE_NUMBER_CHANGE, ConsentFormActions.onPhoneNumberChange],
    [ConsentFormActionNames.ON_SUCCESS_OTP_VERIFICATION, PhoneNumberVerificationActions.onSuccessVerification],
    [ConsentFormActionNames.ON_SKIP_VERIFICATION, PhoneNumberVerificationActions.onSkipVerification],
    [ConsentFormActionNames.GROUP_QUESTION_VALUE_CHANGE, ConsentFormActions.onGroupQuestionChange],
    [ConsentFormActionNames.REPEATABLE_GROUP_QUESTION_VALUE_CHANGE, ConsentFormActions.onRepeatableGroupQuestionChange],
]);

export {ConsentFormActions, ConsentFormActionNames, ConsentFormActionMap};
