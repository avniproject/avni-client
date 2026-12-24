jest.mock("../../../src/utility/bugsnag", () => ({__esModule: true, default: {notify: jest.fn()}}));
jest.mock("../../../src/framework/EnvironmentConfig", () => ({__esModule: true, default: {inNonDevMode: () => true}}));
jest.mock("../../../src/views/common/AlertMessage", () => ({AlertMessage: jest.fn()}));

import bugsnag from "../../../src/utility/bugsnag";
import ErrorUtil from "../../../src/framework/errorHandling/ErrorUtil";
import MessageService from "../../../src/service/MessageService";
import {AlertMessage} from "../../../src/views/common/AlertMessage";
import {reportRegistrationSaveFailure} from "../../../src/action/common/RegistrationSaveFailure";

const context = {get: (service) => service === MessageService ? {getI18n: () => ({t: (key, params) => params ? `${key}: ${params.reason}` : key})} : undefined};
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const report = async (error) => {
    reportRegistrationSaveFailure(error, context);
    await settle();
    return bugsnag.notify.mock.calls.map(([reported]) => reported);
};

describe("Reporting a registration that could not be saved", () => {
    beforeEach(() => {
        bugsnag.notify.mockClear();
        AlertMessage.mockClear();
    });
    afterEach(() => jest.restoreAllMocks());

    [
        ["relationNotSetUp", "relationNotSetUp"],
        ["relationSetUpMoreThanOnce", "relationSetUpMoreThanOnce"],
        ["relativeHasNoGender", "relativeHasNoGender"],
        ["database or disk is full (code 13 SQLITE_FULL)", "storageFull"],
        ["NOT NULL constraint failed: individual.first_name", "constraintFailed"],
        ["firstName,name are mandatory for Individual, Keys being saved - uuid. UUID: abc", "mandatoryValueMissing"],
        ["The Realm is already in a write transaction", "alreadyInTransaction"],
        ["Ravi Kumar could not be written", "other"],
    ].forEach(([message, reason]) =>
        it(`sends one report with the reason ${reason}`, async () => {
            const reports = await report(new Error(message));
            expect(reports.map((e) => [e.name, e.message])).toEqual([["RegistrationSaveFailed", reason]]);
        }));

    it("reports a failure the user was already told about, without a second alert", async () => {
        const reports = await report(Object.assign(new Error("relationNotSetUp"), {userAlerted: true}));
        expect(reports).toHaveLength(1);
        expect(AlertMessage).not.toHaveBeenCalled();
    });

    it("says where the save failed, and nothing that was in the message", async () => {
        const [reported] = await report(new Error("Ravi Kumar\n    at 12 Main Road could not be written"));
        expect(reported.stack).toContain("RegistrationSaveFailureTest.js");
        expect(reported.stack).not.toMatch(/Ravi|Main Road/);
        expect(JSON.stringify(reported)).not.toMatch(/Ravi|Main Road/);
    });

    it("still tells the user when the report cannot be sent", async () => {
        jest.spyOn(ErrorUtil, "notifyBugsnag").mockRejectedValue(new Error("no stack"));
        await report(new Error("disk full"));
        expect(AlertMessage.mock.calls).toEqual([["notSavedTitle", "registrationSaveFailed: disk full"]]);
    });
});
