import _ from "lodash";
import {ConsentStatus} from "openchs-models";
import Colors from "../primitives/Colors";
import General from "../../utility/General";

const {statuses} = ConsentStatus;

const GIVEN = Object.freeze({labelKey: "consentGiven", colour: Colors.ConsentGiven, icon: "check-circle", pending: false});
const PENDING = Object.freeze({labelKey: "consentPending", colour: Colors.ConsentPending, icon: "alert-circle", pending: true});
const WITHDRAWN = Object.freeze({labelKey: "consentWithdrawn", colour: Colors.ConsentWithdrawn, icon: "cancel", pending: false});

const STYLES = {
    [statuses.Given]: GIVEN,
    [statuses.Outdated]: PENDING,
    [statuses.RegisteredBeforeConsent]: PENDING,
    [statuses.Missing]: PENDING,
    [statuses.Withdrawn]: WITHDRAWN,
};

// How a consent status looks on the profile (#2286): a label, a MaterialCommunityIcons icon and a colour, always
// together, so no one has to tell a status by colour alone. Null when consent is off for the subject type.
export function styleFor(status) {
    const style = STYLES[status];
    return _.isNil(style) ? null : {...style};
}

// The message under a withdrawn person's banner. #2288 shows the same sentence when it refuses a new form or an edit.
export const WITHDRAWN_MESSAGE_KEY = "consentBannerWithdrawn";

// The reason a person's consent is pending or withdrawn, filled in, or null when there is nothing to say.
// versionLabelFor(noticeUuid) names a notice, or returns nothing when the notice is no longer on the phone.
export function bannerFor({status, current}, individual, I18n, {versionLabelFor}) {
    const name = individual.nameString;
    switch (status) {
        case statuses.Outdated: {
            const version = versionLabelFor(current.publishedNoticeUuid) || I18n.t("consentUnknownVersion");
            return I18n.t("consentBannerOutdated", {name, version, date: General.toDisplayDate(current.consentDate)});
        }
        case statuses.RegisteredBeforeConsent:
            return I18n.t("consentBannerRegisteredBefore", {name});
        case statuses.Missing:
            return I18n.t("consentBannerMissing", {name});
        case statuses.Withdrawn:
            return I18n.t(WITHDRAWN_MESSAGE_KEY, {date: General.toDisplayDate(current.withdrawalDate), name});
        default:
            return null;
    }
}
