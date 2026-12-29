import React from "react";
import PropTypes from "prop-types";
import {StyleSheet, View} from "react-native";
import AnyChip from "../primitives/AnyChip";
import Styles from "../primitives/Styles";
import {languageOptions} from "../../utility/NoticeLanguage";

// A chip is about 28dp tall; 8dp of slop above and below brings its touch area to 44dp.
const TOUCH_SLOP = {top: 8, bottom: 8, left: 4, right: 4};

// The language switch on a notice: one chip per language the notice is complete in. Nothing is
// drawn when there is only one, which is every real org in 19.0 (only English is complete).
class NoticeLanguageChips extends React.PureComponent {
    static propTypes = {
        completeLanguages: PropTypes.any,
        shownLanguage: PropTypes.string,
        onChange: PropTypes.func.isRequired,
    };

    render() {
        const {completeLanguages, shownLanguage, onChange} = this.props;
        const options = languageOptions(completeLanguages);
        if (options.length < 2) return null;
        return (
            <View testID="notice-language-chips" style={styles.row}>
                {options.map(({locale, label}) => (
                    <View key={locale} style={styles.chip}>
                        <AnyChip label={label} active={locale === shownLanguage} onPress={() => onChange(locale)} hitSlop={TOUCH_SLOP}/>
                    </View>
                ))}
            </View>
        );
    }
}

const styles = StyleSheet.create({
    row: {
        flexDirection: "row",
        flexWrap: "wrap",
        paddingHorizontal: Styles.ContainerHorizontalDistanceFromEdge,
    },
    chip: {
        marginRight: 8,
        marginBottom: 8,
    },
});

export default NoticeLanguageChips;
