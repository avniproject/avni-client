import UserInfoService from "../../service/UserInfoService";
import ProgramService from "../../service/program/ProgramService";
import IndividualService from "../../service/IndividualService";
import _ from 'lodash';
import PrivilegeService from "../../service/PrivilegeService";
import ConsentService from "../../service/consent/ConsentService";
import {SyncTelemetryActionNames} from "../SyncTelemetryActions";
import General from "../../utility/General";

export default class SubjectDashboardViewActions {
    static getInitialState() {
        return {
            individualProfile: false,
            program: false,
            history: false,
            messageDisplayed: true,
        };
    }

    static reset(state) {
        return {
            ...state,
            individualProfile: false,
            program: false,
            history: false,
        }
    }

    static onLoad(state, action, context) {
        const {enrolmentUUID, individualUUID, backFunction, tab, messageDisplayed, openConsent} = action;
        const newState = SubjectDashboardViewActions.reset(state);
        const hideEnrol = context.get(UserInfoService).getUserSettings().hideEnrol;
        const programsAvailable = context.get(ProgramService).programsAvailable;
        const individual = context.get(IndividualService).findByUUID(individualUUID);
        const privilegeService = context.get(PrivilegeService);
        const displayProgramTab = privilegeService.displayProgramTab(individual.subjectType);
        const hasAnyGeneralEncounters = privilegeService.hasAnyGeneralEncounters(individual.subjectType);
        const displayGeneralTab = displayProgramTab && hasAnyGeneralEncounters;
        const displayGeneralInfoInProfileTab = hasAnyGeneralEncounters && !displayGeneralTab;
        const tabName = SubjectDashboardViewActions.getTabByNumber(tab, displayProgramTab, displayGeneralTab);
        return {
            ...newState,
            ...tabName,
            hideEnrol,
            programsAvailable,
            individual,
            enrolmentUUID,
            individualUUID,
            backFunction,
            messageDisplayed: !!_.isNil(messageDisplayed),
            displayProgramTab,
            displayGeneralTab,
            displayGeneralInfoInProfileTab,
            consentOpenRequest: openConsent === true ? 1 : null,
            consent: SubjectDashboardViewActions._readConsent(context, individual, null),
        };
    }

    // The person's consent, read again when the dashboard regains focus or a sync ends (#2286), so the header button,
    // the banner, the section and Capture consent never stay as they were before a sync brought in a consent or a
    // withdrawal. A focus names its person; one for another dashboard, or before any has loaded, changes nothing.
    static refreshConsent(state, action, context) {
        const individualUUID = state.individualUUID;
        if (_.isNil(individualUUID)) return state;
        if (!_.isNil(action.individualUUID) && action.individualUUID !== individualUUID) return state;
        const consent = SubjectDashboardViewActions._readConsent(context, {uuid: individualUUID}, state.consent);
        return consent === state.consent ? state : {...state, consent};
    }

    // A read that fails keeps what was there, rather than breaking the dashboard or the sync that asked for it.
    static _readConsent(context, individual, fallback) {
        try {
            return context.get(ConsentService).profileFor(individual);
        } catch (e) {
            General.logWarn("SubjectDashboardViewActions", `Could not read the consent of ${individual.uuid}: ${e.message}`);
            return fallback;
        }
    }

    static getTabByNumber(tab, displayProgramTab, displayGeneralTab) {
        switch (tab) {
            case 1 :
                return {individualProfile: true};
            case 2 :
                return SubjectDashboardViewActions.checkForEmptyProgramOrEncounter({program: true}, displayProgramTab, displayGeneralTab);
            case 3 :
                return SubjectDashboardViewActions.checkForEmptyProgramOrEncounter({history: true}, displayProgramTab, displayGeneralTab);
            default:
                return SubjectDashboardViewActions.checkForEmptyProgramOrEncounter({program: true}, displayProgramTab, displayGeneralTab);
        }
    }

    static checkForEmptyProgramOrEncounter(defaultValue, displayProgramTab, displayGeneralTab) {
        if (!displayProgramTab && !displayGeneralTab) {
            return {individualProfile: true}
        } else if (!displayGeneralTab) {
            return {program: true}
        } else if (!displayProgramTab) {
            return {history: true}
        } else return defaultValue
    }

    static onProfileClick(state) {
        const newState = SubjectDashboardViewActions.reset(state);
        return {
            ...newState,
            individualProfile: true,
        }
    }

    // The Consent button (#2286): the profile tab, with its Consent section opened. Each tap is a new request, so the
    // section opens again even after it was folded. Nothing about it is kept past the dashboard.
    static onConsentClick(state) {
        return {
            ...SubjectDashboardViewActions.onProfileClick(state),
            consentOpenRequest: (state.consentOpenRequest || 0) + 1,
        };
    }

    // The section has opened for the request; it is forgotten, so going back to the profile tab does not open it again.
    static onConsentOpened(state) {
        return {...state, consentOpenRequest: null};
    }

    static onProgramClick(state) {
        const newState = SubjectDashboardViewActions.reset(state);
        return {
            ...newState,
            program: true,
        }
    }


    static onHistoryClick(state) {
        const newState = SubjectDashboardViewActions.reset(state);
        return {
            ...newState,
            history: true,
        }
    }

    static displayMessage(state) {
        return {
            ...state,
            messageDisplayed: false,
        }
    }

}

const ActionPrefix = 'PET';

export const Names = SubjectDashboardViewActions.Names = {
    ON_LOAD: `${ActionPrefix}.ON_LOAD`,
    ON_PROFILE_CLICK: `${ActionPrefix}.ON_PROFILE_CLICK`,
    ON_CONSENT_CLICK: `${ActionPrefix}.ON_CONSENT_CLICK`,
    ON_CONSENT_OPENED: `${ActionPrefix}.ON_CONSENT_OPENED`,
    REFRESH_CONSENT: `${ActionPrefix}.REFRESH_CONSENT`,
    ON_PROGRAM_CLICK: `${ActionPrefix}.ON_PROGRAM_CLICK`,
    ON_HISTORY_CLICK: `${ActionPrefix}.ON_HISTORY_CLICK`,
    DISPLAY_MESSAGE: `${ActionPrefix}.DISPLAY_MESSAGE`,
};

SubjectDashboardViewActions.Map = new Map([
    [Names.ON_LOAD, SubjectDashboardViewActions.onLoad],
    [Names.ON_PROFILE_CLICK, SubjectDashboardViewActions.onProfileClick],
    [Names.ON_CONSENT_CLICK, SubjectDashboardViewActions.onConsentClick],
    [Names.ON_CONSENT_OPENED, SubjectDashboardViewActions.onConsentOpened],
    [Names.REFRESH_CONSENT, SubjectDashboardViewActions.refreshConsent],
    [SyncTelemetryActionNames.SYNC_COMPLETED, SubjectDashboardViewActions.refreshConsent],
    [Names.ON_PROGRAM_CLICK, SubjectDashboardViewActions.onProgramClick],
    [Names.ON_HISTORY_CLICK, SubjectDashboardViewActions.onHistoryClick],
    [Names.DISPLAY_MESSAGE, SubjectDashboardViewActions.displayMessage],
]);
