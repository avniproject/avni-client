import {StyleSheet, View} from "react-native";
import PropTypes from 'prop-types';
import React from "react";
import ValidationErrorMessage from "../../form/ValidationErrorMessage";
import MediaFormElement from "./MediaFormElement";
import FormElementLabelWithDocumentation from "../../common/FormElementLabelWithDocumentation";
import _ from "lodash";
import AppFlavour from "../../../utility/AppFlavour";

export default class SingleSelectMediaFormElement extends MediaFormElement {
    static propTypes = {
        element: PropTypes.object.isRequired,
        actionName: PropTypes.string.isRequired,
        value: PropTypes.object,
        validationResult: PropTypes.object,
        extraStyle: PropTypes.object,
        isShown: PropTypes.bool,
    };
    static defaultProps = {
        style: {},
        isShown: true
    };

    constructor(props, context) {
        super(props, context);
    }

    get mediaUri() {
        return _.get(this, 'props.value.answer');
    }

    clearAnswer() {
        this.dismissKeyboard();
        this.dispatchAction(this.props.actionName, {
            formElement: this.props.element,
            parentFormElement: this.props.parentElement,
            questionGroupIndex: this.props.questionGroupIndex,
            answerUUID: this.mediaUri,
        });
    }

    onUpdateObservations(fileName) {
        this.dispatchAction(this.props.actionName, {
            formElement: this.props.element,
            parentFormElement: this.props.parentElement,
            questionGroupIndex: this.props.questionGroupIndex,
            answerUUID: fileName
        });
    }

    render() {
        // QuestionGroup defaults questionGroupIndex to 0, so only the parent tells a repeatable row apart.
        const isRepeatableRow = AppFlavour.isTanuh() && _.invoke(this.props.parentElement, 'isRepeatableQuestionGroup') === true;
        // TODO: the "AI Flagged" marker was previously shown for every image under a field named
        // "Suspicious Images Display", assuming that name alone meant the AI had flagged it. That
        // broke when a non-suspicious image (per the actual AI verdict) still ended up in that
        // field. Disabled until we wire in the real per-image AI verdict (e.g. a sibling
        // "AI Suspicion Result" observation) instead of trusting the field name.
        const isSuspiciousImagesGroup = false;
        return (
            this.props.isShown &&
            <View style={{marginVertical: 16}}>
                {!isRepeatableRow && <FormElementLabelWithDocumentation element={this.props.element}/>}
                {this.mediaUri ? this.showMedia(this.mediaUri, this.clearAnswer.bind(this), isRepeatableRow ? this.props.questionGroupIndex : undefined, isSuspiciousImagesGroup) :
                    (this.isReadOnly ? this.showEmptyReadOnly() : this.showInputOptions(this.onUpdateObservations.bind(this)))}
                <View
                    style={{flex: 1, borderColor: 'black', borderBottomWidth: StyleSheet.hairlineWidth, opacity: 0.1}}/>
                <ValidationErrorMessage validationResult={this.props.validationResult}/>
                {this.renderRemoveConfirmDialog()}
                {this.renderGuidedCameraModal()}
            </View>
        );
    }
}
