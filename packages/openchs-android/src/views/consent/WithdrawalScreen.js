import _ from "lodash";
import {ConsentStatus, Individual} from "openchs-models";
import UserInfoService from "../../service/UserInfoService";
import {AvniAlert} from "../common/AvniAlert";
import General from "../../utility/General";

// The withdrawal screen's logic (#2287), kept apart from the screen so it is tested without drawing it.
export const WITHDRAWAL_KEYS = Object.freeze({
    title: "consentWithdraw",
    noNotice: "consentWithdrawalWillBeRecorded",
    confirmTitle: "consentWithdrawConfirmTitle",
    confirmMessage: "consentWithdrawConfirmMessage",
    button: "consentWithdrawButton",
    saved: "consentWithdrawnSavedMsg",
    saveFailed: "consentWithdrawSaveFailed",
    changed: "consentChangedDuringWithdrawal",
});

// The newest notice on the phone for the person's subject type, live or not, in the notice language rule. Null when
// the phone has none or its text cannot be read: the screen then says the withdrawal will be recorded, and never
// asks for a sync.
export function withdrawalDocument(getService, individual, chosenLocale = null) {
    try {
        const appLocale = _.get(getService(UserInfoService).getUserSettings(), "locale");
        return getService("publishedConsentNoticeService").withdrawalDocumentFor(individual.subjectType, appLocale, chosenLocale);
    } catch (e) {
        General.logError("WithdrawalScreen", e);
        return null;
    }
}

// Withdraw pressed: one question stating the effect, then one save. `guard` belongs to the screen and outlives each
// press: while a question is open a second press asks nothing, and while saving a second Yes saves nothing. No, or
// a save that fails, frees it so the worker can try again. Returns whether the question was asked.
// The person is read afresh before saving: a sync while the screen was open may have brought a withdrawal.
export function confirmWithdrawal({individual, document, getService, I18n, guard, onSaved, onFailed, alert = AvniAlert, now = () => new Date()}) {
    if (guard.asking || guard.saving) return false;
    guard.asking = true;
    const release = () => {
        guard.asking = false;
        guard.saving = false;
    };
    const onYes = () => {
        if (guard.saving) return;
        guard.saving = true;
        const consentService = getService("consentService");
        let saved;
        try {
            const person = consentService.findByUUID(individual.uuid, Individual.schema.name);
            if (_.isNil(person) || !consentService.canWithdraw(person) || consentService.statusFor(person).status === ConsentStatus.statuses.NotApplicable) {
                release();
                return onFailed(WITHDRAWAL_KEYS.changed);
            }
            const when = now();
            const withdrawal = consentService.buildWithdrawal(person, consentService.withdrawalFieldsFor(person, when), document, when);
            saved = consentService.saveWithdrawal(person, withdrawal);
        } catch (e) {
            General.logError("WithdrawalScreen", e);
            release();
            return onFailed(WITHDRAWAL_KEYS.saveFailed);
        }
        try {
            onSaved(saved);
        } catch (e) {
            General.logError("WithdrawalScreen", e);
            release();
        }
    };
    alert(I18n.t(WITHDRAWAL_KEYS.confirmTitle), I18n.t(WITHDRAWAL_KEYS.confirmMessage, {name: individual.nameString}), onYes, I18n, true, release);
    return true;
}
