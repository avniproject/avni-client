import _ from "lodash";
import {ConsentStatus} from "openchs-models";
import ContextAction from "../viewmodel/ContextAction";
import {bannerFor} from "./ConsentStatusStyle";
import {openCaptureConsent, openWithdrawal} from "./ConsentStepNavigation";

const NOTHING_READ = Object.freeze({statusResult: {status: ConsentStatus.statuses.NotApplicable, current: null}, banner: null, section: null});

// The actions on the Consent section's title (#2286). Capture consent and Withdraw consent (#2287) each show only when
// #2278 says they may, as the dashboard read it, and Withdraw never where consent is off.
export function consentActions(view, individual, consent) {
    const actions = [];
    if (_.get(consent, "canCapture") === true) {
        actions.push(new ContextAction("consentCapture", () => openCaptureConsent(view, individual)));
    }
    const consentOn = _.get(consent, "statusResult.status") !== ConsentStatus.statuses.NotApplicable;
    if (consentOn && _.get(consent, "canWithdraw") === true) {
        actions.push(new ContextAction("consentWithdraw", () => openWithdrawal(view, individual)));
    }
    return actions;
}

// What the profile tab hands the Consent section and the banner. `consent` is what the dashboard read on load, focus
// or the end of a sync (ConsentService.profileFor); drawing reads nothing. Nothing is shown until it has been read.
// A voided person gets no banner and no Capture consent.
export function consentProfileProps(view, individual, consent) {
    if (_.isNil(consent)) return NOTHING_READ;
    const {statusResult, history, form, versionLabels, syncedUUIDs} = consent;
    const versionLabelFor = (uuid) => _.get(versionLabels, uuid, null);
    const voided = consent.voided === true || _.get(individual, "voided") === true;
    return {
        statusResult,
        banner: voided ? null : bannerFor(statusResult, individual, view.I18n, {versionLabelFor}),
        section: {
            statusResult,
            history,
            form,
            isSynced: (record) => _.includes(syncedUUIDs, record.uuid),
            versionLabelFor,
            contextActions: voided ? [] : consentActions(view, individual, consent),
        },
    };
}
