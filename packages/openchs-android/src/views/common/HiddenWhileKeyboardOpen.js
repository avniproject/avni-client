import PropTypes from "prop-types";
import React, {useEffect, useState} from "react";
import {Keyboard} from "react-native";

// Android has no keyboardWillShow, so this turns true only once the keyboard has finished opening.
export const useKeyboardOpen = () => {
    const [keyboardOpen, setKeyboardOpen] = useState(() => Keyboard.isVisible());
    useEffect(() => {
        const shown = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
        const hidden = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
        // The keyboard may have opened or closed between the first render and these listeners.
        setKeyboardOpen(Keyboard.isVisible());
        return () => {
            shown.remove();
            hidden.remove();
        };
    }, []);
    return keyboardOpen;
};

// The window resizes for the keyboard, so a bar pinned to the bottom would sit on top of it and cover the field.
const HiddenWhileKeyboardOpen = ({children}) => {
    const keyboardOpen = useKeyboardOpen();
    const child = React.Children.only(children);
    // Hidden rather than unmounted, so walkthrough steps inside stay registered; the child must pass style to a native view.
    return keyboardOpen ? React.cloneElement(child, {style: [child.props.style, {display: 'none'}]}) : child;
};

HiddenWhileKeyboardOpen.propTypes = {
    children: PropTypes.element.isRequired
};

export default HiddenWhileKeyboardOpen;
