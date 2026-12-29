/**
 * avni-client#2286: the profile header draws the Consent button only where the dashboard asks for it, never on the
 * beneficiary dashboard, and works out the status from a fresh read of the person, not the copy the header was given.
 *
 * Run: npx jest --selectProjects unit --testPathPattern IndividualProfileConsentTest
 */
jest.mock("../../../src/utility/CHSNavigator", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/reducer", () => ({__esModule: true, default: {reducerKeys: {}}}));
jest.mock("../../../src/views/program/GenericDashboardView", () => ({__esModule: true, default: {path: () => "/GenericDashboardView"}}));
jest.mock("../../../src/views/beneficiaryMode/BeneficiaryDashboard", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/program/SubjectDashboardView", () => ({__esModule: true, default: () => null}));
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

const fakeHeader = ({consent}) => {
    const individual = {uuid: "p1"};
    const consentService = {statusFor: jest.fn(), profileFor: jest.fn()};
    const individualService = {findByUUID: jest.fn()};
    const services = new Map([[ConsentService, consentService], [IndividualService, individualService]]);
    const view = Object.create(IndividualProfile.prototype);
    view.props = {individual, consent};
    view.getService = (k) => services.get(k);
    view._i18n = {t: (k) => k};
    return {view, consentService, individualService};
};
const profile = (status) => ({individualUUID: "p1", statusResult: {status, current: null}, canCapture: true});

describe("the Consent button in the profile header", () => {
    it("is not drawn where the dashboard gives no consent, as on the beneficiary dashboard", () => {
        const {view, consentService} = fakeHeader({consent: undefined});
        expect(view.renderConsentButton()).toBeNull();
        expect(consentService.statusFor).not.toHaveBeenCalled();
    });

    it("shows the status the dashboard read, and reads nothing itself when it draws", () => {
        const {view, consentService, individualService} = fakeHeader({consent: profile("Missing")});
        const button = view.renderConsentButton();
        expect(individualService.findByUUID).not.toHaveBeenCalled();
        expect(consentService.statusFor).not.toHaveBeenCalled();
        expect(consentService.profileFor).not.toHaveBeenCalled();
        expect(button.type).toBe(ConsentStatusButton);
        expect(button.props.status).toBe("Missing");
    });

    it("draws again when the dashboard reads a new consent for the same person", () => {
        const {view} = fakeHeader({consent: profile("Missing")});
        view.state = {};
        const next = {...view.props, consent: profile("Withdrawn")};
        expect(view.shouldComponentUpdate(next, {})).toBe(true);
        expect(view.shouldComponentUpdate({...view.props}, {})).toBe(false);
    });

    it("is listed among the header's icons", () => {
        const source = require("fs").readFileSync(require("path").join(__dirname, "../../../src/views/common/IndividualProfile.js"), "utf8");
        expect(source).toMatch(/renderOtherIcons\(\) \{\n\s+const icons = \[[^\]]*this\.renderConsentButton\(\)/);
        expect(source).toMatch(/\{this\.renderProfileHeader\(\)\}\n\s+\{this\.renderOtherIcons\(\)\}/);
    });
});

describe("the subject dashboard", () => {
    const read = (f) => require("fs").readFileSync(require("path").join(__dirname, "../../../src/views", f), "utf8");

    it("gives the header the consent it read, and the beneficiary dashboard gives none", () => {
        expect(read("program/SubjectDashboardView.js")).toMatch(/<IndividualProfile[^>]*consent=\{this\.state\.consent\}/);
        expect(read("beneficiaryMode/BeneficiaryDashboard.js")).not.toMatch(/consent=/);
    });

    it("gives the profile tab the same consent", () => {
        expect(read("program/SubjectDashboardView.js")).toMatch(/consent: this\.state\.consent/);
    });
});

describe("the dashboard route", () => {
    it("asks for the person's consent to be read again each time it regains focus", () => {
        const GenericDashboardView = jest.requireActual("../../../src/views/program/GenericDashboardView").default;
        const {Names} = require("../../../src/action/program/SubjectDashboardViewActions");
        const view = Object.create(GenericDashboardView.prototype);
        view.props = {individualUUID: "p1"};
        view.dispatchAction = jest.fn();
        view.didFocus();
        expect(view.dispatchAction).toHaveBeenCalledWith(Names.REFRESH_CONSENT, {individualUUID: "p1"});
        view.dispatchAction.mockClear();
        view.props = {params: {individualUUID: "p2"}};
        view.didFocus();
        expect(view.dispatchAction).toHaveBeenCalledWith(Names.REFRESH_CONSENT, {individualUUID: "p2"});
    });
});
