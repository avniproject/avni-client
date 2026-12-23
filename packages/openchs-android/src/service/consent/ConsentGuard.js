import _ from "lodash";
import {ToastAndroid} from "react-native";
import {ConsentStatus} from "openchs-models";
import {bannerFor} from "../../views/consent/ConsentStatusStyle";

// After a withdrawal the phone records nothing new for the person (#2288): no new form, no edit, no enrolment. Viewing,
// Capture consent and deleting a draft are never asked here. The refusal is the withdrawn banner's own sentence
// (#2286), filled in, so the banner and the refusal can never say different things.

const INDIVIDUAL = "Individual";

// The person behind a record, read from its fields rather than its class: a copy from a list or a SQLite read may
// not be the model class. A checklist item, a programme visit, an enrolment or a visit; else the record itself.
export function subjectOf(record) {
    if (_.isNil(record)) return null;
    const viaChecklist = _.get(record, "checklist.programEnrolment.individual");
    if (!_.isNil(viaChecklist)) return viaChecklist;
    const viaEnrolment = _.get(record, "programEnrolment.individual");
    if (!_.isNil(viaEnrolment)) return viaEnrolment;
    if (!_.isNil(record.individual)) return record.individual;
    return record;
}

// The filled-in refusal for the person behind `record`, or null when data entry is open. The person is read again by
// uuid: a list row or a dashboard copy can be stale on SQLite. A person not yet saved on the phone is open.
// True only when the subject type's settings can be read and consent is not required. Settings that cannot be read are
// not "off": the full check runs. The subject type does not change on withdrawal, so the passed-in copy is enough.
function consentIsOff(subject) {
    const subjectType = subject.subjectType;
    if (_.isNil(subjectType) || !_.isFunction(subjectType.getSettings)) return false;
    try {
        return _.get(subjectType.getSettings(), "consentRequired") !== true;
    } catch (e) {
        return false;
    }
}

export function dataEntryRefusal(record, getService) {
    const subject = subjectOf(record);
    if (_.isNil(subject) || _.isNil(subject.uuid)) return null;
    if (consentIsOff(subject)) return null;
    const consentService = getService("consentService");
    const person = consentService.findByUUID(subject.uuid, INDIVIDUAL);
    if (_.isNil(person)) return null;
    const statusResult = consentService.statusFor(person);
    if (statusResult.status !== ConsentStatus.statuses.Withdrawn) return null;
    const I18n = getService("messageService").getI18n();
    return bannerFor(statusResult, person, I18n, {versionLabelFor: () => null});
}

export function allowsDataEntry(record, getService) {
    const message = dataEntryRefusal(record, getService);
    return _.isNil(message) ? {allowed: true} : {allowed: false, message};
}

// True when the person withdrew: the refusal is shown as a long toast and the caller must stop.
export function refuseIfWithdrawn(record, getService) {
    const message = dataEntryRefusal(record, getService);
    if (_.isNil(message)) return false;
    ToastAndroid.show(message, ToastAndroid.LONG);
    return true;
}
