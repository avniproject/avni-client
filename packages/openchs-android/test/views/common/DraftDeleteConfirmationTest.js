// The two screens' imports reach native modules and other screens at load time; none are exercised here.
jest.mock("react-native-randombytes", () => ({randomBytes: () => []}));
jest.mock("react-native-zip-archive", () => ({zip: jest.fn(), unzip: jest.fn()}));
jest.mock("react-native-fs", () => ({DocumentDirectoryPath: "/mock"}));
jest.mock("react-native-file-viewer", () => ({open: jest.fn()}));
jest.mock("react-native-share", () => ({}));
jest.mock("react-native-html-to-pdf", () => ({}));
jest.mock("@react-native-clipboard/clipboard", () => ({}));
jest.mock("react-native-vision-camera", () => ({}));
jest.mock("@react-native-documents/picker", () => ({}));
jest.mock("react-native-background-timer", () => ({}));
jest.mock("react-native-geolocation-service", () => ({
    getCurrentPosition: jest.fn(), watchPosition: jest.fn(), clearWatch: jest.fn()
}));
jest.mock("../../../src/utility/CHSNavigator", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/views/common/Observations", () => "Observations");
jest.mock("../../../src/encounter/CompletedEncountersView", () => "CompletedEncountersView");
jest.mock("../../../src/views/common/CollapsibleEncounter", () => "CollapsibleEncounter");
jest.mock("../../../src/views/common/FormShareActionSheet", () => "FormShareActionSheet");
jest.mock("../../../src/views/subject/SubjectRegisterView", () => "SubjectRegisterView");
jest.mock("../../../src/views/individual/PersonRegisterView", () => "PersonRegisterView");
jest.mock("../../../src/views/common/IndividualDetailsCard", () => "IndividualDetailsCard");
jest.mock("../../../src/utility/Analytics", () => ({
    __esModule: true,
    firebaseEvents: {ABORT_FORM: "abort_form"},
    logEvent: jest.fn(),
    logUserAction: jest.fn()
}));

import DeviceInfo from "react-native-device-info";
import {Alert} from "react-native";
import {logEvent} from "../../../src/utility/Analytics";
import PreviousEncounters from "../../../src/views/common/PreviousEncounters";
import RegisterView from "../../../src/views/RegisterView";
import DraftSubjectService from "../../../src/service/draft/DraftSubjectService";
import Colors from "../../../src/views/primitives/Colors";
import MessageService from "../../../src/service/MessageService";
import en from "../../../translations/en.json";

const TANUH = "org.tanuh.openchsclient";
const I18n = {t: (key) => key};

const asApp = (bundleId) => jest.spyOn(DeviceInfo, "getBundleId").mockReturnValue(bundleId);
// The phone's standard alert: records each question so a test can press Yes or No on it.
const watchAlerts = () => jest.spyOn(Alert, "alert").mockImplementation(() => {});
const question = () => {
    const [title, message, buttons, options] = Alert.alert.mock.calls[Alert.alert.mock.calls.length - 1];
    return {title, message, options, yes: buttons[0], no: buttons[1]};
};

describe("Deleting a draft visit (PE-290)", () => {
    let deleteDraft, encounters;

    const draft = (uuid) => ({uuid, encounterType: {uuid: "type-1"}});
    const encounterList = (props = {}) => ({
        props: {deleteDraft, containsDrafts: true, allowedEncounterTypeUuidsForPerformVisit: [], ...props},
        I18n,
        privilegeService: {hasAllPrivileges: () => false},
        editEncounter: jest.fn(),
        deleteDraft: PreviousEncounters.prototype.deleteDraft
    });
    const tapDelete = (encounter) => PreviousEncounters.prototype.deleteDraft.call(encounters, encounter);

    beforeEach(() => {
        watchAlerts();
        deleteDraft = jest.fn();
        encounters = encounterList();
        logEvent.mockClear();
    });

    afterEach(() => jest.restoreAllMocks());

    describe("in the TANUH app", () => {
        beforeEach(() => asApp(TANUH));

        it("asks before deleting, and deletes nothing until answered", () => {
            tapDelete(draft("d-1"));

            expect(Alert.alert).toHaveBeenCalledTimes(1);
            const q = question();
            expect(q.title).toBe("deleteDraftConfirmationTitle");
            expect(q.message).toBe("deleteDraftConfirmationMessage");
            expect(q.yes.text).toBe("yes");
            expect(q.no.text).toBe("no");
            expect(deleteDraft).not.toHaveBeenCalled();
        });

        it("deletes the tapped draft, once, on Yes", () => {
            tapDelete(draft("d-1"));
            question().yes.onPress();

            expect(deleteDraft).toHaveBeenCalledTimes(1);
            expect(deleteDraft).toHaveBeenCalledWith("d-1");
        });

        it("keeps the draft on No", () => {
            tapDelete(draft("d-1"));
            question().no.onPress();

            expect(deleteDraft).not.toHaveBeenCalled();
        });

        it("keeps the question open on Back, since the alert is not cancelable", () => {
            tapDelete(draft("d-1"));

            expect(question().options).toBeUndefined(); // Android's default: Back and a tap outside do nothing
            expect(deleteDraft).not.toHaveBeenCalled();
        });

        it("does not count a confirmed delete as an abandoned form", () => {
            tapDelete(draft("d-1"));
            question().yes.onPress();

            expect(logEvent).not.toHaveBeenCalled();
        });

        it("asks from the Delete on a draft card in the dashboard and View all lists", () => {
            const [deleteAction] = PreviousEncounters.prototype.encounterActions.call(encounters, draft("d-1"));
            expect(deleteAction.labelKey).toBe("delete");

            deleteAction.onPressFunc();

            expect(Alert.alert).toHaveBeenCalledTimes(1);
            expect(deleteDraft).not.toHaveBeenCalled();
        });

        it("asks from the Delete on a draft card drawn without expand and collapse", () => {
            const actions = PreviousEncounters.prototype.addDeleteDraftAction.call(encounters, draft("d-1"), "delete", Colors.ValidationError, []);

            actions[0].onPressFunc();

            expect(Alert.alert).toHaveBeenCalledTimes(1);
            expect(deleteDraft).not.toHaveBeenCalled();
        });
    });

    describe("in any other Avni app", () => {
        beforeEach(() => asApp("com.openchsclient"));

        it("deletes at once, as before, with no question", () => {
            tapDelete(draft("d-1"));

            expect(deleteDraft).toHaveBeenCalledWith("d-1");
            expect(Alert.alert).not.toHaveBeenCalled();
        });

        it("deletes at once from the Delete on a draft card", () => {
            const [deleteAction] = PreviousEncounters.prototype.encounterActions.call(encounters, draft("d-1"));
            deleteAction.onPressFunc();

            expect(deleteDraft).toHaveBeenCalledWith("d-1");
            expect(Alert.alert).not.toHaveBeenCalled();
        });
    });
});

describe("Deleting a draft registration on the Register screen (PE-290)", () => {
    let draftSubjectService, consentService, storedDraft, register;

    const tapDelete = (uuid) => RegisterView.prototype.deleteDraftSubject.call(register, uuid);

    beforeEach(() => {
        watchAlerts();
        storedDraft = {uuid: "s-1", getConsentDraft: () => null};
        draftSubjectService = {deleteDraftSubjectByUUID: jest.fn(), findByUUID: jest.fn(() => storedDraft)};
        consentService = {discardDraftEvidence: jest.fn(() => Promise.resolve())};
        register = {
            I18n,
            context: {getService: (service) => service === DraftSubjectService ? draftSubjectService : (service === "consentService" ? consentService : null)},
            setState: jest.fn()
        };
    });

    afterEach(() => jest.restoreAllMocks());

    describe("in the TANUH app", () => {
        beforeEach(() => asApp(TANUH));

        it("asks before deleting, and deletes nothing until answered", () => {
            tapDelete("s-1");

            expect(question().title).toBe("deleteDraftConfirmationTitle");
            expect(question().message).toBe("deleteDraftConfirmationMessage");
            expect(draftSubjectService.deleteDraftSubjectByUUID).not.toHaveBeenCalled();
            expect(register.setState).not.toHaveBeenCalled();
        });

        it("deletes the draft and refreshes the list on Yes", () => {
            tapDelete("s-1");
            question().yes.onPress();

            expect(draftSubjectService.deleteDraftSubjectByUUID).toHaveBeenCalledTimes(1);
            expect(draftSubjectService.deleteDraftSubjectByUUID).toHaveBeenCalledWith("s-1");
            expect(register.setState).toHaveBeenCalledWith({refresh: expect.any(Number)});
        });

        it("deletes the photos and recordings of the draft's consent on Yes, and none on No", () => {
            tapDelete("s-1");
            question().no.onPress();
            expect(consentService.discardDraftEvidence).not.toHaveBeenCalled();
            tapDelete("s-1");
            question().yes.onPress();
            expect(consentService.discardDraftEvidence).toHaveBeenCalledWith(storedDraft);
        });

        it("keeps the draft and the list as they were on No", () => {
            tapDelete("s-1");
            question().no.onPress();

            expect(draftSubjectService.deleteDraftSubjectByUUID).not.toHaveBeenCalled();
            expect(register.setState).not.toHaveBeenCalled();
        });
    });

    describe("in any other Avni app", () => {
        beforeEach(() => asApp("com.openchsclient"));

        it("deletes at once and refreshes the list, as before", () => {
            tapDelete("s-1");

            expect(draftSubjectService.deleteDraftSubjectByUUID).toHaveBeenCalledWith("s-1");
            expect(register.setState).toHaveBeenCalledWith({refresh: expect.any(Number)});
            expect(Alert.alert).not.toHaveBeenCalled();
        });
    });
});

describe("The draft delete question's wording", () => {
    const title = "Delete this draft?";
    const message = "The answers saved in this draft will be lost. This cannot be undone.";

    // The app carries the wording itself, so it reads right before the first sync brings the platform
    // translations; a missing key would show as the raw key.
    it("shows in English on a phone that has synced no translations yet", () => {
        const I18n = new MessageService(null, null).getI18n();
        I18n.locale = "en";
        expect(I18n.t("deleteDraftConfirmationTitle")).toBe(title);
        expect(I18n.t("deleteDraftConfirmationMessage")).toBe(message);
    });

    it("falls back to English for a user on another language", () => {
        const I18n = new MessageService(null, null).getI18n();
        I18n.locale = "ka_IN";
        expect(I18n.t("deleteDraftConfirmationTitle")).toBe(title);
    });

    it("is also in the platform translations uploaded with the release", () => {
        expect(en.translations.deleteDraftConfirmationTitle).toBe(title);
        expect(en.translations.deleteDraftConfirmationMessage).toBe(message);
    });
});
