/**
 * avni-client#2286: the profile header draws the Consent button only where the dashboard asks for it, never on the
 * beneficiary dashboard, and works out the status from a fresh read of the person, not the copy the header was given.
 *
 * Run: npx jest --selectProjects unit --testPathPattern IndividualProfileConsentTest
 */
jest.mock("../../../src/utility/CHSNavigator", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/reducer", () => ({__esModule: true, default: {reducerKeys: {}}}));
jest.mock("../../../src/views/program/GenericDashboardView", () => ({__esModule: true, default: {path: () => "/GenericDashboardView"}}));
jest.mock("../../../src/views/comment/CommentView", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/views/glific/GlificScheduledAndSentMsgsView", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/views/common/SubjectProfilePicture", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/CustomActivityIndicator", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/individual/PersonRegisterView", () => ({__esModule: true, default: {path: () => "/personRegister"}}));
jest.mock("../../../src/views/subject/SubjectRegisterView", () => ({__esModule: true, default: {path: () => "/SubjectRegisterView"}}));
jest.mock("../../../src/utility/Analytics", () => ({logEvent: jest.fn(), firebaseEvents: {}}));
jest.mock("../../../src/utility/DeviceLocation", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/utility/bugsnag", () => ({__esModule: true, default: {notify: jest.fn()}}));

import IndividualProfile from "../../../src/views/common/IndividualProfile";
import IndividualService from "../../../src/service/IndividualService";
import ConsentService from "../../../src/service/consent/ConsentService";
import ConsentStatusButton from "../../../src/views/consent/ConsentStatusButton";

const fakeHeader = ({showConsent, status = "Given"}) => {
    const stale = {uuid: "p1", copy: "stale"};
    const fresh = {uuid: "p1", copy: "fresh"};
    const consentService = {statusFor: jest.fn(() => ({status, current: null}))};
    const individualService = {findByUUID: jest.fn(() => fresh)};
    const services = new Map([[ConsentService, consentService], [IndividualService, individualService]]);
    const view = Object.create(IndividualProfile.prototype);
    view.props = {individual: stale, showConsent};
    view.getService = (k) => services.get(k);
    view._i18n = {t: (k) => k};
    return {view, consentService, individualService, fresh};
};

describe("the Consent button in the profile header", () => {
    it("is not drawn where the dashboard does not ask for it, as on the beneficiary dashboard, whatever the status", () => {
        const {view, consentService} = fakeHeader({showConsent: undefined});
        expect(view.renderConsentButton()).toBeNull();
        expect(consentService.statusFor).not.toHaveBeenCalled();
    });

    it("works out the status from a fresh read of the person", () => {
        const {view, consentService, individualService, fresh} = fakeHeader({showConsent: true, status: "Missing"});
        const button = view.renderConsentButton();
        expect(individualService.findByUUID).toHaveBeenCalledWith("p1");
        expect(consentService.statusFor).toHaveBeenCalledWith(fresh);
        expect(button.type).toBe(ConsentStatusButton);
        expect(button.props.status).toBe("Missing");
    });

    it("is listed among the header's icons", () => {
        const source = require("fs").readFileSync(require("path").join(__dirname, "../../../src/views/common/IndividualProfile.js"), "utf8");
        expect(source).toMatch(/const allIcons = \[[^\]]*this\.renderConsentButton\(\)/);
    });
});

describe("the subject dashboard", () => {
    it("asks for the Consent button, and the beneficiary dashboard does not", () => {
        const read = (f) => require("fs").readFileSync(require("path").join(__dirname, "../../../src/views", f), "utf8");
        expect(read("program/SubjectDashboardView.js")).toMatch(/<IndividualProfile[^>]*showConsent=\{true\}/);
        expect(read("beneficiaryMode/BeneficiaryDashboard.js")).not.toMatch(/showConsent/);
    });
});
