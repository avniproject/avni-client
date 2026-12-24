import {Alert} from "react-native";
import {IndividualRelative, ValidationResult} from "openchs-models";

jest.mock("../../../src/utility/Analytics", () => ({__esModule: true, screenRenderStart: () => 0, logScreenEvent: () => {}}));
jest.mock("../../../src/reducer", () => ({__esModule: true, default: {reducerKeys: {}}}));
jest.mock("../../../src/utility/CHSNavigator", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/views/form/formElement/IndividualFormElement", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/groupSubject/AddMemberDetails", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/program/GenericDashboardView", () => ({__esModule: true, default: () => null}));
jest.mock("../../../src/views/common/AppHeader", () => ({__esModule: true, default: () => null}));

import AddNewMemberView from "../../../src/views/groupSubject/AddNewMemberView";

const relationError = ValidationResult.failure(IndividualRelative.validationKeys.RELATION, "relativeHasNoGender", {name: "Ravi", relation: "son"});
const I18n = {t: (key, extra) => extra ? `${key}: ${extra.name}, ${extra.relation}` : key};
const view = (validationResults, params) => Object.create(AddNewMemberView.prototype, {
    state: {value: {validationResults, member: {memberSubject: {}, membershipStartDate: {value: new Date()}}}},
    props: {value: {params}},
    I18n: {value: I18n},
});

describe("Add Member when the chosen relation cannot be saved", () => {
    it("does not offer to register a new person", () => {
        expect(view([]).displayRegistrationOption()).toBe(true);
        expect(view([relationError]).displayRegistrationOption()).toBe(false);
    });

    [["Save", undefined], ["Next", {}]].forEach(([button, params]) =>
        it(`${button} names the person and the relation in its message`, () => {
            const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
            view([relationError], params).next();
            expect(alert).toHaveBeenCalledWith("validationResult", "relativeHasNoGender: Ravi, son");
            alert.mockRestore();
        }));
});
