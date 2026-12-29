import _ from "lodash";
import RuleEvaluationService from "../service/RuleEvaluationService";
import {BaseEntity, SubjectType, ValidationResult, WorkItem, WorkLists, Individual, ProgramEnrolment} from "avni-models";
import General from "../utility/General";
import ObservationsHolderActions from "../action/common/ObservationsHolderActions";
import SettingsService from "../service/SettingsService";
import Geo from "../framework/geo";
import UserInfoService from "../service/UserInfoService";
import WorkListState from "./WorkListState";
import moment from "moment/moment";
import EntityService from "../service/EntityService";
import TimerState from "./TimerState";
import EnvironmentConfig from "../framework/EnvironmentConfig";
import PrivilegeService from "../service/PrivilegeService";
import Perf from "../utility/perf";
import {EncounterType, Privilege} from "openchs-models";
import ProgramService from "../service/program/ProgramService";
import {logFormPageDuration} from "../utility/Analytics";
import {keepReturnToSource, returnsToSource} from "../utility/ReturnToSource";
import ErrorUtil from "../framework/errorHandling/ErrorUtil";

const findPageElement = (state, uuid) => {
    const pageElements = _.invoke(state.formElementGroup, 'getFormElements') || [];
    return _.find(state.filteredFormElements, (fe) => fe.uuid === uuid) || _.find(pageElements, (fe) => fe.uuid === uuid);
};

function deferCaptureChooserRuleError(state, validationResult) {
    if (_.isNil(validationResult) || state._showCaptureChooserRuleErrors || validationResult.success ||
        validationResult.validationType !== ValidationResult.ValidationTypes.Rule) return validationResult;
    const formElement = findPageElement(state, validationResult.formIdentifier);
    if (_.isNil(formElement) || !ObservationsHolderActions.isCaptureChooser(formElement)) return validationResult;
    return new ValidationResult(true, validationResult.formIdentifier, null, null,
        validationResult.questionGroupIndex, ValidationResult.ValidationTypes.Rule);
}

function applyCaptureChooserRuleErrors(state, context) {
    // Only pages that hold a capture chooser need the rules re-run here.
    const pageElements = _.invoke(state.formElementGroup, 'getFormElements') || [];
    if (!_.some(pageElements, (fe) => ObservationsHolderActions.isCaptureChooser(fe))) return;
    const statuses = ObservationsHolderActions._getFormElementStatuses(state, context);
    const failures = ObservationsHolderActions.getRuleValidationErrors(statuses).filter((vr) => !vr.success);
    state._showCaptureChooserRuleErrors = true;
    try {
        state.handleValidationResults(failures, context);
    } finally {
        state._showCaptureChooserRuleErrors = false;
    }
}

class AbstractDataEntryState {
    locationError;

    constructor(validationResults, formElementGroup, wizard, isNewEntity, filteredFormElements, workLists, timerState, isFirstFlow, isDraft = false) {
        this.setState(validationResults, formElementGroup, wizard, isNewEntity, filteredFormElements, {}, workLists, timerState, isFirstFlow, isDraft);
    }

    clone(newState = new this.constructor()) {
        newState.validationResults = [];
        !_.isNil(this.validationResults) && this.validationResults.forEach((validationResult) => {
            newState.validationResults.push(ValidationResult.clone(validationResult));
        });
        newState.formElementGroup = this.formElementGroup;
        newState.filteredFormElements = this.filteredFormElements;
        newState.wizard = _.isNil(this.wizard) ? this.wizard : this.wizard.clone();
        newState.formElementsUserState = this.formElementsUserState;
        newState.locationError = this.locationError;
        newState.workListState = this.workListState;
        newState.isNewEntity = this.isNewEntity;
        newState.timerState = _.isNil(this.timerState) ? this.timerState : this.timerState.clone();
        newState.isFirstFlow = this.isFirstFlow;
        newState.isDraft = this.isDraft;
        newState.wizardCompletionInProgress = this.wizardCompletionInProgress;
        newState.currentPageEnteredAt = this.currentPageEnteredAt;
        return newState;
    }

    getWorkContext() {
        return {};
    }

    getEntity() {
        throw new Error("getEntity should be overridden");
    }

    getEntityType() {
        throw new Error("getEntityType should be overridden");
    }

    getEntityContext() {
        return {};
    }

    // Rule errors on a segmented capture chooser stay hidden while the page is filled and show on NEXT.
    _applyCaptureChooserRuleErrors(context) {
        applyCaptureChooserRuleErrors(this, context);
    }

    handleValidationResult(validationResult) {
        validationResult = deferCaptureChooserRuleError(this, validationResult);
        _.remove(this.validationResults, (existingValidationResult) => {
            // An Inference-typed failure is raised and cleared by the service that owns it, and by
            // contract must not be regenerated — or removed — by a rule cycle. Every page entry
            // re-emits a success for each element on it; letting that erase the failure is what made
            // PREVIOUS -> NEXT a universal unblock, with the no-retry guard then suppressing the
            // re-raise. The service's own clearers (_clearInferenceValidation,
            // removeHiddenFormValidationResults, removeResultsForEmptyFormElementGroup) mutate
            // validationResults directly, so they still clear it.
            if (existingValidationResult.validationType === ValidationResult.ValidationTypes.Inference
                && validationResult.success) {
                return false;
            }
            const formIdentifierMatch = existingValidationResult.formIdentifier === validationResult.formIdentifier;
            const questionGroupIndexMatch = 
                _.isNil(existingValidationResult.questionGroupIndex) || 
                _.isNil(validationResult.questionGroupIndex) || 
                existingValidationResult.questionGroupIndex === validationResult.questionGroupIndex;
            return formIdentifierMatch && questionGroupIndexMatch;
        });
        if (!validationResult.success) {
            this.validationResults.push(validationResult);
        }
    }

    removeHiddenFormValidationResults(hiddenFormElementStatus) {
        this.validationResults = _.differenceWith(this.validationResults, hiddenFormElementStatus, (a, b) => a.formIdentifier === b.uuid && a.questionGroupIndex === b.questionGroupIndex);
    }

    handleValidationResults(validationResults, context) {
        if (context.get(SettingsService).getSettings().devSkipValidation) {
            return;
        }

        validationResults.forEach((validationResult) => {
            this.handleValidationResult(validationResult);
        });
    }

    moveNext() {
        const now = Date.now();
        if (this.currentPageEnteredAt && this.formElementGroup) {
            logFormPageDuration(this.formElementGroup.name, now - this.currentPageEnteredAt);
        }
        this.currentPageEnteredAt = now;
        this.wizard.moveNext();
        this.formElementGroup = this.formElementGroup.next();
        if (this.isFirstFlow && !this.isDraft) {
            if (_.isNil(this.timerState)) {
                this.timerState = new TimerState(this.formElementGroup.startTime, this.formElementGroup.stayTime, !this.formElementGroup.timed);
            } else {
                this.timerState.resetForNextPage(this.formElementGroup);
            }
        }
    }

    movePrevious() {
        if (this.isFirstFlow && this.timerState && !this.isDraft) {
            if (this.timerState.isPreviousNotAllowed(this.formElementGroup)) return;
            else this.timerState.resetForPrevious();
        }
        this.currentPageEnteredAt = Date.now();
        this.wizard.movePrevious();
        this.formElementGroup = this.formElementGroup.previous();
    }

    get observationsHolder() {
        throw Error('observationsHolder Should be overridden');
    }

    get hasValidationError() {
        return this.validationResults.some((validationResult) => !validationResult.success);
    }

    removeNonRuleValidationErrors() {
        _.remove(this.validationResults, (validationResult) => validationResult.formIdentifier === BaseEntity.fieldKeys.EXTERNAL_RULE)
    }

    removeRuleValidationErrors() {
        _.remove(this.validationResults, (validationResult) => _.isEmpty(validationResult.formIdentifier))
    }

    handlePrevious(action, context) {
        this.movePrevious();

        const formElementStatuses = ObservationsHolderActions.updateFormElements(this.formElementGroup, this, context);
        this.observationsHolder.removeNonApplicableObs(this.formElementGroup.getFormElements(), this.filteredFormElements);

        if (this.hasNoFormElements() && !this.wizard.isFirstPage()) {
            General.logDebug("AbstractDataEntryState", "handlePrevious - No form elements here. Moving to previous screen");
            this.removeResultsForEmptyFormElementGroup();
            return this.handlePrevious(action, context);
        }
        const formElementRuleValidationErrors = ObservationsHolderActions.getRuleValidationErrors(formElementStatuses);
        this.handleValidationResults(formElementRuleValidationErrors, context);
        if (!(_.isNil(action) || _.isNil(action.cb)))
            action.cb(this);
        return this;
    }

    handleSummaryPage(action, context) {
        while (!this.wizard.isLastPage() && !this.anyFailedResultForCurrentFEG()) {
            const currentPageBeforeNext = this.wizard.currentPage;
            this.handleNext(action, context);
            //if last feg has no visible form elements, handleNext moves previous to feg with visible form elements
            //and as a result, the isLastPage() condition is never satisfied causing an infinite loop
            if (!(this.wizard.currentPage > currentPageBeforeNext)) break;
        }
        // after the last page one more next to go to SR page
        if (this.wizard.isLastPage() && !this.anyFailedResultForCurrentFEG()) {
            this.handleNext(action, context);
        }
        return this;
    }

    // avni-client#2086 (A): pressing Summary does not jump to the summary - it advances the wizard one
    // page at a time to the end, running each page's rule evaluation on the way, because those pages'
    // rules produce the decisions and visit schedules the summary needs. So the cost scales with pages
    // REMAINING, which is why Summary from an early page is slower than from the last one. Marked per
    // page so that claim is measured rather than asserted.
    async handleSummaryPageAsync(action, context) {
        const _tWalk = Date.now();
        let _pages = 0;
        Perf.mark("summary.walk.begin", () => ({fromPage: this.wizard.currentPage}));
        while (!this.wizard.isLastPage() && !this.anyFailedResultForCurrentFEG()) {
            const currentPageBeforeNext = this.wizard.currentPage;
            const _tPage = Date.now();
            await this.handleNextAsync(action, context);
            _pages++;
            Perf.mark("summary.walk.page", () => ({page: currentPageBeforeNext, ms: Date.now() - _tPage}));
            //if last feg has no visible form elements, handleNext moves previous to feg with visible form elements
            //and as a result, the isLastPage() condition is never satisfied causing an infinite loop
            if (!(this.wizard.currentPage > currentPageBeforeNext)) break;
        }
        // after the last page one more next to go to SR page
        if (this.wizard.isLastPage() && !this.anyFailedResultForCurrentFEG()) {
            await this.handleNextAsync(action, context);
            _pages++;
        }
        Perf.mark("summary.walk.end", () => ({pages: _pages, ms: Date.now() - _tWalk}));
        return this;
    }

    _handleNextInternal1(context) {
        const ruleService = context.get(RuleEvaluationService);
        const validationResults = this.validateEntity(context);
        const formElementGroupValidations = this.formElementGroup.validate(this.observationsHolder, this.filteredFormElements);
        const databaseValidations = this.validationResults.filter((x) => x.validationType === ValidationResult.ValidationTypes.Database);
        // validate() can emit success+failure for one key; failures sort first so the dedup keeps them.
        const allValidationResults = _.uniqWith(
            _.sortBy([...validationResults, ...formElementGroupValidations, ...databaseValidations], 'success'),
            AbstractDataEntryState.hasSameValidationKey);
        this._updateOldFormElementGroupValidations(allValidationResults, context);
        applyCaptureChooserRuleErrors(this, context);

        if (EnvironmentConfig.goToLastPageOnNext()) {
            while (!this.wizard.isLastPage()) {
                this.moveNext();
            }
        }
        return ruleService;
    }

    _handleNextInternal2(action, context) {
        if (action.popVerificationVew)
            action.popVerificationVewFunc();
        this.moveNext();
        const formElementStatuses = ObservationsHolderActions.updateFormElements(this.formElementGroup, this, context);
        this.observationsHolder.removeNonApplicableObs(this.formElementGroup.getFormElements(), this.filteredFormElements);
        this.observationsHolder.updatePrimitiveCodedObs(this.filteredFormElements, formElementStatuses);
        if (ObservationsHolderActions.hasQuestionGroupWithValueInElementStatus(formElementStatuses, this.formElementGroup.getFormElements())) {
            ObservationsHolderActions.updateFormElements(this.formElementGroup, this, context);
        }
        if (this.hasNoFormElements()) {
            General.logDebug("AbstractDataEntryState", "handleNext - No form elements here. Moving to next screen");
            this.removeResultsForEmptyFormElementGroup();
            return this.handleNext(action, context);
        }
        const formElementRuleValidationErrors = ObservationsHolderActions.getRuleValidationErrors(formElementStatuses);
        this.handleValidationResults(formElementRuleValidationErrors, context);
        if (_.isFunction(action.movedNext)) action.movedNext(this);
        return this;
    }

    async _handleNextInternal2Async(action, context) {
        if (action.popVerificationVew)
            action.popVerificationVewFunc();
        this.moveNext();
        const formElementStatuses = ObservationsHolderActions.updateFormElements(this.formElementGroup, this, context);
        this.observationsHolder.removeNonApplicableObs(this.formElementGroup.getFormElements(), this.filteredFormElements);
        this.observationsHolder.updatePrimitiveCodedObs(this.filteredFormElements, formElementStatuses);
        if (ObservationsHolderActions.hasQuestionGroupWithValueInElementStatus(formElementStatuses, this.formElementGroup.getFormElements())) {
            ObservationsHolderActions.updateFormElements(this.formElementGroup, this, context);
        }
        if (this.hasNoFormElements()) {
            General.logDebug("AbstractDataEntryState", "handleNext - No form elements here. Moving to next screen");
            this.removeResultsForEmptyFormElementGroup();
            return this.handleNextAsync(action, context);
        }
        const formElementRuleValidationErrors = ObservationsHolderActions.getRuleValidationErrors(formElementStatuses);
        this.handleValidationResults(formElementRuleValidationErrors, context);
        if (_.isFunction(action.movedNext)) action.movedNext(this);
        return this;
    }

    handleNext(action, context) {
        this._handleNextInternal1(context);

        const ruleService = context.get(RuleEvaluationService);
        if (this.anyFailedResultForCurrentFEG()) {
            if (!_.isNil(action.validationFailed)) action.validationFailed(this);
            return this;
        } else if (!action.popVerificationVew && !_.isNil(action.phoneNumberObservation)) {
            action.verifyPhoneNumber(action.phoneNumberObservation);
            return this;
        } else if (this.wizard.isLastPage()) {
            this.moveToLastPageWithFormElements(action, context);
            this.removeNonRuleValidationErrors();
            //remove the older rule validation error before validating the form again.
            this.removeRuleValidationErrors();
            const validationResults = this.validateEntityAgainstRule(ruleService);
            this._handleLastPageValidationResults(validationResults, context, ruleService, action);
            return this;
        }
        return this._handleNextInternal2(action, context);
    }

    async handleNextAsync(action, context) {
        this._handleNextInternal1(context);

        const ruleService = context.get(RuleEvaluationService);
        if (this.anyFailedResultForCurrentFEG()) {
            if (!_.isNil(action.validationFailed)) action.validationFailed(this);
            return this;
        } else if (!action.popVerificationVew && !_.isNil(action.phoneNumberObservation)) {
            action.verifyPhoneNumber(action.phoneNumberObservation);
            return this;
        } else if (this.wizard.isLastPage()) {
            this.moveToLastPageWithFormElements(action, context);
            this.removeNonRuleValidationErrors();
            //remove the older rule validation error before validating the form again.
            this.removeRuleValidationErrors();
            const validationResults = await this.validateEntityAgainstRuleAsync(ruleService);
            await this._handleLastPageValidationResultsAsync(validationResults, context, ruleService, action);
            return this;
        }
        await this._handleNextInternal2Async(action, context);
        return this;
    }

    _handleLastPageValidationResults(validationResults, context, ruleService, action) {
        this.handleValidationResults(validationResults, context);
        let decisions, checklists, nextScheduledVisits;
        if (ValidationResult.hasValidationError(this.validationResults)) {
            this.reportRulesSkippedByNonRuleFailure(validationResults);
        } else {
            decisions = this.executeRule(ruleService, context);
            checklists = this.getChecklists(ruleService, context);
            nextScheduledVisits = this.getNextScheduledVisits(ruleService, context);
            this.workListState = new WorkListState(this.updateWorkLists(ruleService, this.workListState.workLists, nextScheduledVisits, context), () => this.getWorkContext());
        }
        action.completed(this, decisions, validationResults, checklists, nextScheduledVisits, action.fromSDV);
    }

    async _handleLastPageValidationResultsAsync(validationResults, context, ruleService, action) {
        this.handleValidationResults(validationResults, context);
        let decisions, checklists, nextScheduledVisits;
        if (ValidationResult.hasValidationError(this.validationResults)) {
            this.reportRulesSkippedByNonRuleFailure(validationResults);
        } else {
            decisions = await this.executeRule(ruleService, context);
            checklists = this.getChecklists(ruleService, context);
            nextScheduledVisits = this.getNextScheduledVisits(ruleService, context);
            this.workListState = new WorkListState(this.updateWorkLists(ruleService, this.workListState.workLists, nextScheduledVisits, context), () => this.getWorkContext());
        }
        action.completed(this, decisions, validationResults, checklists, nextScheduledVisits, action.fromSDV);
    }

    // Skipping rules is meant for a failing Validation rule; any other failure here saves the entity without its decisions and visits.
    reportRulesSkippedByNonRuleFailure(ruleValidationResults) {
        const ruleKeys = _.map(ruleValidationResults, 'formIdentifier');
        const others = _.filter(this.validationResults, (vr) => !vr.success && !_.includes(ruleKeys, vr.formIdentifier));
        if (_.isEmpty(others)) return;
        const keys = others.map((vr) => `${vr.formIdentifier}(${vr.messageKey})`).join(', ');
        General.logWarn('AbstractDataEntryState', `Rules skipped on ${this.getEntityType()} by non-rule failures: ${keys}`);
        ErrorUtil.notifyBugsnag(new Error(`Decision and visit schedule rules skipped on ${this.getEntityType()} by non-rule failures: ${keys}`), 'AbstractDataEntryState');
    }

    updateWorkLists(ruleService, oldWorkLists, nextScheduledVisits, context) {
        if (_.isNil(oldWorkLists))
            return null;
        const returnToSource = returnsToSource(oldWorkLists);
        let workLists = oldWorkLists;
        let currentWorkItem = workLists.getCurrentWorkItem();
        if (currentWorkItem.type === WorkItem.type.REGISTRATION) {
            const subjectType = context.get(EntityService).findByKey('name', currentWorkItem.parameters.subjectTypeName, SubjectType.schema.name);
            if (subjectType.isHousehold()) {
                workLists = this._addItemsToWorkList(workLists);
            }
        }
        if (!_.isEmpty(nextScheduledVisits)) {
            workLists = this._addNextScheduledVisitToWorkList(workLists, nextScheduledVisits, context);
        }

        // Run the WorkListUpdation rule first so anything the rule queues (e.g. a SHARE work item)
        // takes precedence over the default "register another of the same type" fallback below.
        workLists = ruleService.updateWorkLists(workLists, {entity: this.getEntity()}, this.getEntityType());
        if (returnToSource) keepReturnToSource(workLists);

        if (!workLists.peekNextWorkItem()) {
            if (currentWorkItem.type === WorkItem.type.REGISTRATION) {
                workLists.addItemsToCurrentWorkList(new WorkItem(General.randomUUID(), WorkItem.type.REGISTRATION, {subjectTypeName: currentWorkItem.parameters.subjectTypeName}));
            } else if (currentWorkItem.type === WorkItem.type.ADD_MEMBER) {
                workLists.addItemsToCurrentWorkList(new WorkItem(General.randomUUID(), WorkItem.type.ADD_MEMBER, {...currentWorkItem.parameters}));
            }
        }

        return workLists;
    }

    _updateOldFormElementGroupValidations(allValidationResults, context) {
        _.remove(this.validationResults, (validationResult) => validationResult.validationType === ValidationResult.ValidationTypes.Form)
        const allRuleValidationResults = _.unionWith(this.validationResults, allValidationResults, AbstractDataEntryState.hasSameValidationKey);
        this.handleValidationResults(allRuleValidationResults, context);
    }

    _addItemsToWorkList(workLists) {
        const {totalMembers, subjectUUID} = this.getWorkContext();
        let householdItemsInWorkList = 1;
        while (householdItemsInWorkList < totalMembers) {
            householdItemsInWorkList += 1;
            workLists.addItemsToCurrentWorkList(new WorkItem(General.randomUUID(), WorkItem.type.HOUSEHOLD, {
                saveAndProceedLabel: 'saveAndAddMember',
                household: `${householdItemsInWorkList} of ${totalMembers}`,
                headOfHousehold: false,
                currentMember: householdItemsInWorkList,
                groupSubjectUUID: subjectUUID,
                message: 'newMemberAddedMsg',
                totalMembers,
            }));
        }
        return workLists;
    }

    _addNextScheduledVisitToWorkList(workLists: WorkLists, nextScheduledVisits, context): WorkLists {
        if (_.isEmpty(nextScheduledVisits)) return workLists;

        const applicableScheduledVisits = _.filter(nextScheduledVisits, (visit) => {
            return moment().isBetween(visit.earliestDate, visit.maxDate, 'day', '[]');
        });
        const getProgramUUIDFromVisit = (visit) => visit.programEnrolment && visit.programEnrolment.uuid || undefined;
        _.forEach(applicableScheduledVisits, (applicableScheduledVisit) => {
            const parameters = _.merge({}, this.getWorkContext(), applicableScheduledVisit, {programEnrolmentUUID: getProgramUUIDFromVisit(applicableScheduledVisit)});
            const sameVisitTypeExists = workLists.currentWorkList.workItems.find(
                (workItem) => {
                    const {programEnrolmentUUID, encounterType} = workItem.parameters;
                    return programEnrolmentUUID === parameters.programEnrolmentUUID && encounterType === parameters.encounterType;
                });
            if (sameVisitTypeExists) return;

            if (!this._hasPerformVisitPrivilegeOnScheduledVisit(parameters, context)) {
                General.logDebug('ADES._addNextScheduledVisitToWorkList', `Not adding ${parameters.encounterType} to worklist as user does not have required privilege.`);
                return;
            }

            const workItemType = WorkItem.type[parameters.programEnrolmentUUID ? 'PROGRAM_ENCOUNTER' : 'ENCOUNTER'];
            workLists.addItemsToCurrentWorkList(new WorkItem(General.randomUUID(), workItemType, parameters));
        });
        return workLists;
    }

    _hasPerformVisitPrivilegeOnScheduledVisit(worklistItemParameters, context) {
        const {encounterType, programName, programEnrolmentUUID} = worklistItemParameters;
        const encounterTypeUuid = _.get(context.get(EntityService).findByKey('name', encounterType, EncounterType.schema.name), "uuid");

        if (_.isNil(encounterTypeUuid)) {
            General.logWarn("AbstractDataEntryState", `EncounterType with name ${encounterType} not found.`)
            return false;
        }

        let performVisitCriteria;
        if (programEnrolmentUUID) {
            const programEnrolment = context.get(EntityService).findByUUID(programEnrolmentUUID, ProgramEnrolment.schema.name);
            let programUuid;
            if (!_.isNil(programEnrolment)) {
                programUuid = _.get(programEnrolment, 'program.uuid');
            } else { // programEnrolment not available/persisted yet - Assume current program.
                programUuid = _.get(context.get(ProgramService).allPrograms().find((program) => program.name === programName), 'uuid');
            }
            performVisitCriteria = `privilege.name = '${Privilege.privilegeName.performVisit}' AND privilege.entityType = '${Privilege.privilegeEntityType.encounter}' AND programUuid = '${programUuid}'`;
        } else {
            performVisitCriteria = `privilege.name = '${Privilege.privilegeName.performVisit}' AND privilege.entityType = '${Privilege.privilegeEntityType.encounter}' AND programUuid = null`;
        }
        const allowedEncounterTypeUuidsForPerformVisit = context.get(PrivilegeService).allowedEntityTypeUUIDListForCriteria(performVisitCriteria, `${worklistItemParameters.programEnrolmentUUID ? 'programEncounterTypeUuid' : 'encounterTypeUuid'}`);
        return allowedEncounterTypeUuidsForPerformVisit.includes(encounterTypeUuid);
    }

    moveToLastPageWithFormElements(action, context) {
        General.logDebug("AbstractDataEntryState", "moveToLastPageWithFormElements");
        while (this.hasNoFormElements() && !this.wizard.isFirstPage()) {
            this.removeResultsForEmptyFormElementGroup();
            this.handlePrevious(action, context);
        }
    }

    validateEntityAgainstRule(ruleService) {
        return [];
    }

    async validateEntityAgainstRuleAsync(ruleService) {
        return Promise.resolve([]);
    }

    executeRule(ruleService, context) {
        return {enrolmentDecisions: [], encounterDecisions: [], registrationDecisions: []};
    }

    getChecklists(ruleService, context) {
        return null;
    }

    validateEntity(context) {
        throw Error('validateEntity Should be overridden');
    }

    static getValidationError(state, formElementIdentifier) {
        return _.find(state.validationResults, (validationResult) => validationResult.formIdentifier === formElementIdentifier);
    }

    static hasValidationError(state, formElementIdentifier) {
        const validationError = AbstractDataEntryState.getValidationError(state, formElementIdentifier);
        return !_.isNil(validationError);
    }

    static hasSameValidationKey(a, b) {
        return a.formIdentifier === b.formIdentifier && a.questionGroupIndex === b.questionGroupIndex;
    }

    hasStaticFieldError() {
        return _.some(this.validationResults, (validationResult) =>
            !validationResult.success && _.includes(this.staticFormElementIds, validationResult.formIdentifier));
    }

    anyFailedResultForCurrentFEG() {
        const formUUIDs = _.union(this.formElementGroup.formElementIds, this.staticFormElementIds);
        const failed = _.filter(this.validationResults, (validationResult) =>
            validationResult.success === false && formUUIDs.indexOf(validationResult.formIdentifier) !== -1);
        if (failed.length > 0) {
            // Triage line: names exactly which stored error is refusing page navigation.
            General.logDebug('AbstractDataEntryState',
                `navigation BLOCKED on FEG '${this.formElementGroup.name}' by: ` + failed.map(vr =>
                    `${vr.formIdentifier}[${vr.questionGroupIndex}] type=${vr.validationType} msg=${vr.messageKey}`).join('; '));
        }
        return failed.length > 0;
    }

    get staticFormElementIds() {
        return [];
    }

    setState(validationResults, formElementGroup, wizard, isNewEntity, filteredFormElements, formElementsUserState, workLists, timerSate, isFirstFlow, isDraft) {
        this.validationResults = validationResults;
        this.formElementGroup = formElementGroup;
        this.wizard = wizard;
        this.isNewEntity = isNewEntity;
        this.filteredFormElements = filteredFormElements;
        this.formElementsUserState = formElementsUserState;
        this.workListState = new WorkListState(workLists, () => this.getWorkContext());
        this.timerState = timerSate;
        this.isFirstFlow = isFirstFlow;
        this.isDraft = isDraft;
    }

    hasNoFormElements() {
        return _.isEmpty(this.filteredFormElements);
    }

    // A page with no visible elements cannot carry a valid error; purge results stored while it
    // was visible earlier in the session (e.g. a row-count rule) so they cannot strand the wizard
    // on a page it is skipping.
    removeResultsForEmptyFormElementGroup() {
        const formElementIds = this.formElementGroup.formElementIds;
        _.remove(this.validationResults, (validationResult) => formElementIds.indexOf(validationResult.formIdentifier) !== -1);
    }


    getNextScheduledVisits(ruleService, context) {
        return null;
    }

    getEffectiveDataEntryDate() {
        throw Error('This method should be overridden');
    }

    validateLocation(location, validationKey, context) {
        const userInfoService = context.get(UserInfoService);
        const settings = userInfoService.getUserSettings();
        if (settings.trackLocation !== true || !_.isNil(location) || _.isNil(this.locationError)) {
            return ValidationResult.successful(validationKey);
        }
        switch (this.locationError.code) {
            case Geo.ErrorCodes.SETTINGS_NOT_SATISFIED:
            case Geo.ErrorCodes.PERMISSION_DENIED:
                return ValidationResult.failure(validationKey, "giveLocationPermissions");
            case Geo.ErrorCodes.PERMISSION_NEVER_ASK_AGAIN:
                return ValidationResult.failure(validationKey, "giveLocationPermissionFromSettings");
            case Geo.ErrorCodes.TIMEOUT:
            case Geo.ErrorCodes.POSITION_UNAVAILABLE:
            case Geo.ErrorCodes.PLAY_SERVICE_NOT_AVAILABLE:
            case Geo.ErrorCodes.INTERNAL_ERROR:
                return ValidationResult.failure(validationKey, "locationNotFound");
            case Geo.ErrorCodes.REQUEST_PENDING:
                return ValidationResult.failure(validationKey, "waitingForLocation");
            default:
                return ValidationResult.successful(validationKey);
        }
    }

    getEntityResultSetByType(context) {
        return []
    }

    /**
     * @param entity, should be one of individual or programEnrolment
     * @param newlyScheduledEncounter, the encounter that has to be checked for already being present
     * @returns {boolean} indicating whether the entity already has an encounter same as newlyScheduledEncounter scheduled for it
     */
    isAlreadyScheduled(entity, newlyScheduledEncounter) {
        //paranoid code
        if (_.isNil(entity)
            || _.isEmpty(entity.getSchemaName())
            || (entity.getSchemaName() !== Individual.schema.name && entity.getSchemaName() !== ProgramEnrolment.schema.name)
            || _.isNil(entity.everScheduledEncountersOfType)) return false;

        return _.some(entity.everScheduledEncountersOfType(newlyScheduledEncounter.encounterType), (alreadyScheduledEncounter) => {
            return General.datesAreSame(newlyScheduledEncounter.earliestDate, alreadyScheduledEncounter.earliestVisitDateTime) && General.datesAreSame(newlyScheduledEncounter.maxDate, alreadyScheduledEncounter.maxVisitDateTime) && newlyScheduledEncounter.name === alreadyScheduledEncounter.name;
        });
    }
}

export default AbstractDataEntryState;
