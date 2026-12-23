import _ from "lodash";
import ContextAction from "../viewmodel/ContextAction";
import {bannerFor} from "./ConsentStatusStyle";
import {openCaptureConsent} from "./ConsentStepNavigation";

const versionLabelFor = (view) => (uuid) => {
    const notice = view.context.getService("publishedConsentNoticeService").findByUuid(uuid);
    return _.isNil(notice) ? null : notice.versionLabel;
};

// The actions on the Consent section's title (#2286). Capture consent shows only when #2278 says it may.
// Withdraw consent (#2287) adds its entry to this list.
export function consentActions(view, individual) {
    const actions = [];
    if (view.context.getService("consentService").canCaptureConsent(individual)) {
        actions.push(new ContextAction("consentCapture", () => openCaptureConsent(view, individual)));
    }
    return actions;
}

// What the profile tab hands the Consent section and the banner, worked out each time it draws (never stored).
export function consentProfileProps(view, individual) {
    const consentService = view.context.getService("consentService");
    const statusResult = consentService.statusFor(individual);
    const labelFor = versionLabelFor(view);
    return {
        statusResult,
        banner: bannerFor(statusResult, individual, view.I18n, {versionLabelFor: labelFor}),
        section: {
            statusResult,
            history: consentService.historyFor(individual),
            form: view.context.getService("FormMappingService").findConsentForm(individual.subjectType),
            isSynced: (record) => consentService.isSynced(record),
            versionLabelFor: labelFor,
            contextActions: consentActions(view, individual),
        },
    };
}
