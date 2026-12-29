import React from "react";
import {Text, TouchableOpacity} from "react-native";
import Colors from "../primitives/Colors";

// The per-page "edit" link in the registration details. Disabled it is grey and ignores presses (#2288).
const QuickEditLink = ({label, disabled = false, onPress}) => (
    <TouchableOpacity disabled={disabled} onPress={onPress}>
        <Text style={{color: disabled ? Colors.DisabledButtonColor : Colors.ActionButtonColor}}>{label}</Text>
    </TouchableOpacity>
);

export default QuickEditLink;
