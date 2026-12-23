import _ from "lodash";
import TypedTransition from "../../framework/routing/TypedTransition";
import PersonRegisterView from "../individual/PersonRegisterView";
import SubjectRegisterView from "../subject/SubjectRegisterView";
import {AvniAlert} from "../common/AvniAlert";
import {CONSENT_MODE} from "../../state/ConsentFormState";
import {CONSENT_PATHS, CONSENT_SCREENS, consentScreen, SET_REGISTRATION_CONSENT_DRAFT} from "./ConsentPaths";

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

// "Exit data capture?" before leaving, from Does not agree, header back and hardware back alike.
export function confirmLeaveConsentStep(view) {
    AvniAlert(view.I18n.t("consentExitTitle"), view.I18n.t("consentExitMessage"), () => leaveConsentStep(view), view.I18n, true);
}

// The consent screens are replaced by the register view in one move, so no later resetStack leaves them behind.
export function handOffToRegistration(view, {subjectType, registerParams, consentDraft}) {
    const target = subjectType.isPerson() ? PersonRegisterView : SubjectRegisterView;
    TypedTransition.from(view).resetStack(CONSENT_SCREENS, [
        TypedTransition.createRoute(target, {...registerParams, consentDraft}),
    ]);
}

// Change consent: the registration takes the new draft, files only the old draft had are deleted, and the consent
// screens close over the registration, which kept everything entered.
export function finishConsentChange(view, consentDraft) {
    const original = _.get(view.state, "originalDraft.observations", []);
    view.context.getService("consentService").discardUnsavedEvidence(original, consentDraft.observations);
    view.dispatchAction(SET_REGISTRATION_CONSENT_DRAFT, {consentDraft});
    TypedTransition.from(view).resetStack(CONSENT_SCREENS);
}

export function changeConsentRoute(subjectType, individual, consentDraft) {
    return TypedTransition.createRoute(consentScreen("signer"), {mode: CONSENT_MODE.change, subjectType, individual, consentDraft}, true);
}

export function openConsentChange(view, {subjectType, individual, consentDraft}) {
    const route = changeConsentRoute(subjectType, individual, consentDraft);
    TypedTransition.from(view).with(route.queryParams).to(consentScreen("signer"), true);
}
