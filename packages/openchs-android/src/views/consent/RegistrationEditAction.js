import ContextAction from "../viewmodel/ContextAction";
import {allowsDataEntry} from "../../service/consent/ConsentGuard";

// The registration Edit button of the profile (#2288). For a person who withdrew consent it is drawn disabled and does
// nothing; the withdrawn banner above already says why. It asks the consent guard, so there is one rule, and it is
// read each time the profile is drawn, so a new consent turns the button active again.
// True while the guard refuses new data for this person: what every greyed-out button on a withdrawn profile asks.
export function dataEntryDisabled(individual, getService) {
    return !allowsDataEntry(individual, getService).allowed;
}

export function registrationEditAction(individual, getService, onEdit) {
    const disabled = dataEntryDisabled(individual, getService);
    return new ContextAction("edit", () => {
        if (!disabled) onEdit();
    }, undefined, disabled);
}
