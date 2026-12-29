import React from "react";
import PropTypes from "prop-types";
import {StyleSheet, Text, View} from "react-native";
import _ from "lodash";
import Fonts from "../primitives/Fonts";
import Styles from "../primitives/Styles";
import Colors from "../primitives/Colors";

// Draws a notice's sections ({heading, paragraphs, items}) as plain text, exactly as published:
// nothing is read as markup. A null or empty heading, a null item and a null section are skipped. This is a plain View; the screen that
// hosts it owns the one scroll view, so a long notice scrolls to its end there (#2276).
// Line height is left to the font so Indic marks above and below the line are not clipped, and
// the text is React Native's own Text so no native-base theme line height is applied.
const withoutLineHeight = (typographyStyle) => _.omit(Fonts.typography(typographyStyle), "lineHeight");
const list = (value) => (_.isNil(value) ? [] : _.toArray(value));

class NoticeSections extends React.PureComponent {
    static propTypes = {
        sections: PropTypes.any,
    };

    render() {
        const sections = list(this.props.sections).filter((section) => !_.isNil(section));
        return (
            <View style={styles.container}>
                {sections.map((section, sectionIndex) => (
                    <View key={sectionIndex} style={sectionIndex < sections.length - 1 ? styles.section : undefined}>
                        {_.isEmpty(section.heading) ? null : <Text style={styles.heading}>{String(section.heading)}</Text>}
                        {list(section.paragraphs).map((paragraph, index) => (
                            <Text key={`p${index}`} style={styles.body}>{String(paragraph)}</Text>
                        ))}
                        {list(section.items).map((item, index) => _.isNil(item) ? null : (
                            <Text key={`i${index}`} style={styles.body}>{"• " + item}</Text>
                        ))}
                    </View>
                ))}
            </View>
        );
    }
}

const styles = StyleSheet.create({
    container: {
        paddingHorizontal: Styles.ContainerHorizontalDistanceFromEdge,
    },
    section: {
        marginBottom: Styles.VerticalSpacingDisplaySections,
    },
    heading: {
        ...withoutLineHeight("paperFontSubhead"),
        fontWeight: "500",
        color: Colors.InputNormal,
        marginBottom: 4,
    },
    body: {
        ...withoutLineHeight("paperFontBody1"),
        color: Colors.InputNormal,
        marginBottom: 4,
    },
});

export default NoticeSections;
