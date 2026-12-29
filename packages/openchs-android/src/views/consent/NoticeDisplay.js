import React from "react";
import PropTypes from "prop-types";
import {View} from "react-native";
import NoticeLanguageChips from "./NoticeLanguageChips";
import NoticeSections from "./NoticeSections";

// One display for a notice, used by both the consent and the withdrawal screens (#2276).
// `document` is what PublishedConsentNoticeService.documentFor / withdrawalDocumentFor return
// (#2278): {notice, language, completeLanguages, sections, withdrawalSections}. The host keeps the
// document in its state; when the person picks a language it re-asks for the document in that
// language, so the language recorded is always the one shown. The host also owns the scroll view.
export const NOTICE_KIND = {consent: "consent", withdrawal: "withdrawal"};

class NoticeDisplay extends React.PureComponent {
    static propTypes = {
        document: PropTypes.object,
        kind: PropTypes.oneOf([NOTICE_KIND.consent, NOTICE_KIND.withdrawal]).isRequired,
        onLanguageChange: PropTypes.func.isRequired,
    };

    render() {
        const {document, kind, onLanguageChange} = this.props;
        if (!document) return null;
        const sections = kind === NOTICE_KIND.withdrawal ? document.withdrawalSections : document.sections;
        return (
            <View>
                <NoticeLanguageChips completeLanguages={document.completeLanguages} shownLanguage={document.language} onChange={onLanguageChange}/>
                <NoticeSections sections={sections}/>
            </View>
        );
    }
}

export default NoticeDisplay;
