import _ from "lodash";
import TypedTransition from "../../framework/routing/TypedTransition";
import PersonRegisterView from "../individual/PersonRegisterView";
import SubjectRegisterView from "../subject/SubjectRegisterView";
import {AvniAlert} from "../common/AvniAlert";
import {CONSENT_MODE} from "../../state/ConsentFormState";
import {CONSENT_PATHS, CONSENT_SCREENS, consentScreen, SET_REGISTRATION_CONSENT_DRAFT, SUBJECT_DASHBOARD, WITHDRAWAL_PATH, WITHDRAWAL_SCREEN} from "./ConsentPaths";
import {CONSENT_NOTICE_NOT_SYNCED} from "../../service/consent/RegistrationGate";
import {ENGLISH} from "../../utility/NoticeLanguage";
import {styleFor} from "./ConsentStatusStyle";
import {Names as SubjectDashboardActions} from "../../action/program/SubjectDashboardViewActions";
import General from "../../utility/General";

// How the consent step (#2285) is entered, left and handed over. The screens are named by path (ConsentPaths), so the
// navigation does not import the screens (they import it).
export {CONSENT_PATHS, CONSENT_SCREENS, consentScreen, SET_REGISTRATION_CONSENT_DRAFT};

// The route that opens the step for a new registration, or null when the subject type does not need consent.
// Called only after the registration gate (allowsNewRegistration) has let the registration through.
export function consentStepRoute(context, subjectType, registerParams) {
    if (_.isNil(subjectType) || !context.getService("consentService").isConsentRequired(subjectType)) return null;
    return TypedTransition.createRoute(consentScreen("notice"), {
        mode: CONSENT_MODE.registration,
        subjectTypeUUID: subjectType.uuid,
        registerParams,
    }, true);
}

export function openConsentStep(source, route) {
    TypedTransition.from(source).with(route.queryParams).to(consentScreen("notice"), true);
}

export function openConsentPage(view, page) {
    TypedTransition.from(view).with({}).to(consentScreen(page), true);
}

// The step's files go, then its screens. Changing a consent from the registration keeps the files the registration's
// draft still points at, and goes back to the registration rather than ending it.
export function leaveConsentStep(view) {
    const state = view.state || {};
    const keep = state.mode === CONSENT_MODE.change ? _.get(state, "originalDraft.observations", []) : [];
    const observations = _.get(state, "consent.observations", []);
    view.context.getService("consentService").discardUnsavedEvidence(observations, keep);
    TypedTransition.from(view).resetStack(CONSENT_SCREENS);
}

// "Exit data capture?" before leaving, from Does not agree, header back and hardware back alike. Leaving a change of
// consent goes back to the registration, which keeps everything and the consent it had, and the question says so.
export function confirmLeaveConsentStep(view) {
    const changing = _.get(view, "state.mode") === CONSENT_MODE.change;
    const [title, message] = changing ? ["consentChangeExitTitle", "consentChangeExitMessage"] : ["consentExitTitle", "consentExitMessage"];
    AvniAlert(view.I18n.t(title), view.I18n.t(message), () => leaveConsentStep(view), view.I18n, true);
}

// The consent screens are replaced by the register view in one move, so no later resetStack leaves them behind.
export function handOffToRegistration(view, {subjectType, registerParams, consentDraft}) {
    const target = subjectType.isPerson() ? PersonRegisterView : SubjectRegisterView;
    TypedTransition.from(view).resetStack(CONSENT_SCREENS, [
        TypedTransition.createRoute(target, {...registerParams, consentDraft}),
    ]);
}

// Change consent: the registration (and its saved draft, if any) takes the new draft first; then files only the old
// draft had are deleted, and the consent screens close over the registration, which kept everything entered.
export function finishConsentChange(view, consentDraft) {
    const original = _.get(view.state, "originalDraft.observations", []);
    view.dispatchAction(SET_REGISTRATION_CONSENT_DRAFT, {consentDraft});
    view.context.getService("consentService").discardUnsavedEvidence(original, consentDraft.observations);
    TypedTransition.from(view).resetStack(CONSENT_SCREENS);
}

export function changeConsentRoute(subjectType, individual, consentDraft) {
    return TypedTransition.createRoute(consentScreen("signer"), {mode: CONSENT_MODE.change, subjectType, individual, consentDraft}, true);
}

export function openConsentChange(view, {subjectType, individual, consentDraft}) {
    const route = changeConsentRoute(subjectType, individual, consentDraft);
    TypedTransition.from(view).with(route.queryParams).to(consentScreen("signer"), true);
}

// Capture consent from a person's profile (#2286): the same pages as registration, on the live notice.
export function captureConsentRoute(individual) {
    return TypedTransition.createRoute(consentScreen("notice"), {mode: CONSENT_MODE.profile, individualUUID: individual.uuid}, true);
}

// The live notice must be on the phone with English text, as for a registration; otherwise the user is asked to sync.
export function openCaptureConsent(view, individual) {
    const noticeService = view.context.getService("publishedConsentNoticeService");
    const document = noticeService.documentFor(noticeService.getLive(individual.subjectType), ENGLISH);
    if (_.isNil(document)) return view.handleError({syncRequiredError: CONSENT_NOTICE_NOT_SYNCED});
    openConsentStep(view, captureConsentRoute(individual));
}

// Withdraw consent from the profile (#2287). Never asks for a sync: the screen works with no notice on the phone.
export function openWithdrawal(view, individual) {
    TypedTransition.from(view).with({individualUUID: individual.uuid}).to(WITHDRAWAL_SCREEN, true);
}

// The profile tab with its Consent section open, on the dashboard already showing.
export function openConsentSection(view) {
    view.dispatchAction(SubjectDashboardActions.ON_CONSENT_CLICK);
}

// The header's Consent button: a pending person goes to Capture consent when this user may record it. Anyone else,
// and a person whose consent is given or withdrawn, gets the Consent section. `consent` is what the dashboard read
// (ConsentService.profileFor), so a tap reads nothing again.
export function onConsentStatusPress(view, individual, consent) {
    const style = styleFor(_.get(consent, "statusResult.status"));
    if (_.isNil(style)) return;
    if (style.pending && consent.canCapture === true) return openCaptureConsent(view, individual);
    openConsentSection(view);
}

// After a captured consent or a withdrawal (#2287) is saved: the consent screens and the dashboard under them close, and
// the person's dashboard opens afresh, so the header and the section show the new status and back never lands on the
// old one. Only the dashboard directly under the step is replaced; a household dashboard further down stays where it
// was (TypedTransition.resetStack would drop it too).
// The new dashboard keeps the replaced one's back action and enrolment, so back goes where it went before.
export function returnToProfile(view, individualUUID, messageKey = "consentSavedMsg") {
    const navigator = view.context.navigator();
    const consentPaths = [...Object.values(CONSENT_PATHS), WITHDRAWAL_PATH];
    const kept = _.reject(navigator.getCurrentRoutes(), (route) => _.includes(consentPaths, route.path));
    const replaced = !_.isEmpty(kept) && _.last(kept).path === SUBJECT_DASHBOARD.path() ? kept.pop() : null;
    const carried = _.pickBy(_.pick(_.get(replaced, "queryParams", {}), ["backFunction", "enrolmentUUID"]), (value) => !_.isNil(value));
    navigator.immediatelyResetRouteStack([...kept, TypedTransition.createRoute(SUBJECT_DASHBOARD, {
        ...carried,
        individualUUID,
        tab: 1,
        message: view.I18n.t(messageKey),
        openConsent: true,
    }, true)]);
}

// Capture consent ends without saving: the step's files are deleted, its screens close, and the user is told why.
function leaveCaptureUnsaved(view, messageKey) {
    leaveConsentStep(view);
    view.showError(view.I18n.t(messageKey));
}

// Capture consent's last step: "Save this consent?", then the consent is saved at once and the profile reopens.
// No saves nothing and leaves the page as it was. Yes first checks that a sync during the step changed nothing that
// matters; a save that fails writes nothing (it is one write). Either way the step ends with nothing saved.
export function confirmCapturedConsent(view, consentDraft, {individual}) {
    AvniAlert(view.I18n.t("consentSaveConsentTitle"), view.I18n.t("consentSaveConsentMessage"), () => {
        const consentService = view.context.getService("consentService");
        if (!consentService.captureStillAllowed(individual, consentDraft)) return leaveCaptureUnsaved(view, "consentChangedDuringCapture");
        try {
            consentService.saveConsent(individual, consentDraft);
        } catch (e) {
            General.logError("ConsentStepNavigation", e);
            return leaveCaptureUnsaved(view, "consentSaveFailed");
        }
        returnToProfile(view, individual.uuid);
    }, view.I18n, true);
}
