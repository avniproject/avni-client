import {Alert} from "react-native";
import {firebaseEvents, logEvent} from "../../utility/Analytics";
import AppFlavour from "../../utility/AppFlavour";

// `onNoPress` is optional: a screen that blocks a second tap while asking uses it to unblock on No.
export const AvniAlert = (title, message, onYesPress, I18n, skipEvent, onNoPress) => {
    Alert.alert(title, message, [
        {
            text: I18n.t('yes'), onPress: () => {
                if (!skipEvent) {
                    logEvent(firebaseEvents.ABORT_FORM);
                }
                onYesPress();
            }
        },
        {
            text: I18n.t('no'), onPress: () => {
                if (onNoPress) onNoPress();
            },
            style: 'cancel'
        }
    ])
};

// PE-290: the TANUH app asks before deleting a draft visit or registration. Every other app keeps the
// one-tap delete.
export const confirmDraftDelete = (I18n, onDelete) => AppFlavour.isTanuh()
    ? AvniAlert(I18n.t('deleteDraftConfirmationTitle'), I18n.t('deleteDraftConfirmationMessage'), onDelete, I18n, true)
    : onDelete();
