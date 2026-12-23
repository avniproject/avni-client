import React from 'react';
import {KeyboardAvoidingView, Modal, ScrollView, StyleSheet, Text, TextInput, View} from "react-native";
import {keyboardAvoidingBehavior} from "../primitives/ModalKeyboard";
import Styles from "../primitives/Styles";
import _ from "lodash";
import {ApprovalButton} from "./ApprovalButton";
import Colors from "../primitives/Colors";

export const ApprovalDialog = ({onClose, onInputChange, state, I18n, primaryButton, onPrimaryPress, secondaryButton, onSecondaryPress}) => {
    const {title, message, showInputBox, rejectionComment, openDialog} = state;
    const [error, setError] = React.useState("");
    const primaryButtonHandler = () => {
        if (showInputBox && _.isEmpty(rejectionComment)) {
            setError(I18n.t('commentCannotBeEmpty'));
        } else {
            onPrimaryPress();
        }
    };
    return (
        <Modal
            animationType="none"
            transparent={true}
            visible={openDialog}
            onRequestClose={onClose}
        >
            <KeyboardAvoidingView behavior={keyboardAvoidingBehavior} style={styles.keyboardAvoidingView}>
                <View style={styles.centeredView}>
                    <View style={styles.modalView}>
                        <Text style={styles.titleTextStyle}>{title}</Text>
                        <ScrollView style={styles.messageScroll}>
                            <Text style={styles.messageStyle}>{message}</Text>
                        </ScrollView>
                        {showInputBox &&
                        <TextInput style={{borderWidth: 1, height: 80, borderColor: '#c8c8c8'}}
                                   value={_.isNil(rejectionComment) ? "" : rejectionComment}
                                   onChangeText={(text) => onInputChange(text)}
                                   multiline={true}/>
                        }
                        <Text style={styles.errorTextStyle}>{error}</Text>
                        <View style={styles.buttonContainer}>
                            <ApprovalButton
                                name={secondaryButton}
                                textColor={Colors.DarkPrimaryColor}
                                buttonColor={Colors.cardBackgroundColor}
                                onPress={onSecondaryPress}
                                extraStyle={styles.approvalDialogButtonContainer}
                            />
                            <View style={{width: 20}}/>
                            <ApprovalButton
                                name={primaryButton}
                                textColor={Colors.TextOnPrimaryColor}
                                buttonColor={Colors.DarkPrimaryColor}
                                onPress={primaryButtonHandler}
                                extraStyle={styles.approvalDialogButtonContainer}
                            />
                        </View>
                    </View>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    )
};

const styles = StyleSheet.create({
    keyboardAvoidingView: {
        flex: 1,
        backgroundColor: "rgba(0, 0, 0, 0.5)",
    },
    centeredView: {
        flex: 1,
        justifyContent: "center",
        alignItems: "center",
        padding: 20,
    },
    modalView: {
        flexDirection: 'column',
        maxHeight: '80%',
        flexShrink: 1,
        backgroundColor: "white",
        borderRadius: 5,
        padding: 15,
        shadowColor: "#000",
        elevation: 2
    },
    messageScroll: {
        flexGrow: 0,
        flexShrink: 1,
    },
    titleTextStyle: {
        marginTop: 5,
        fontSize: Styles.titleSize,
        fontStyle: 'normal',
        color: Styles.blackColor,
    },
    messageStyle: {
        marginTop: 15,
        fontSize: Styles.normalTextSize,
        fontStyle: 'normal',
        color: Styles.blackColor,
    },
    errorTextStyle: {
        fontSize: Styles.smallerTextSize,
        fontStyle: 'normal',
        color: Colors.ValidationError
    },
    buttonContainer: {
        // Sits under the message rather than being pushed to the floor of a fixed-height box: the
        // dialog now grows to its content, so a two-line confirm is two lines tall.
        flexDirection: 'row',
        justifyContent: 'flex-end',
        alignItems: 'center',
        marginTop: 20
    },
    approvalDialogButtonContainer: {
        elevation: 2,
        height: 38,
        width: 90,
        borderRadius: 5,
    }
});
