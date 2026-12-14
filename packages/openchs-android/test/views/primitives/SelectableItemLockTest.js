// An option that becomes disabled while it is on screen must redraw, or it keeps answering taps. Seen on a phone on
// 14 Dec 2026: after an ABHA was verified, the gender options that were not selected could still be tapped once each.

import SelectableItem from "../../../src/views/primitives/SelectableItem";

const props = (over) => ({checked: false, displayText: "Female", validationResult: null, abnormal: false, disabled: false, ...over});
const redraws = (before, after) => SelectableItem.prototype.shouldComponentUpdate.call(
    {props: props(before), state: {showAdditionalDetails: false}}, props(after), {showAdditionalDetails: false});

describe("SelectableItem", () => {
    it("redraws when it becomes disabled", () => {
        expect(redraws({disabled: false}, {disabled: true})).toBe(true);
    });

    it("redraws when it becomes enabled again", () => {
        expect(redraws({disabled: true}, {disabled: false})).toBe(true);
    });

    it("does not redraw when nothing it shows has changed", () => {
        expect(redraws({}, {})).toBe(false);
    });
});
