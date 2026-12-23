import React from "react";
import PropTypes from "prop-types";
import {Text, TouchableOpacity, View} from "react-native";
import _ from "lodash";
import MCIcon from "react-native-vector-icons/MaterialCommunityIcons";
import Styles from "../primitives/Styles";
import {styleFor} from "./ConsentStatusStyle";

// The Consent button in the profile header (#2286), drawn like the Call button. The label, the icon and the colour
// all say the status. Nothing is drawn when consent is off for the subject type.
const ConsentStatusButton = ({status, onPress, I18n}) => {
    const style = styleFor(status);
    if (_.isNil(style)) return null;
    return (
        <TouchableOpacity style={Styles.iconContainer} onPress={onPress} accessibilityLabel={I18n.t(style.labelKey)}>
            <View style={Styles.iconCircle}>
                <MCIcon name={style.icon} color={style.colour} size={36}/>
            </View>
            <Text style={{...Styles.iconLabel, color: style.colour}}>{I18n.t(style.labelKey)}</Text>
        </TouchableOpacity>
    );
};

ConsentStatusButton.propTypes = {
    status: PropTypes.string,
    onPress: PropTypes.func.isRequired,
    I18n: PropTypes.object.isRequired,
};

export default ConsentStatusButton;
