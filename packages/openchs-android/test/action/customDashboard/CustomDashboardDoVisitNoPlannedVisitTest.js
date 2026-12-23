import {assert} from "chai";
import {EncounterType, Individual} from "openchs-models";

jest.mock("../../../src/framework/bean/Service", () => () => (target) => target);

import {CustomDashboardActions} from "../../../src/action/customDashboard/CustomDashboardActions";
import {buildContext, cardPressState, makeAction, makeReportCard} from "./CardPressTestFixture";

function doVisitCard(encounterType, isScheduled) {
    return makeReportCard({
        action: "DoVisit",
        isActionDoVisit: () => true,
        isScheduledVisitType: () => isScheduled,
        actionDetailEncounterType: encounterType,
        actionDetailProgram: null,
        onActionCompletion: "goToSourceScreen",
    });
}

function doVisitAction() {
    return {...makeAction(), onDoVisitAction: jest.fn(), onNoPlannedVisit: jest.fn()};
}

describe("CustomDashboardActions.onCardPress Do Visit for a single subject", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it("reports no planned visit instead of opening a null encounter", () => {
        const encounterType = EncounterType.create("Self-report Survey");
        const individual = Individual.createEmptyInstance();
        individual.encounters = [];
        const action = doVisitAction();

        CustomDashboardActions.onCardPress(cardPressState, action, buildContext(doVisitCard(encounterType, true), [individual]));
        jest.runAllTimers();

        assert.equal(action.onDoVisitAction.mock.calls.length, 0);
        assert.equal(action.onNoPlannedVisit.mock.calls.length, 1);
    });

    it("opens the planned visit when there is one", () => {
        const encounterType = EncounterType.create("Self-report Survey");
        const individual = Individual.createEmptyInstance();
        const planned = {uuid: "planned-1", voided: false, encounterType, earliestVisitDateTime: new Date(), encounterDateTime: null, cancelDateTime: null};
        individual.encounters = [planned];
        const action = doVisitAction();

        CustomDashboardActions.onCardPress(cardPressState, action, buildContext(doVisitCard(encounterType, true), [individual]));
        jest.runAllTimers();

        assert.equal(action.onNoPlannedVisit.mock.calls.length, 0);
        assert.equal(action.onDoVisitAction.mock.calls[0][0].uuid, "planned-1");
    });
});
