import _ from "lodash";
import MessageService from "../../service/MessageService";
import {AlertMessage} from "../../views/common/AlertMessage";

// The registration and its group membership are saved together; when that fails nothing is kept and the user is told why.
export function reportRegistrationSaveFailure(error, context) {
    if (error.userAlerted) return;
    const I18n = context.get(MessageService).getI18n();
    AlertMessage(I18n.t('notSavedTitle'), I18n.t('registrationSaveFailed', {reason: error.message}));
}

// Saving changes the form's subject in place, which a rollback does not undo: answers become JSON strings, and the
// pending approval status points at a record that no longer exists. Returns a function that puts both back for a retry.
export function rememberForRetry(subject) {
    const answers = _.map(subject.observations, (observation) => ({observation, value: observation.valueJSON}));
    const approvalStatuses = _.map(subject.approvalStatuses, _.identity);
    const latestApprovalStatus = subject.latestEntityApprovalStatus;
    return () => {
        answers.forEach(({observation, value}) => observation.valueJSON = value);
        subject.approvalStatuses = approvalStatuses;
        subject.setLatestEntityApprovalStatus(latestApprovalStatus);
    };
}
