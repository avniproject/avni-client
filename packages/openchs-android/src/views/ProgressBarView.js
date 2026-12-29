import {Text, View, Button, Modal, Dimensions} from "react-native";
import {ProgressBar}  from "@react-native-community/progress-bar-android";
import Fonts from "./primitives/Fonts";
import PropTypes from 'prop-types';
import React from "react";
import Colors from "./primitives/Colors";
import _ from "lodash";
import AbstractComponent from "../framework/view/AbstractComponent";
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import KeepAwake from 'react-native-keep-awake';

const {width, height} = Dimensions.get('window');

class ProgressBarView extends AbstractComponent {
    static propType = {
        onPress: PropTypes.func.isRequired,
        progress: PropTypes.number,
        message: PropTypes.string,
        syncing: PropTypes.bool.isRequired,
        notifyUserOnCompletion: PropTypes.bool.isRequired,
        showOkButton: PropTypes.bool,
        currentPageNumber: PropTypes.number,
        totalNumberOfPages: PropTypes.number,
        contentDownloadWarning: PropTypes.bool,
        resetWaitingWarning: PropTypes.bool
    };

    constructor(props, context) {
        super(props, context);
        this.createStyles();
    }

    createStyles() {
        this.syncContainerStyle = {
            flex: 1,
            flexDirection: 'column',
            flexWrap: 'nowrap',
            backgroundColor: Colors.ModalBackgroundColor,
        };
        this.syncBackground = {
            width: width * .8,
            flexDirection: 'row',
            flexWrap: 'nowrap',
            justifyContent: 'center',
            alignItems: 'center',
            padding: 24,
            alignSelf: 'center',
            backgroundColor: Colors.WhiteContentBackground,
            borderRadius: 16,
            elevation: 4,
        };
        this.container = {
            flexDirection: 'row',
            justifyContent: 'center',
            alignItems: 'center',
        };
        this.syncTextContent = {
            color: Colors.TextPrimaryDark,
            lineHeight: 30,
            height: 70,
        };
        this.percentageText = {
            color: Colors.BrandPrimaryDark,
            fontWeight: '600',
        };

    }

    render() {
        if (!this.props.syncing) return null;

        const {message, currentPageNumber, totalNumberOfPages} = this.props;
        const currentEntityProgressMessage = _.isNil(currentPageNumber) || !(totalNumberOfPages > 0) ? "" : ` (${currentPageNumber + 1}/${totalNumberOfPages})`;
        const displayMessage = `${this.I18n.t(message)}${currentEntityProgressMessage}`;

        return (
            <Modal animationType={'fade'}
                   transparent={true}
                   onRequestClose={_.noop}
                   visible={this.props.syncing}>
                <KeepAwake />
                <View style={this.syncContainerStyle}
                      key={`spinner_${Date.now()}`}>
                    <View style={{flex: .4}}/>
                    <View style={this.syncBackground}>
                        <View style={{flex: .9}}>
                            <View>
                                {this.props.showOkButton ?
                                    (<View>
                                        <View style={this.container}>
                                            <Text
                                                style={[Fonts.typography("paperFontSubhead"), {color: Colors.TextPrimaryDark}]}>
                                                {this.I18n.t("syncComplete")}
                                            </Text>
                                            <Icon name='check-circle-outline' size={21} style={[{color: Colors.BrandPrimaryDark, marginLeft: 8}]}/>
                                        </View>
                                        {this.props.contentDownloadWarning &&
                                            <Text style={[Fonts.typography("paperFontBody1"),
                                                {color: Colors.TextPrimaryDark, paddingTop: 12, textAlign: 'center'}]}>
                                                {this.I18n.t("contentNotDownloaded")}
                                            </Text>}
                                        {this.props.resetWaitingWarning &&
                                            <Text style={[Fonts.typography("paperFontBody1"),
                                                {color: Colors.TextPrimaryDark, paddingTop: 12, textAlign: 'center'}]}>
                                                {this.I18n.t("resetWaitingOnUploads")}
                                            </Text>}
                                        <View style={{paddingTop: 20}}>
                                            <Button
                                                title={`${this.I18n.t('ok')}`}
                                                color={Colors.BrandPrimaryDark}
                                                onPress={() => this.props.onPress()}/>
                                        </View>
                                    </View>)
                                    :
                                    (<View>
                                        <Text style={[this.syncTextContent, Fonts.typography("paperFontSubhead")]}>
                                            {_.isNil(this.props.message) ? this.I18n.t("doingNothing") : displayMessage}
                                        </Text>
                                        <ProgressBar styleAttr="Horizontal" progress={this.props.progress}
                                                            indeterminate={false} color={Colors.BrandPrimaryDark}/>
                                        <Text
                                            style={[this.percentageText, {textAlign: 'center'}, Fonts.typography("paperFontSubhead")]}>
                                            {((this.props.progress) * 100).toFixed(0)}%
                                        </Text>
                                    </View>)}
                            </View>
                        </View>
                    </View>
                    <View style={{flex: 1}}/>
                </View>
            </Modal>
        );
    }
}

export default ProgressBarView
