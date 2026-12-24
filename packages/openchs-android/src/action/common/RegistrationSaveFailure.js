import _ from "lodash";
import MessageService from "../../service/MessageService";
import {AlertMessage} from "../../views/common/AlertMessage";
import ErrorUtil from "../../framework/errorHandling/ErrorUtil";

const RELATION_PROBLEMS = ["relativeHasNoGender", "relationNotSetUp", "relationSetUpMoreThanOnce"];
const REASONS = [
    [/disk is full|SQLITE_FULL|No space left/i, "storageFull"],
    [/constraint failed/i, "constraintFailed"],
    [/are mandatory for/, "mandatoryValueMissing"],
    [/already in a write transaction/, "alreadyInTransaction"],
];

// An error message can carry a person's details, so the report has only a reason from this list and the lines of code.
function createReport(error) {
    const message = _.toString(error.message);
    const known = _.find(REASONS, ([pattern]) => pattern.test(message));
    const report = new Error(_.includes(RELATION_PROBLEMS, message) ? message : _.get(known, 1, "other"));
    report.name = "RegistrationSaveFailed";
    const stack = _.toString(error.stack);
    const messageEnd = stack.indexOf(message) + message.length;
    report.stack = `${report.name}: ${report.message}${stack.includes(message) ? stack.substring(messageEnd) : ""}`;
    return report;
}

// The registration and its group membership are saved together; when that fails nothing is kept and the user is told why.
export function reportRegistrationSaveFailure(error, context) {
    ErrorUtil.notifyBugsnag(createReport(error), "RegistrationSaveFailure").catch(_.noop);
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
