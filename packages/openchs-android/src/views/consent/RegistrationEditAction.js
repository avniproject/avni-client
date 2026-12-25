import ContextAction from "../viewmodel/ContextAction";
import {allowsDataEntry} from "../../service/consent/ConsentGuard";

// The registration Edit button of the profile (#2288). For a person who withdrew consent it is drawn disabled and does
// nothing; the withdrawn banner above already says why. It asks the consent guard, so there is one rule, and it is
// read each time the profile is drawn, so a new consent turns the button active again.
export function registrationEditAction(individual, getService, onEdit) {
    const disabled = !allowsDataEntry(individual, getService).allowed;
    return new ContextAction("edit", () => {
        if (!disabled) onEdit();
    }, undefined, disabled);
}
