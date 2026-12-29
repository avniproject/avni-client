// The Location button captures the subject's GPS point. Outside the TANUH app it is the pin icon, never a "Change"
// next to the village name, and it reads the subject re-read after a save, which the prop is not under SQLite (#2264).
const fs = require("fs");
const path = require("path");

const source = fs.readFileSync(path.resolve(__dirname, "../../../src/views/common/IndividualProfile.js"), "utf8");
const bodyOf = (signature) => {
    const start = source.indexOf("{", source.indexOf(`\n    ${signature}`));
    let depth = 0, end = start;
    for (; end < source.length; end++) {
        if (source[end] === "{") depth++;
        if (source[end] === "}" && --depth === 0) break;
    }
    return source.slice(start + 1, end);
};
const press = (stateSubject) => {
    const calls = [];
    const view = {displayedIndividual: () => stateSubject, showLocationOptions: () => calls.push("options"), captureLocation: () => calls.push("capture")};
    view.hasSubjectLocation = new Function("_", bodyOf("hasSubjectLocation()")).bind(view, require("lodash"));
    new Function(bodyOf("onLocationPress()")).call(view);
    return calls;
};

describe("IndividualProfile location button", () => {
    it("captures a GPS point when none is saved", () => expect(press({subjectLocation: null})).toEqual(["capture"]));
    it("offers navigate and edit once a point is saved", () => expect(press({subjectLocation: {}})).toEqual(["options"]));
    it("shows the village-row button only in the TANUH app", () => {
        expect(source).toContain("{AppFlavour.isTanuh() && this.renderLocationChip()}");
        expect(source).toContain("{showLocationIcon && this.renderSubjectLocationIcon()}");
    });
});
