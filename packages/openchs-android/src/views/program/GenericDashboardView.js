import React, {Component} from 'react';
import {ScrollView, StyleSheet, Text, ToastAndroid, TouchableOpacity, View} from 'react-native';
import BeneficiaryModePinService from "../../service/BeneficiaryModePinService";
import BeneficiaryDashboard from "../beneficiaryMode/BeneficiaryDashboard";
import SubjectDashboardView from "./SubjectDashboardView";
import Path from "../../framework/routing/Path";
import AbstractComponent from "../../framework/view/AbstractComponent";
import {Names as SubjectDashboardActions} from "../../action/program/SubjectDashboardViewActions";

@Path('/GenericDashboardView')
class GenericDashboardView extends AbstractComponent {
    constructor(props, context) {
        super(props, context);
    }

    // Back on the dashboard, from a screen above it or after a sync from Home: the person's consent is read again (#2286).
    didFocus() {
        const props = this.props.params || this.props;
        this.dispatchAction(SubjectDashboardActions.REFRESH_CONSENT, {individualUUID: props.individualUUID});
    }

    render() {
        if (this.context.getService(BeneficiaryModePinService).inBeneficiaryMode()) {
            const props = {...this.props, beneficiaryUUID: this.props.individualUUID};
            return <BeneficiaryDashboard {...props}/>;
        }
        const props = this.props.params || this.props;
        return <SubjectDashboardView {...props}/>;
    }
}

export default GenericDashboardView;