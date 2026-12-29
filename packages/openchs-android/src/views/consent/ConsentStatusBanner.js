import React from "react";
import PropTypes from "prop-types";
import {Text, View} from "react-native";
import _ from "lodash";
import Colors from "../primitives/Colors";
import Fonts from "../primitives/Fonts";

// The reason a person's consent is pending or withdrawn, at the top of the profile tab (#2286). The message comes
// from ConsentStatusStyle.bannerFor; #2288 reuses this banner for its refusal sentence. Nothing without a message.
const ConsentStatusBanner = ({message}) => {
    if (_.isEmpty(message)) return null;
    return (
        <View style={{borderWidth: 1, borderColor: Colors.ValidationError, borderRadius: 6, padding: 10, marginVertical: 8}}>
            <Text style={{color: Colors.ValidationError, fontSize: Fonts.Medium}}>{message}</Text>
        </View>
    );
};

ConsentStatusBanner.propTypes = {message: PropTypes.string};

export default ConsentStatusBanner;
