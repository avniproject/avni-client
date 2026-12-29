import {firebaseEvents, logEvent} from "../../utility/Analytics";
import CustomConfirmDialog from "./CustomConfirmDialog";
import AppFlavour from "../../utility/AppFlavour";

// `eventContext` (e.g. {screen}) goes on abort_form; `onNoPress` lets a screen that blocks a second tap unblock on No.
export const AvniAlert = (title, message, onYesPress, I18n, skipEvent, onNoPress, eventContext) => {
    CustomConfirmDialog.show({
        title,
        message,
        yesLabel: I18n.t('yes'),
        noLabel: I18n.t('no'),
        onYes: () => {
            if (!skipEvent) {
                logEvent(firebaseEvents.ABORT_FORM, eventContext);
            }
            onYesPress();
        },
        onNo: () => {
            if (onNoPress) onNoPress();
        }
    });
};

// PE-290: the TANUH app asks before deleting a draft visit or registration. Every other app keeps the
// one-tap delete.
export const confirmDraftDelete = (I18n, onDelete) => AppFlavour.isTanuh()
    ? AvniAlert(I18n.t('deleteDraftConfirmationTitle'), I18n.t('deleteDraftConfirmationMessage'), onDelete, I18n, true)
    : onDelete();
