jest.mock("../../../src/utility/CHSNavigator", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/views/program/ProgramFormComponent", () => ({__esModule: true, default: "ProgramFormComponent"}));
jest.mock("../../../src/views/common/BackgroundDraftSaver", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/views/common/AvniAlert", () => ({AvniAlert: jest.fn()}));
jest.mock("../../../src/reducer", () => ({__esModule: true, default: {reducerKeys: {programEnrolment: "programEnrolment"}}}));

import ProgramEnrolmentView from "../../../src/views/program/ProgramEnrolmentView";

// avni-client#2274: the form got the new-enrolment flag as `editing`, so a new enrolment never asked for a
// location and an edit of an old one did.
describe("ProgramEnrolmentView passes the edit flag to the form", () => {
    const formFor = (isNewEntity) => ProgramEnrolmentView.prototype.renderLoaded.call({
        state: {isNewEntity, saveDrafts: false},
        props: {},
        displayMessage: () => {},
        viewName: () => "ProgramEnrolmentView",
        onAppHeaderBack: () => {},
        previous: () => {},
    });

    it("a new enrolment is not an edit", () => {
        expect(formFor(true).props.editing).toBe(false);
    });

    it("an existing enrolment is an edit", () => {
        expect(formFor(false).props.editing).toBe(true);
    });
});
