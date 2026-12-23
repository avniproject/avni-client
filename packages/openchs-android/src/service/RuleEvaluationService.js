import Service from "../framework/bean/Service";
import _ from "lodash";
import lodash from "lodash";
import BaseService from "./BaseService";
import * as models from 'avni-models';
import {
    ChecklistDetail,
    Encounter,
    EntityRule,
    FormElementStatus,
    Individual,
    Observation,
    OrganisationConfig,
    ProgramEncounter,
    ProgramEnrolment,
    Rule,
    RuleFailureTelemetry
} from 'avni-models';
import {
    common,
    encounterDecision,
    familyRegistrationDecision,
    individualRegistrationDecision,
    motherCalculations,
    programEncounterDecision,
    programEnrolmentDecision,
    RuleRegistry
} from "avni-health-modules";
import ConceptService from "./ConceptService";
import ProgramEncounterService from "./program/ProgramEncounterService";
import ProgramEnrolmentService from "./ProgramEnrolmentService";
import FormMappingService from "./FormMappingService";
import General from "../utility/General";
import Perf from "../utility/perf";
import RuleService from "./RuleService";
import IndividualService from "./IndividualService";
import EncounterService from "./EncounterService";
import EntityService from "./EntityService";
import * as rulesConfig from "rules-config";
import {ActionEligibilityResponse} from "rules-config";
import {dataEntryRefusal} from "./consent/ConsentGuard";
import moment from "moment";
import GroupSubjectService from "./GroupSubjectService";
import ProgramService from "./program/ProgramService";
import individualServiceFacade from "./facade/IndividualServiceFacade";
import addressLevelServiceFacade from "./facade/AddressLevelServiceFacade";
import downloadableContentFacade from "./facade/DownloadableContentFacade";
import MessageService from './MessageService';
import {Groups, ReportCardResult, NestedReportCardResult, RuleDependency} from "openchs-models";
import {JSONStringify} from "../utility/JsonStringify";
import UserInfoService from "./UserInfoService";
import PrivilegeService from './PrivilegeService';
import AuthService from "./AuthService";
import {BlockReason, isGuidedCameraKeyValue} from "../model/CaptureGuidance";
import EdgeModelService from "./EdgeModelService";
import MediaService from "./MediaService";

const GlobalRuleUUID = "8ae72815-5670-40a4-b8b6-e457d0dff8ad";

function getImports(globalFn) {
    return {rulesConfig, common, lodash, moment, motherCalculations, log: console.log, globalFn};
}

function executeLineListFunction(lineListFunction, reportCard, saveFailedRules) {
    try {
        return lineListFunction();
    } catch (e) {
        General.logDebug("Rule-Failure", `LineList function failed for ReportCard: ${reportCard.name}, ${reportCard.uuid}`);
        General.logDebug("Rule-Failure", e);
        saveFailedRules(e, reportCard.uuid, '', 'ReportCard', reportCard.uuid, null, null);
        return [];
    }
}

// Both count-related methods together, so an incidental count() on a rule's own result object is not read as a collection (#2075).
function isSqliteCollection(queryResult) {
    return typeof queryResult.count === 'function' && typeof queryResult.canCountInSql === 'function';
}

function getGlobalRuleFunction(ruleService) {
    const globalRuleDependency = ruleService.findByUUID(GlobalRuleUUID, RuleDependency.schema.name);
    if (!_.isNil(globalRuleDependency)) {
        try {
            return eval(globalRuleDependency.code);
        } catch (e) {
            General.logDebug("RuleEvaluationService", "Global Rule failed");
            General.logError("RuleEvaluationService", e);
            ruleService.saveFailedRules(e, GlobalRuleUUID, null, 'GlobalRule', GlobalRuleUUID, null, null);
        }
        return null;
    }
}

@Service("ruleEvaluationService")
class RuleEvaluationService extends BaseService {
    constructor(db, context) {
        super(db, context);
        this.getEntityDecision = this.getEntityDecision.bind(this);

        //this is deprecated
        global.ruleServiceLibraryInterfaceForSharingModules = this.getRuleServiceLibraryInterfaceForSharingModules();
    }

    init() {
        this.entityRulesMap = new Map([['Individual', new EntityRule(individualRegistrationDecision)],
            ['Family', new EntityRule(familyRegistrationDecision)],
            ['Encounter', new EntityRule(encounterDecision)],
            ['ProgramEnrolment', new EntityRule(programEnrolmentDecision)],
            ['ProgramEncounter', new EntityRule(programEncounterDecision)],]);

        this.entityFormMap = new Map([
            ['Individual', (individual) => this.formMappingService.findRegistrationForm(individual.subjectType)],
            ['Encounter', (encounter) => this.formMappingService.findFormForEncounterType(encounter.encounterType, Encounter.schema.name, encounter.individual.subjectType)],
            ['ProgramEnrolment', (programEnrolment) => this.formMappingService.findFormForProgramEnrolment(programEnrolment.program, programEnrolment.individual.subjectType)],
            ['ProgramExit', (programEnrolment) => this.formMappingService.findFormForProgramExit(programEnrolment.program, programEnrolment.individual.subjectType)],
            ['ProgramEncounter', (programEncounter) => this.formMappingService.findFormForEncounterType(programEncounter.encounterType, ProgramEncounter.schema.name, programEncounter.programEnrolment.individual.subjectType)],
            ['ChecklistItem', (checklistItem) => checklistItem.detail.form],
            ['ProgramEncounterCancellation', (programEncounter) => this.formMappingService.findFormForCancellingEncounterType(programEncounter.encounterType, programEncounter.programEnrolment.program, programEncounter.programEnrolment.individual.subjectType)],
            ['IndividualEncounterCancellation', (individualEncounter) => this.formMappingService.findFormForCancellingEncounterType(individualEncounter.encounterType, null, individualEncounter.individual.subjectType)]
        ]);
        this.entityRulesMap.forEach((entityRule, key) => {
            entityRule.setFunctions(entityRule.ruleFile);
        });
        this.I18n = this.getService(MessageService).getI18n();
        this.formMappingService = this.getService(FormMappingService);
        this.conceptService = this.getService(ConceptService);
        this.groupSubjectService = this.getService(GroupSubjectService);
        this.services = {
            individualService: individualServiceFacade,
            addressLevelService: addressLevelServiceFacade,
            downloadableContent: downloadableContentFacade,
            edgeModelService: this.getService(EdgeModelService),
            mediaService: this.getService(MediaService),
            ruleService: this.getService(RuleService),
        };
        this.globalRuleFunction = getGlobalRuleFunction(this);
    }

    getIndividualUUID(entity, entityName) {
        if (_.isNil(entity)) return null;
        switch (entityName) {
            case 'Individual':
                return entity.uuid;
            case 'ProgramEnrolment':
                return entity.individual.uuid;
            case 'ProgramEncounter':
                return entity.programEnrolment.individual.uuid;
            case 'Encounter':
                return entity.individual.uuid;
            case 'WorkList':
                return entity.getCurrentWorkItem().id;
            default:
                return "entity not mapped";
        }
    };

    async getEntityDecision(form, entity, context, entityName, entityContext) {
        const defaultDecisions = {
            "enrolmentDecisions": [],
            "encounterDecisions": [],
            "registrationDecisions": []
        };
        const trimDecisionsMap = (decisionsMap) => {
            const trimmedDecisions = {};
            _.forEach(decisionsMap, (decisions, decisionType) => {
                trimmedDecisions[decisionType] = _.reject(decisions, _.isEmpty);
            });
            return trimmedDecisions;
        };

        if ([form, entity].some(_.isEmpty)) return defaultDecisions;
        const rulesFromTheBundle = this.getAllRuleItemsFor(form, "Decision", "Form");

        if (!_.isNil(form.decisionRule) && !_.isEmpty(_.trim(form.decisionRule))) {
            const individualUUID = this.getIndividualUUID(entity, entityName);
            try {
                let ruleServiceLibraryInterfaceForSharingModules = this.getRuleServiceLibraryInterfaceForSharingModules();
                const ruleFunc = eval(form.decisionRule);
                // Rule may be async (e.g. when it calls params.services.edgeModelService.runInference)
                const ruleDecisions = await this.runEvalRule(ruleFunc, {
                    params: _.merge({decisions: defaultDecisions, entity, entityContext}, this.getCommonParams()),
                    imports: getImports(this.globalRuleFunction)
                }, `decision:${form.uuid}`);
                const decisionsMap = this.validateDecisions(ruleDecisions, form.uuid, individualUUID);
                const trimmedDecisions = trimDecisionsMap(decisionsMap);
                General.logDebug("RuleEvaluationService", trimmedDecisions);
                return trimmedDecisions;
            } catch (e) {
                General.logDebug("RuleEvaluationService", `form.uuid: ${form.uuid} entityName: ${entityName}`);
                this.saveFailedRules(e, form.uuid, individualUUID,
                    'Decision', form.uuid, entityName, entity.uuid);
            }
        } else {
            const decisionsMap = rulesFromTheBundle.reduce((decisions, rule) => {
                const d = this.runRuleAndSaveFailure(rule, entityName, entity, decisions, new Date(), context, entityContext);
                return this.validateDecisions(d, rule.uuid, this.getIndividualUUID(entity, entityName));
            }, defaultDecisions);
            const trimmedDecisions = trimDecisionsMap(decisionsMap);
            General.logDebug("RuleEvaluationService", trimmedDecisions);
            return trimmedDecisions;
        }
        return defaultDecisions;
    }

    getRuleServiceLibraryInterfaceForSharingModules() {
        return {
            log: console.log,
            common,
            motherCalculations,
            models
        };
    }

//this is required because we check for the concept name after generating decisions
    validateDecisions(decisionsMap, ruleUUID, individualUUID) {
        return _.merge(..._.map(decisionsMap, (decisions, decisionType) => {
            return {
                [decisionType]: decisions
                    .filter(decision => this.checkConceptForRule(decision.name, ruleUUID, individualUUID))
                    .map(decision => this.filterValues(decision, ruleUUID, individualUUID))
            }
        }));
    }

    filterValues(decision, ruleUUID, individualUUID) {
        const nameConcept = this.conceptService.findConcept(decision.name);
        const values = _.flatten([decision.value]);
        decision.value = nameConcept.datatype !== 'Coded' ? decision.value : values.filter(conceptName => this.checkConceptForRule(conceptName, ruleUUID, individualUUID));
        return decision;
    }

    checkConceptForRule(conceptName, ruleUUID, individualUUID) {
        try {
            this.conceptService.findConcept(conceptName);
            return true;
        } catch (error) {
            this.saveFailedRules(error, ruleUUID, individualUUID,
                'Validation', ruleUUID, 'Individual', individualUUID);
            return false;
        }
    }

    async getDecisions(entity, entityName, context, entityContext = {}) {
        const formMapKey = _.get(context, 'usage') === 'Exit' ? 'ProgramExit' : entityName;
        const form = this.entityFormMap.get(formMapKey)(entity);
        return await this.getEntityDecision(form, entity, context, entityName, entityContext);
    }

    updateWorkLists(workLists, context, entityName) {
        const orgConfig = this.findOnly(OrganisationConfig.schema.name);
        if (_.isEmpty(orgConfig)) return workLists;
        const worklistUpdationRule = orgConfig.worklistUpdationRule;
        if (!_.isNil(worklistUpdationRule) && !_.isEmpty(_.trim(worklistUpdationRule))) {
            try {
                const ruleFunc = eval(worklistUpdationRule);
                return ruleFunc({
                    params: _.merge({context, workLists}, this.getCommonParams()),
                    imports: {rulesConfig, common, lodash, moment, models, globalFn: this.globalRuleFunction}
                });
            } catch (e) {
                General.logDebug("Rule-Failure", `New worklist updation rule failed  ${orgConfig.uuid} `);
                this.recordWorkListUpdationFailure(e, workLists, {entityType: entityName, entityUUID: context.entity.uuid});
            }
        } else {
            const additionalRules = this.getService(RuleService).getRulesByType('WorkListUpdation');
            return _.reduce(additionalRules, (newWorkLists, rule) => this.runRuleAndSaveFailure(rule, 'WorkList', workLists, null, null, context), workLists);
        }

        return workLists;
    }

    // Records a WorkListUpdation failure with the right shape for `saveFailedRules`.
    // Two scenarios this covers:
    //   1) The rule body itself threw — pass {entityType, entityUUID} for the entity-in-scope.
    //   2) The rule returned successfully but produced an invalid work item — pass {workItem}.
    recordWorkListUpdationFailure(error, workLists, {entityType, entityUUID, workItem} = {}) {
        try {
            const orgConfig = this.findOnly(OrganisationConfig.schema.name);
            const orgConfigUuid = orgConfig ? orgConfig.uuid : '';
            this.saveFailedRules(
                error,
                orgConfigUuid,
                this.getIndividualUUID(workLists, 'WorkList'),
                'WorkListUpdation',
                orgConfigUuid,
                entityType || 'WorkList',
                _.isNil(entityUUID) ? (workItem ? workItem.id : null) : entityUUID
            );
        } catch (logErr) {
            General.logError('RuleEvaluationService', `Failed to record WorkListUpdation failure: ${logErr.message}`);
        }
    }

    runShareRule(form, entity, entityName) {
        if (_.isNil(form) || !form.hasShareRule || !form.hasShareRule()) return {};
        try {
            const ruleFunc = eval(form.shareRule);
            const result = ruleFunc({
                params: _.merge({entity, form}, this.getCommonParams()),
                imports: getImports(this.globalRuleFunction)
            });
            return _.isPlainObject(result) ? result : {};
        } catch (e) {
            General.logDebug("Rule-Failure", `ShareRule failed: ${JSONStringify(e)}`);
            this.saveFailedRules(e, form.uuid, this.getIndividualUUID(entity, entityName), 'Share', form.uuid, entityName, entity.uuid);
            return {};
        }
    }

    runSessionShareRule(shareRuleString, session, attendanceType, attendanceRecords, summary) {
        if (_.isNil(shareRuleString) || _.isEmpty(_.trim(shareRuleString))) return {};
        try {
            const ruleFunc = eval(shareRuleString);
            const result = ruleFunc({
                params: _.merge({entity: session, attendanceType, attendanceRecords, summary}, this.getCommonParams()),
                imports: getImports(this.globalRuleFunction)
            });
            return _.isPlainObject(result) ? result : {};
        } catch (e) {
            General.logDebug("Rule-Failure", `Session ShareRule failed: ${JSONStringify(e)}`);
            const attendanceTypeUuid = attendanceType ? attendanceType.uuid : null;
            this.saveFailedRules(e, attendanceTypeUuid, null, 'Share', attendanceTypeUuid, 'Session', session ? session.uuid : null);
            return {};
        }
    }

    runEditFormRule(form, entity, entityName) {
        // A person who withdrew consent gets no edits (#2288), whatever the organisation's rule says, and the rule is not run.
        const refusal = dataEntryRefusal(entity, (name) => this.getService(name));
        if (!_.isNil(refusal)) return ActionEligibilityResponse.createDisallowedResponse(refusal);
        if (_.isEmpty(form.editFormRule)) {
            return ActionEligibilityResponse.createAllowedResponse();
        } else {
            // Dedupe the rule's repeated identical SQLite reads within this single invocation
            // (same pattern as the dashboard card loop). No-op on Realm.
            const db = this.db;
            const cacheActive = db && db.isSqlite && db.beginQueryCache;
            if (cacheActive) db.beginQueryCache();
            try {
                const ruleFunc = eval(form.editFormRule);
                // Route through runEvalRule so the editFormRule emits a RulePerf timing log like other rules.
                const ruleResponse = this.runEvalRule(ruleFunc, {
                    params: _.merge({entity, form}, this.getCommonParams()),
                    imports: getImports(this.globalRuleFunction)
                }, `EditFormRule:${form.uuid}`);
                return ActionEligibilityResponse.createRuleResponse(ruleResponse);
            } catch (e) {
                General.logDebug("Rule-Failure", `EditFormRule failed: ${JSONStringify(e)}`);
                this.saveFailedRules(e, form.uuid, this.getIndividualUUID(entity, entityName), 'EditForm', form.uuid, entityName, entity.uuid);
                return ActionEligibilityResponse.createAllowedResponse();
            } finally {
                if (cacheActive) db.endQueryCache();
            }
        }
    }

    runRuleAndSaveFailure(rule, entityName, entity, ruleTypeValue, config, context, entityContext) {
        try {
            const start = Date.now();
            let result;
            if (entityName === 'WorkList') {
                ruleTypeValue = entity;
                result = rule.fn.exec(entity, context, entityContext);
            } else {
                General.logDebug("Rule-to-run", `Rule context and config: ${JSONStringify(context)}, ${JSONStringify(config)}, ${JSONStringify(entityContext)}`);
                General.logDebug("Rule-to-run", `Rule function: ${rule.name}, uuid: ${rule.uuid}, ${JSONStringify(rule.fn)}`);
                result = _.isNil(context) ?
                    rule.fn.exec(entity, ruleTypeValue, config, entityContext) :
                    rule.fn.exec(entity, ruleTypeValue, context, config, entityContext);
            }
            const elapsed = Date.now() - start;
            if (elapsed > 50) {
                General.logWarn("RulePerf", `Bundle rule ${rule.name} (${rule.uuid}) took ${elapsed}ms for ${entityName}`);
            }
            return result;
        } catch (error) {
            General.logDebug("Rule-Failure", `Rule failed: ${rule.name}, uuid: ${rule.uuid}`, error.message);
            this.saveFailedRules(error, rule.uuid, this.getIndividualUUID(entity, entityName),
                'Decision', rule.uuid, entityName, entity.uuid);
            return ruleTypeValue;
        }
    }

    failedRuleExistsInDB(ruleUUID, errorMessage, individualUUID, sourceId, entityId) {
        return this.getAll(RuleFailureTelemetry.schema.name)
            .filtered('ruleUuid=$0 AND errorMessage=$1 AND individualUuid=$2 AND sourceId=$3 AND entityId=$4',
                ruleUUID,
                errorMessage,
                individualUUID,
                sourceId,
                entityId
            ).length > 0;
    }

    saveFailedRules(error, ruleUUID, individualUUID, sourceType, sourceUUID, entityType, entityUUID) {
        if (!this.failedRuleExistsInDB(ruleUUID, error.message, individualUUID, sourceUUID, entityUUID)) {
            const entityService = this.getService(EntityService);
            let ruleFailureTelemetry = RuleFailureTelemetry.create({
                errorMessage: error.message,
                stacktrace: error.stack,
                ruleUUID: ruleUUID,
                individualUUID: individualUUID,
                sourceType: sourceType,
                sourceId: sourceUUID,
                entityType: entityType,
                entityId: entityUUID,
                appType: 'Android'
            });
            entityService.saveAndPushToEntityQueue(ruleFailureTelemetry, RuleFailureTelemetry.schema.name);
        }
    }

    //check if summary name is present in concepts
    validateSummaries(s, ruleUUID, individualUUID) {
        return s.filter(obj => this.checkConceptForRule(obj.name, ruleUUID, individualUUID))
    }

    getEnrolmentSummaryFromCore(entityName, enrolment, context) {
        try {
            return this.entityRulesMap.get(entityName).getEnrolmentSummary(enrolment, context);
        } catch (error) {
            this.saveFailedRules(error, '', this.getIndividualUUID(enrolment, entityName),
                'EnrolmentSummary', enrolment.program.uuid, entityName, enrolment.uuid);
            return [];
        }
    }

    getEnrolmentSummary(enrolment, entityName = 'ProgramEnrolment', context) {
        const program = enrolment.program;
        let rulesFromTheBundle = this.getAllRuleItemsFor(program, "EnrolmentSummary", "Program");
        if (!_.isNil(program.enrolmentSummaryRule) && !_.isEmpty(_.trim(program.enrolmentSummaryRule))) {
            return this._getEnrolmentSummaryFromEntityRule(enrolment, entityName);
        } else if (!_.isEmpty(rulesFromTheBundle)) {
            return this._getEnrolmentSummaryFromBundledRules(rulesFromTheBundle, enrolment, entityName, context);
        }
        return [];
    }

    getSubjectSummary(individual, entityName = 'Individual', context) {
        const subjectType = individual.subjectType;
        if (!_.isNil(subjectType.subjectSummaryRule) && !_.isEmpty(_.trim(subjectType.subjectSummaryRule))) {
            try {
                let ruleServiceLibraryInterfaceForSharingModules = this.getRuleServiceLibraryInterfaceForSharingModules();
                const ruleFunc = eval(subjectType.subjectSummaryRule);
                let summaries = ruleFunc({
                    params: _.merge({summaries: [], individual, context}, this.getCommonParams()),
                    imports: getImports(this.globalRuleFunction)
                });
                summaries = this.validateSummaries(summaries, subjectType.uuid, this.getIndividualUUID(individual, entityName));
                return _.map(summaries, (summary) => {
                    const concept = this.conceptService.conceptFor(summary.name);
                    return Observation.create(concept, concept.getValueWrapperFor(summary.value), summary.abnormal);
                });
            } catch (e) {
                General.logDebug("Rule-Failure",
                    `Subject Summary Rule failed for: ${subjectType.name} Subject type`);
                this.saveFailedRules(e, subjectType.uuid, this.getIndividualUUID(individual, entityName),
                    'SubjectSummary', subjectType.uuid, entityName, individual.uuid);
                return [];
            }
        }
        return [];
    }

    validatedStatuses(subjectProgramEligibilityStatuses) {
        const individualService = this.getService(IndividualService);
        const programService = this.getService(ProgramService);
        return _.filter(subjectProgramEligibilityStatuses, ({subjectUUID, programUUID}) =>
            individualService.existsByUuid(subjectUUID) && programService.existsByUuid(programUUID));
    }

    getMemberAdditionEligibilityStatus(member, group, context) {
        const subjectType = group.subjectType;
        if (_.isEmpty(subjectType.memberAdditionEligibilityCheckRule)) {
            return ActionEligibilityResponse.createAllowedResponse();
        }
        try {
            const ruleFunc = eval(subjectType.memberAdditionEligibilityCheckRule);
            let ruleResult = ruleFunc({
                params: _.merge({member, group, context}, this.getCommonParams()),
                imports: getImports(this.globalRuleFunction)
            });
            
            General.logDebug("RuleEvaluationService", `[DEBUG] Rule execution complete. Result: ${JSON.stringify(ruleResult)}`);
            return ActionEligibilityResponse.createRuleResponse(ruleResult);
        } catch (e) {
            General.logDebug("Rule-Failure",
                `Member Addition Eligibility Rule failed for: ${subjectType.name} Subject type ${e.message} ${e.stack}`);
            this.saveFailedRules(e, subjectType.uuid, this.getIndividualUUID(member, 'Individual'),
                'MemberAdditionEligibilityCheck', subjectType.uuid, 'Individual', this.getIndividualUUID(group, 'Individual'));
            return ActionEligibilityResponse.createAllowedResponse();
        }
    }

    async getSubjectProgramEligibilityStatuses(individual, programs, authToken) {
        const subjectType = individual.subjectType;
        try {
            let ruleServiceLibraryInterfaceForSharingModules = this.getRuleServiceLibraryInterfaceForSharingModules();
            const ruleFunc = eval(subjectType.programEligibilityCheckRule);
            const subjectProgramEligibilityStatuses = await ruleFunc({
                params: _.merge({individual, programs, authToken}, this.getCommonParams()),
                imports: getImports(this.globalRuleFunction)
            });
            const validStatuses = this.validatedStatuses(subjectProgramEligibilityStatuses);
            if (_.size(validStatuses) !== _.size(subjectProgramEligibilityStatuses)) {
                General.logDebug("RuleEvaluationService", `Skipped some statuses as valid program or subject cannot be found in the system`);
            }
            return validStatuses;
        } catch (e) {
            General.logDebug("Rule-Failure",
                `Subject Program Eligibility Rule failed for: ${subjectType.name} Subject type ${e.message} ${e.stack}`);
            this.saveFailedRules(e, subjectType.uuid, this.getIndividualUUID(individual, 'Individual'),
                'EnrolmentEligibilityCheck', subjectType.uuid, 'Individual', individual.uuid);
            throw Error(e.message);
        }
    }

    _getEnrolmentSummaryFromBundledRules(rulesFromTheBundle, enrolment, entityName, context) {
        const summaries = this.getEnrolmentSummaryFromCore(entityName, enrolment, context);
        const updatedSummaries = rulesFromTheBundle
            .reduce((summaries, rule) => {
                const s = this.runRuleAndSaveFailure(rule, entityName, enrolment, summaries, new Date(), context);
                return this.validateSummaries(s, rule.uuid, this.getIndividualUUID(enrolment, entityName));
            }, summaries);
        const summaryObservations = _.map(updatedSummaries, (summary) => {
            const concept = this.conceptService.conceptFor(summary.name);
            return Observation.create(concept, concept.getValueWrapperFor(summary.value), summary.abnormal);
        });
        General.logDebug("RuleEvaluationService - Summary Observations", summaryObservations);
        return summaryObservations;
    }

    _getEnrolmentSummaryFromEntityRule(enrolment, entityName) {
        const program = enrolment.program;
        try {
            let ruleServiceLibraryInterfaceForSharingModules = this.getRuleServiceLibraryInterfaceForSharingModules();
            const ruleFunc = eval(program.enrolmentSummaryRule);
            let summaries = ruleFunc({
                params: _.merge({summaries: [], programEnrolment: enrolment}, this.getCommonParams()),
                imports: getImports(this.globalRuleFunction)
            });
            summaries = this.validateSummaries(summaries, enrolment.uuid, enrolment.individual.uuid);
            const summaryObservations = _.map(summaries, (summary) => {
                const concept = this.conceptService.conceptFor(summary.name);
                return Observation.create(concept, concept.getValueWrapperFor(summary.value), summary.abnormal);
            });
            return summaryObservations;
        } catch (e) {
            General.logDebug("Rule-Failure",
                `New Enrolment Summary Rule failed for: ${enrolment.program.name} program`);
            this.saveFailedRules(e, program.uuid, this.getIndividualUUID(enrolment, entityName),
                'EnrolmentSummary', program.uuid, entityName, enrolment.uuid);
            return [];
        }
    }

    validateAgainstRule(entity, form, entityName, entityContext = {}) {
        const defaultValidationErrors = [];
        if ([entity, form].some(_.isEmpty)) return defaultValidationErrors;
        const rulesFromTheBundle = this.getAllRuleItemsFor(form, "Validation", "Form")
        if (!_.isNil(form.validationRule) && !_.isEmpty(_.trim(form.validationRule))) {
            return this.validateViaFormRule(form, entity, entityContext, entityName);
        } else if (!_.isEmpty(rulesFromTheBundle)) {
            return this._validateViaBundleRule(rulesFromTheBundle, entityName, entity, entityContext, defaultValidationErrors);
        } else {
            return defaultValidationErrors;
        }
    }

    async validateAgainstRuleAsync(entity, form, entityName, entityContext = {}) {
        const defaultValidationErrors = [];
        if ([entity, form].some(_.isEmpty)) return defaultValidationErrors;
        const rulesFromTheBundle = this.getAllRuleItemsFor(form, "Validation", "Form")
        if (!_.isNil(form.validationRule) && !_.isEmpty(_.trim(form.validationRule))) {
            return await this.validateViaFormRuleAsync(form, entity, entityContext, entityName);
        } else if (!_.isEmpty(rulesFromTheBundle)) {
            return this._validateViaBundleRule(rulesFromTheBundle, entityName, entity, entityContext, defaultValidationErrors);
        } else {
            return defaultValidationErrors;
        }
    }

    validateViaFormRule(form, entity, entityContext, entityName) {
        try {
            let ruleServiceLibraryInterfaceForSharingModules = this.getRuleServiceLibraryInterfaceForSharingModules();
            const ruleFunc = eval(form.validationRule);
            return this.runEvalRule(ruleFunc, {
                params: _.merge({entity, entityContext}, this.getCommonParams()),
                imports: getImports(this.globalRuleFunction)
            }, `validation:${form.uuid}`);
        } catch (e) {
            console.log(e);
            General.logDebug("Rule-Failure", `Validation failed for: ${form.name} form name`);
            this.saveFailedRules(e, form.uuid, this.getIndividualUUID(entity, entityName),
                'Validation', form.uuid, entityName, entity.uuid);
        }
    }

    async validateViaFormRuleAsync(form, entity, entityContext, entityName) {
        return await this.validateViaFormRuleAsyncInternal(form, entity, entityContext, entityName)
            .catch((e) => {
                console.log(e);
                General.logDebug("Rule-Failure", `Validation failed for: ${form.name} form name`);
                this.saveFailedRules(e, form.uuid, this.getIndividualUUID(entity, entityName),
                    'Validation', form.uuid, entityName, entity.uuid);
            });
    }

    async validateViaFormRuleAsyncInternal(form, entity, entityContext, entityName) {
        try {
            let ruleServiceLibraryInterfaceForSharingModules = this.getRuleServiceLibraryInterfaceForSharingModules();
            const authService = this.context.getService(AuthService);
            let authToken;
            try {
                authToken = await authService.getAuthProviderService().getAuthToken();
            } catch (e) {
                General.logWarn('RuleEvaluationService', 'Error getting authToken', e)
            }
            const ruleFunc = eval(form.validationRule);
            return ruleFunc({
                params: _.merge({entity, entityContext, authToken: authToken}, this.getCommonParams()),
                imports: getImports(this.globalRuleFunction)
            });
        } catch (e) {
            console.log(e);
            General.logDebug("Rule-Failure", `Validation failed for: ${form.name} form name`);
            this.saveFailedRules(e, form.uuid, this.getIndividualUUID(entity, entityName),
                'Validation', form.uuid, entityName, entity.uuid);
        }
    }

    _validateViaBundleRule(rulesFromTheBundle, entityName, entity, entityContext, defaultValidationErrors) {
        const validationErrors = rulesFromTheBundle.reduce(
            (validationErrors, rule) => this.runRuleAndSaveFailure(rule, entityName, entity, validationErrors, null, null, entityContext),
            defaultValidationErrors
        );
        General.logDebug("RuleEvaluationService - Validation Errors", validationErrors);
        return validationErrors;
    }

    getNextScheduledVisits(entity, entityName, visitScheduleConfig, entityContext = {}) {
        const defaultVisitSchedule = [];
        const form = this.entityFormMap.get(entityName)(entity);
        if (!_.isFunction(entity.getAllScheduledVisits) && [entity, form].some(_.isEmpty)) return defaultVisitSchedule;
        const scheduledVisits = entity.getAllScheduledVisits(entity);
        const rulesFromTheBundle = this.getAllRuleItemsFor(form, "VisitSchedule", "Form");
        this.logVisitSchedulingHealth(entity, entityName, form, scheduledVisits);
        if (!_.isNil(form.visitScheduleRule) && !_.isEmpty(_.trim(form.visitScheduleRule))) {
            try {
                let ruleServiceLibraryInterfaceForSharingModules = this.getRuleServiceLibraryInterfaceForSharingModules();
                const ruleFunc = eval(form.visitScheduleRule);
                const nextVisits = ruleFunc({
                    params: _.merge({visitSchedule: scheduledVisits, entity, entityContext}, this.getCommonParams()),
                    imports: getImports(this.globalRuleFunction)
                });
                this.checkIfScheduledVisitsAreValid(nextVisits);
                this.logVisitGenerationResult(nextVisits, entity, entityName, 'form-rule');
                
                return nextVisits;
            } catch (e) {
                General.logDebug("Rule-Failure", `Visit Schedule failed for form: ${form.uuid}`);
                this.saveFailedRules(e, form.uuid, this.getIndividualUUID(entity, entityName));
            }
        } else if (!_.isEmpty(rulesFromTheBundle)) {
            const nextVisits = rulesFromTheBundle
                .reduce((schedule, rule) => {
                    General.logDebug(`RuleEvaluationService`, `Executing Rule: ${rule.name} Class: ${rule.fnName}`);
                    return this.runRuleAndSaveFailure(rule, entityName, entity, schedule, visitScheduleConfig, null, entityContext);
                }, scheduledVisits);
            General.logDebug("RuleEvaluationService - Next Visits", nextVisits);
            try {
                this.checkIfScheduledVisitsAreValid(nextVisits);
                this.logVisitGenerationResult(nextVisits, entity, entityName, 'bundle-rules');
                return nextVisits;
            } catch (e) {
                General.logDebug("Rule-Failure", `Visit Schedule (old) failed for form: ${form.uuid}`);
                this.saveFailedRules(e, form.uuid, this.getIndividualUUID(entity, entityName));
            }
        }
        
        this.logVisitGenerationResult([], entity, entityName, 'no-rules');
        return defaultVisitSchedule;
    }

    logVisitSchedulingHealth(entity, entityName, form, scheduledVisits) {
        const startTime = Date.now();
        
        try {
            General.logWarn("RuleEvaluationService", `>>>>>> VISIT SCHEDULING HEALTH: ${entityName} - ${entity.uuid} <<<<<<`);
            
            if (!entity || !entity.uuid) {
                General.logError("RuleEvaluationService", `ENTITY ISSUE: Entity missing or has no UUID`);
            }
            
            if (!form || !form.uuid) {
                General.logError("RuleEvaluationService", `FORM ISSUE: Form missing or has no UUID`);
            }
            
            if (!Array.isArray(scheduledVisits)) {
                General.logError("RuleEvaluationService", `VISITS ISSUE: Scheduled visits is not an array`);
            }
            
            General.logDebug("RuleEvaluationService", `Health check took: ${Date.now() - startTime}ms`);
            
        } catch (error) {
            General.logError("RuleEvaluationService", `Visit scheduling health check failed: ${error.message}`);
        }
    }


    logVisitGenerationResult(nextVisits, entity, entityName, source) {
        const startTime = Date.now();
        
        try {
            const visitCount = nextVisits ? nextVisits.length : 0;
            
            if (visitCount === 0) {
                General.logWarn("RuleEvaluationService", `NO VISITS GENERATED (${source}): ${entityName} - ${entity.uuid}`);
                
                if (source === 'no-rules') {
                    General.logDebug("RuleEvaluationService", `No visit schedule rules found for this form`);
                } else {
                    General.logError("RuleEvaluationService", `Expected visits but none generated - possible rule execution failure`);
                }
            } else {
                General.logWarn("RuleEvaluationService", `VISITS GENERATED (${source}): ${visitCount} visits for ${entityName} - ${entity.uuid}`);
                
                nextVisits.forEach((visit, index) => {
                    const validationResults = this.validateGeneratedVisit(visit, index);
                    
                    General.logDebug("RuleEvaluationService", `  Visit ${index + 1}: "${visit.name}" (${visit.encounterType}) on ${visit.earliestDate}`);
                    General.logDebug("RuleEvaluationService", `    Validation: ${validationResults.summary}`);
                    
                    if (validationResults.issues.length > 0) {
                        General.logError("RuleEvaluationService", `    VISIT ISSUES: ${validationResults.issues.join(', ')}`);
                    }
                });
                
                const duplicateVisits = this.findDuplicateVisits(nextVisits);
                if (duplicateVisits.length > 0) {
                    General.logError("RuleEvaluationService", `DUPLICATE VISITS DETECTED: ${duplicateVisits.join(', ')}`);
                }
            }
            
            General.logDebug("RuleEvaluationService", `Visit result logging took: ${Date.now() - startTime}ms`);
            
        } catch (error) {
            General.logError("RuleEvaluationService", `Error logging visit generation result: ${error.message}`);
        }
    }

    validateGeneratedVisit(visit, index) {
        const issues = [];
        const validations = {};
        
        validations.hasName = !!(visit.name && visit.name.trim());
        validations.hasEncounterType = !!(visit.encounterType && visit.encounterType.trim());
        validations.hasValidDate = !!(visit.earliestDate && !isNaN(new Date(visit.earliestDate).getTime()));
        validations.hasUuid = !!(visit.uuid);
        
        if (!validations.hasName) issues.push("missing name");
        if (!validations.hasEncounterType) issues.push("missing encounterType");
        if (!validations.hasValidDate) issues.push("invalid earliestDate");
        if (!validations.hasUuid) issues.push("missing uuid");
        
        if (validations.hasValidDate) {
            const visitDate = new Date(visit.earliestDate);
            const now = new Date();
            if (visitDate <= now) {
                issues.push("visit date is in the past");
                validations.futureDated = false;
            } else {
                validations.futureDated = true;
            }
        }
        
        if (visit.maxDate) {
            validations.hasValidMaxDate = !isNaN(new Date(visit.maxDate).getTime());
            if (!validations.hasValidMaxDate) {
                issues.push("invalid maxDate");
            }
        }
        
        const summary = `name=${validations.hasName}, type=${validations.hasEncounterType}, date=${validations.hasValidDate}, uuid=${validations.hasUuid}`;
        
        return { issues, summary, validations };
    }

    findDuplicateVisits(visits) {
        const duplicates = [];
        const visitMap = new Map();
        
        visits.forEach((visit, index) => {
            const key = `${visit.encounterType}-${visit.earliestDate}`;
            
            if (visitMap.has(key)) {
                duplicates.push(`Visit ${index + 1} duplicates Visit ${visitMap.get(key) + 1} (${visit.encounterType} on ${visit.earliestDate})`);
            } else {
                visitMap.set(key, index);
            }
        });
        
        return duplicates;
    }

    checkIfScheduledVisitsAreValid(nextVisits) {
        if (_.some(nextVisits, visit => _.isNil(visit.earliestDate))) {
            throw new Error("Visit(s) scheduled without earliestDate");
        }
    }

    getChecklists(entity, entityName, defaultChecklists = []) {
        const form = this.entityFormMap.get(entityName)(entity);
        const allChecklistDetails = this.findAll(ChecklistDetail.schema.name);
        if ([entity, form, allChecklistDetails].some(_.isEmpty)) return defaultChecklists;
        if (!_.isNil(form.checklistsRule) && !_.isEmpty(_.trim(form.checklistsRule))) {
            try {
                const ruleFunc = eval(form.checklistsRule);
                const allChecklists = ruleFunc({
                    params: _.merge({entity, checklistDetails: allChecklistDetails}, this.getCommonParams()),
                    imports: getImports(this.globalRuleFunction)
                });
                return allChecklists;
            } catch (e) {
                General.logDebug("Rule-Failure", `New checklist rule failed for form: ${form.uuid}`);
                this.saveFailedRules(e, form.uuid, this.getIndividualUUID(entity, entityName),
                    'Checklist', form.uuid, entityName, entity.uuid);
            }
        } else {
            const allChecklists = this.getAllRuleItemsFor(form, "Checklists", "Form")
                .reduce((checklists, rule) => this.runRuleAndSaveFailure(rule, entityName, entity, allChecklistDetails), defaultChecklists);
            return allChecklists;
        }
        return defaultChecklists;
    }

    runFormElementGroupRule(formElementGroup, entity, entityName, entityContext, mapOfBundleFormElementStatuses) {
        if (_.isNil(formElementGroup.rule) || _.isEmpty(_.trim(formElementGroup.rule))) {
            return formElementGroup.getFormElements().flatMap((formElement) => {
                if (formElement.groupUuid) {
                    const size = this.getRepeatableObservationSize(formElement, entity);
                    return _.range(size).map(questionGroupIndex => {
                        const formElementStatus = this.getDefaultFormElementStatusIfNotFoundInBundleFESs(mapOfBundleFormElementStatuses, {
                            uuid: formElement.uuid,
                            questionGroupIndex
                        });
                        formElementStatus.addQuestionGroupInformation(questionGroupIndex);
                        return formElementStatus;
                    })
                }
                return this.getDefaultFormElementStatusIfNotFoundInBundleFESs(mapOfBundleFormElementStatuses, {uuid: formElement.uuid, questionGroupIndex: null});
            });
        }
        try {
            let ruleServiceLibraryInterfaceForSharingModules = this.getRuleServiceLibraryInterfaceForSharingModules();
            const ruleFunc = eval(formElementGroup.rule);
            return this.runEvalRule(ruleFunc, {
                params: _.merge({formElementGroup, entity, entityContext}, this.getCommonParams()),
                imports: getImports(this.globalRuleFunction)
            }, `formElementGroup:${formElementGroup.uuid}`);
        } catch (e) {
            General.logDebug("Rule-Failure", `New form element group rule failed for: ${formElementGroup.uuid}`);
            this.saveFailedRules(e, formElementGroup.uuid, this.getIndividualUUID(entity, entityName),
                'FormElementGroup', formElementGroup.uuid, entityName, entity.uuid);
        }
    }

    getTheChildFormElementStatues(childFormElement, entity, entityName, entityContext, mapOfBundleFormElementStatuses) {
        const size = this.getRepeatableObservationSize(childFormElement, entity);
        return _.range(size)
            .map(questionGroupIndex => {
                const formElementStatus = this.runFormElementStatusRule(childFormElement, entity, entityName,
                    entityContext, questionGroupIndex, mapOfBundleFormElementStatuses);
                if (formElementStatus)
                    formElementStatus.addQuestionGroupInformation(questionGroupIndex);
                return formElementStatus;
            })
            .filter(fs => !_.isNil(fs))
            .reduce((all, curr) => all.concat(curr), [])
    }

    getRepeatableObservationSize(formElement, entity) {
        const parentFormElement = formElement.getParentFormElement();
        const questionGroupObservations = entity.findObservation(parentFormElement.concept.uuid);
        const questionGroupObs = questionGroupObservations && questionGroupObservations.getValueWrapper();
        return questionGroupObs ? questionGroupObs.size() : 1;
    }

    /**
     * Priority ordering for obtaining final FormElementsStatus of a FormElement is as follows:
     * 1. create a default FormElementsStatus
     * 2. from rulesFromTheBundle
     * 3. from rule defined using AppDesigner
     *
     * @param entity
     * @param entityName
     * @param formElementGroup
     * @param entityContext
     * @returns {any[]|*[]}
     */
    getFormElementsStatuses(entity, entityName, formElementGroup, entityContext = {}) {
        if ([entity, formElementGroup, formElementGroup.form].some(_.isEmpty)) return [];
        const rulesFromTheBundle = this.getAllRuleItemsFor(formElementGroup.form, "ViewFilter", "Form");
        const mapOfBundleFormElementStatuses = (!_.isEmpty(rulesFromTheBundle)) ?
            rulesFromTheBundle
                .map(r => this.runRuleAndSaveFailure(r, entityName, entity, formElementGroup, new Date(), null, entityContext))
                .reduce((all, curr) => all.concat(curr), [])
                .reduce(this.updateMapUsingKeyPattern(), new Map()) : new Map();
        const allFEGFormElements = formElementGroup.getFormElements();
        const formElementStatusAfterGroupRule = this.runFormElementGroupRule(formElementGroup, entity, entityName, entityContext, mapOfBundleFormElementStatuses);
        let mapOfFormElementStatuses = new Map();
        const visibleFormElementsUUIDs = _.filter(formElementStatusAfterGroupRule, ({visibility}) => visibility === true).map(({uuid}) => uuid);
        const applicableFormElements = allFEGFormElements
            .filter((fe) => _.includes(visibleFormElementsUUIDs, fe.uuid));
        if (!_.isEmpty(formElementStatusAfterGroupRule)) {
            mapOfFormElementStatuses = formElementStatusAfterGroupRule
                .reduce(this.updateMapUsingKeyPattern(), mapOfFormElementStatuses);
        }
        if (!_.isEmpty(allFEGFormElements) && !_.isEmpty(visibleFormElementsUUIDs)) {
            mapOfFormElementStatuses = applicableFormElements
                .map(formElement => {
                    if (formElement.groupUuid) {
                        return this.getTheChildFormElementStatues(formElement, entity, entityName, entityContext, mapOfBundleFormElementStatuses);
                    }
                    return this.runFormElementStatusRule(formElement, entity, entityName, entityContext, null, mapOfBundleFormElementStatuses);
                })
                .filter(fs => !_.isNil(fs))
                .reduce((all, curr) => all.concat(curr), [])
                .reduce(this.updateMapUsingKeyPattern(), mapOfFormElementStatuses);
        }
        this.hideChildIfParentHidden(mapOfFormElementStatuses,applicableFormElements);
        return [...mapOfFormElementStatuses.values()];
    }

    hideChildIfParentHidden(mapOfFormElementStatuses, applicableFormElements){
        const childFormElements = _.filter(applicableFormElements,(fe)=>!_.isNull(fe.groupUuid));
        if(_.size(childFormElements)>0){
            _.forEach(childFormElements,({uuid,groupUuid,questionGroupIndex})=>{
                const parent = mapOfFormElementStatuses.get(`${groupUuid}-${questionGroupIndex || 0}`);
                const child = mapOfFormElementStatuses.get(`${uuid}-${questionGroupIndex || 0}`);
                if(parent && child && parent.visibility === false) {
                    child.visibility = parent.visibility;
                }
            })
        }
    }

    updateMapUsingKeyPattern() {
        return (acc, fs) => acc.set(`${fs.uuid}-${fs.questionGroupIndex || 0}`, fs);
    }

    runFormElementStatusRule(formElement, entity, entityName, entityContext, questionGroupIndex, mapOfBundleFormElementStatuses) {
        if (_.isNil(formElement.rule) || _.isEmpty(_.trim(formElement.rule))) {
            // No rule on this FE — common, not worth logging on every rule cycle.
            return this.getDefaultFormElementStatusIfNotFoundInBundleFESs(mapOfBundleFormElementStatuses, {uuid: formElement.uuid, questionGroupIndex});
        }
        try {
            let ruleServiceLibraryInterfaceForSharingModules = this.getRuleServiceLibraryInterfaceForSharingModules();
            const ruleFunc = eval(formElement.rule);
            const result = this.runEvalRule(ruleFunc, {
                params: _.merge({formElement, entity, questionGroupIndex, entityContext}, this.getCommonParams()),
                imports: getImports(this.globalRuleFunction)
            }, `formElement:${formElement.uuid}`);
            if (result && typeof result.then === 'function') {
                // Form-element rule contract is sync. A Promise return indicates a bug
                // in the rule — log loudly so it's visible in prod logcat.
                General.logError('Rule-FE',
                    `FE rule '${formElement.name}' returned a Promise — form-element rules MUST be synchronous. Use scheduleImageInference for async work.`);
                // A Promise has no uuid, so filterElements can never match it back and the row vanishes.
                if (this.isGuidedCameraFormElement(formElement)) return this.guidedCameraBlockedStatus(formElement);
            }
            return result;
        } catch (e) {
            General.logError("Rule-FE",
                `FE rule FAILED for '${formElement.name}' (${formElement.uuid}): ${e && e.message}\n${e && e.stack}`);
            const reportFailure = () => this.saveFailedRules(e, formElement.uuid, this.getIndividualUUID(entity, entityName),
                'FormElement', formElement.uuid, entityName, _.get(entity, 'uuid'));
            if (this.isGuidedCameraFormElement(formElement)) {
                // Built before reporting, so a throw inside saveFailedRules can't take the row down.
                const blockedStatus = this.guidedCameraBlockedStatus(formElement);
                try {
                    reportFailure();
                } catch (reportingError) {
                    General.logError("Rule-FE", `Failed to record FE rule failure: ${reportingError && reportingError.message}`);
                }
                return blockedStatus;
            }
            reportFailure();
            return null;
        }
    }

    // keyValue-only: this layer has no datatype, and a service must not reach into views/.
    isGuidedCameraFormElement(formElement) {
        return isGuidedCameraKeyValue(_.invoke(formElement, 'recordValueByKey', 'guidedCamera'));
    }

    // Assigned directly, not via addCaptureGuidance: rules-config's FormElementStatus lacks it.
    guidedCameraBlockedStatus(formElement) {
        const status = new FormElementStatus(formElement.uuid, true, null);
        status.captureGuidance = {blockCapture: {reason: BlockReason.Misconfiguration}};
        return status;
    }

    /**
     * When we do not have a rule defined for a FormElement,
     * check if a FormElementStatus is available for the same in mapOfBundleFormElementStatuses.
     * If yes, return that, else return a newly created default FormElementStatus.
     *
     * @param mapOfBundleFormElementStatuses
     * @param fs has two properties: uuid and questionGroupIndex
     * @returns {*}
     */
    getDefaultFormElementStatusIfNotFoundInBundleFESs(mapOfBundleFormElementStatuses, fs) {
        return (mapOfBundleFormElementStatuses && mapOfBundleFormElementStatuses.get(`${fs.uuid}-${fs.questionGroupIndex || 0}`))
            || new FormElementStatus(fs.uuid, true, null);
    }

    getAllRuleItemsFor(entity, type, entityTypeHardCoded) {
        const entityType = _.get(entity, 'constructor.schema.name', entityTypeHardCoded);
        const applicableRules = RuleRegistry.getRulesFor(entity.uuid, type, entityType);


        const additionalRules = this.getService(RuleService).getApplicableRules(entity, type, entityType);
        return _.sortBy(applicableRules.concat(additionalRules), (r) => r.executionOrder);
    }

    isEligibleForEncounter(individual, encounterType) {
        return Perf.time("isEligibleForEncounter",
            () => this._isEligibleForEncounter(individual, encounterType),
            () => ({encounterType: encounterType.name}));
    }

    _isEligibleForEncounter(individual, encounterType) {
        const rulesFromTheBundle = Perf.time("getAllRuleItemsFor",
            () => this.getAllRuleItemsFor(encounterType, "EncounterEligibilityCheck", "EncounterType"),
            () => ({encounterType: encounterType.name}));
        if (!_.isNil(encounterType.encounterEligibilityCheckRule) && !_.isEmpty(_.trim(encounterType.encounterEligibilityCheckRule))) {
            try {
                let ruleServiceLibraryInterfaceForSharingModules = this.getRuleServiceLibraryInterfaceForSharingModules();
                const ruleFunc = eval(encounterType.encounterEligibilityCheckRule)
                return ruleFunc({
                    params: _.merge({entity: individual}, this.getCommonParams()),
                    imports: getImports(this.globalRuleFunction)
                });
            } catch (e) {
                General.logDebug("Rule-Faiure", e);
                General.logDebug("Rule-Failure", `New encounter eligibility failed for: ${encounterType.name} encounter name`);
                this.saveFailedRules(e, encounterType.uuid, individual.uuid,
                    'EncounterEligibilityCheck', encounterType.uuid, 'Individual', individual.uuid);
            }
        } else if (!_.isEmpty(rulesFromTheBundle)) {
            return this.runRuleAndSaveFailure(_.last(rulesFromTheBundle), 'Encounter', {individual}, true);
        }
        return true;
    }

    isEligibleForProgram(individual, program) {
        const rulesFromTheBundle = this.getAllRuleItemsFor(program, "EnrolmentEligibilityCheck", "Program");
        // TODO: Move the rules in the bundle to actual entities.
        if (!_.isNil(program.enrolmentEligibilityCheckRule) && !_.isEmpty(_.trim(program.enrolmentEligibilityCheckRule))) {
            try {
                let ruleServiceLibraryInterfaceForSharingModules = this.getRuleServiceLibraryInterfaceForSharingModules();
                const ruleFunc = eval(program.enrolmentEligibilityCheckRule);
                return ruleFunc({
                    params: _.merge({entity: individual, program}, this.getCommonParams()),
                    imports: getImports(this.globalRuleFunction)
                });
            } catch (e) {
                General.logDebug("Rule-Failure", e);
                General.logDebug("Rule-Failure", `New enrolment eligibility failed for: ${program.name} program name`);
                this.saveFailedRules(e, program.uuid, individual.uuid,
                    'EnrolmentEligibilityCheck', program.uuid, 'Individual', individual.uuid);
            }
        } else if (!_.isEmpty(rulesFromTheBundle)) {
            return this.runRuleAndSaveFailure(_.last(rulesFromTheBundle), 'Encounter', {individual}, true);
        }
        return true;
    }

    isManuallyEligibleForProgram(subject, program, subjectProgramEligibility) {
        if (!_.isNil(program.manualEnrolmentEligibilityCheckRule) && !_.isEmpty(_.trim(program.manualEnrolmentEligibilityCheckRule))) {
            try {
                let ruleServiceLibraryInterfaceForSharingModules = this.getRuleServiceLibraryInterfaceForSharingModules();
                const ruleFunc = eval(program.manualEnrolmentEligibilityCheckRule);
                return ruleFunc({
                    params: _.merge({entity: subjectProgramEligibility, subject, program}, this.getCommonParams()),
                    imports: getImports(this.globalRuleFunction)
                });
            } catch (e) {
                General.logDebug("Rule-Failure", e);
                General.logDebug("Rule-Failure", `Manual enrolment eligibility failed for: ${program.name} program name`);
                this.saveFailedRules(e, program.uuid, subject.uuid,
                    'ManualEnrolmentEligibilityCheckRule', program.uuid, 'Individual', subject.uuid);
            }
        }

        return true;
    }

    executeCustomCardDataRule(customCardConfig, ruleInput) {
        if (!customCardConfig.dataRule) return {};
        try {
            const ruleFunc = eval(customCardConfig.dataRule);
            return ruleFunc({
                params: _.merge({ruleInput: ruleInput}, this.getCommonParams()),
                imports: getImports(this.globalRuleFunction)
            });
        } catch (error) {
            General.logError("Rule-Failure", `CustomCardConfig data rule failed for uuid: ${customCardConfig.uuid}, name: ${customCardConfig.name}`);
            General.logError("Rule-Failure", error);
            this.saveFailedRules(error, customCardConfig.uuid, '',
                'CustomCardConfig', customCardConfig.uuid, null, null);
            return {
                hasErrorMsg: true,
                errorMsg: this.I18n.t("queryExecutionError"),
                primaryValue: this.I18n.t("Error"),
                secondaryValue: this.I18n.t("queryExecutionError"),
            };
        }
    }

    executeDashboardCardRule(reportCard, ruleInput) {
        try {
            const ruleFunc = eval(reportCard.query);
            return this.runEvalRule(ruleFunc, {
                params: _.merge({ruleInput: ruleInput}, this.getCommonParams()),
                imports: getImports(this.globalRuleFunction)
            }, `reportCard:${reportCard.name}:${reportCard.uuid}`);
        } catch (error) {
            return this.dashboardCardErrorResult(reportCard, error);
        }
    }

    // The tile, or the nested tiles, of a report card whose query failed. The failure is logged and saved as a rule failure.
    dashboardCardErrorResult(reportCard, error) {
        General.logError("Rule-Failure", `DashboardCard report card rule failed for uuid: ${reportCard.uuid}, name: ${reportCard.name}`);
        General.logError("Rule-Failure", error);
        this.saveFailedRules(error, reportCard.uuid, '',
            'ReportCard', reportCard.uuid, null, null);
        return reportCard.nested ?
            reportCard.createNestedErrorResults(this.I18n.t("Error"), `${this.I18n.t("queryExecutionError")}: ${_.get(error, "message", error)}`)
            : ReportCardResult.create(this.I18n.t("Error"), this.I18n.t("queryExecutionError"), false, true);
    }

    isOldStyleQueryResult(queryResult) {
        //The result can either be an array or a RealmResultsProxy. We are verifying this by looking for existence of the length key.
        // Reading .length on a SQLite collection hydrates every row, so recognise one without touching it (#2075).
        if (isSqliteCollection(queryResult)) return true;
        return queryResult.length !== undefined;
    }

    // #1865's wiring, guarded: Realm and anything canCountInSql() rejects fall through to .length, so no card's number moves (#2075).
    countOfQueryResult(queryResult) {
        if (!isSqliteCollection(queryResult) || !queryResult.canCountInSql()) return queryResult.length;
        try {
            return queryResult.count();
        } catch (e) {
            // COUNT(*) wraps the base SQL in a subquery, a shape .length never ran. Rules are
            // org-authored, so rather than break a card that worked, fall back to loading it.
            General.logWarn("CardCount", `COUNT(*) failed, falling back to hydration: ${e.message}`);
            return queryResult.length;
        }
    }

    getDashboardCardResult(reportCard, ruleInput) {
        const queryResult = this.executeDashboardCardRule(reportCard, ruleInput);
        // On SQLite the query's results are read only when counted, so a query that cannot run throws here, not in
        // the rule; Realm throws in the rule. Either way only this card shows the error.
        try {
            return this.toDashboardCardResult(reportCard, queryResult);
        } catch (error) {
            return this.dashboardCardErrorResult(reportCard, error);
        }
    }

    runLineListFunction(reportCard, lineListFunction) {
        return this.withLazyScope(() => executeLineListFunction(lineListFunction, reportCard, this.saveFailedRules.bind(this)));
    }

    toDashboardCardResult(reportCard, queryResult) {
        // A failed nested rule already comes back as one error tile per card; counting it as a list hid the error.
        if (reportCard.nested && Array.isArray(queryResult) && queryResult.length > 0 && queryResult.every(r => r && r.hasErrorMsg === true)) return queryResult;
        if (!queryResult.hasErrorMsg && this.isOldStyleQueryResult(queryResult)) {
            const count = this.countOfQueryResult(queryResult);
            General.logInfo("CardCount", `${reportCard.name} = ${count}`);
            return ReportCardResult.create(count, null, true);
        } else if (reportCard.nested) {
            const nestedResults = _.map(queryResult.reportCards, (result, index) => {
                return NestedReportCardResult.fromQueryResult(result, reportCard, index);
            });
            General.logInfo("CardCount", `${reportCard.name} [nested] = ${nestedResults.map(r => r.primaryValue).join(',')}`);
            return nestedResults;
        } else {
            const result = ReportCardResult.fromQueryResult(queryResult);
            General.logInfo("CardCount", `${reportCard.name} = ${result.primaryValue}`);
            return result;
        }
    }

    getDashboardCardQueryResult(reportCard, ruleInput) {
        const queryResult = this.executeDashboardCardRule(reportCard, ruleInput);
        let oldStyle;
        try {
            oldStyle = this.isOldStyleQueryResult(queryResult);
            // isOldStyleQueryResult recognises a SQLite collection without running it (#2075), so run it here, where a
            // failure is caught. The list opened from it needs the rows anyway, and the run is kept for it.
            if (isSqliteCollection(queryResult)) void queryResult.length;
        } catch (error) {
            // On SQLite a query that cannot run throws when its results are read. Nothing opens, as on Realm, where
            // the rule throws and the error tile it gives back has no list.
            this.dashboardCardErrorResult(reportCard, error);
            return null;
        }
        if (oldStyle) {//The result can either be an array or a RealmResultsProxy. We are looking for existence of the length key.
            return queryResult;
        } else if (reportCard.nested) {
            const selectedCardItem = queryResult.reportCards.find((x, index) => reportCard.itemKey === reportCard.getCardId(index));
            return this.withLazyScope(() => executeLineListFunction(selectedCardItem.lineListFunction, reportCard, this.saveFailedRules.bind(this)));
        } else {
            return _.isFunction(queryResult.lineListFunction) ? this.withLazyScope(() => executeLineListFunction(queryResult.lineListFunction, reportCard, this.saveFailedRules.bind(this))) : null;
        }
    }

    async runOnAll(rulesToRun) {
        const conceptService = this.getService(ConceptService);
        const programEnrolmentService = this.getService(ProgramEnrolmentService);
        const individualService = this.getService(IndividualService);
        const encounterService = this.getService(EncounterService);
        const programEncounterService = this.getService(ProgramEncounterService);
        const getAllEntitiesOfType = {
            "Individual": () => this.getAll(Individual.schema.name).filtered('voided = null or voided = false'),
            "Encounter": () => this.getAll(Encounter.schema.name).filtered('encounterDateTime != null and cancelDateTime = null'),
            "ProgramEnrolment": () => this.getAll(ProgramEnrolment.schema.name).filtered('programExitDateTime!=null'),
            "ProgramEncounter": () => this.getAll(ProgramEncounter.schema.name).filtered('encounterDateTime != null and cancelDateTime = null').sorted('encounterDateTime')
        };
        const saveEntityOfType = {
            "Individual": (individual, nextScheduledVisits) => individualService.register(individual, nextScheduledVisits),
            "Encounter": (encounter, nextScheduledVisits) => encounterService.saveOrUpdate(encounter, nextScheduledVisits),
            "ProgramEnrolment": (enrolment, nextScheduledVisits) => programEnrolmentService.enrol(enrolment, this.getChecklists(enrolment, "ProgramEnrolment"), nextScheduledVisits),
            "ProgramEncounter": (entity, nextScheduledVisits) => programEncounterService.saveOrUpdate(entity, nextScheduledVisits)
        };
        for (const [schema, type] of rulesToRun) {
            const allEntities = getAllEntitiesOfType[schema]().map(e => e.cloneForEdit());
            for (let idx = 0; idx < allEntities.length; idx++) {
                const entity = allEntities[idx];
                let nextScheduledVisits = [];
                switch (type) {
                    case Rule.types.Decision: {
                        General.logDebug('RuleEvaluationService', `${schema} - Running ${Rule.types.Decision} on ${idx + 1}/${allEntities.length}`);
                        const decisions = await this.getDecisions(entity, schema);
                        conceptService.addDecisions(entity.observations, decisions.enrolmentDecisions);
                        conceptService.addDecisions(entity.observations, decisions.encounterDecisions);
                        conceptService.addDecisions(entity.observations, decisions.registrationDecisions);
                        break;
                    }
                    case Rule.types.VisitSchedule: {
                        General.logDebug('RuleEvaluationService', `${schema} - Running ${Rule.types.VisitSchedule} on ${idx + 1}/${allEntities.length}`);
                        nextScheduledVisits = this.getNextScheduledVisits(entity, schema);
                        break;
                    }
                    default:
                        break;
                }
                saveEntityOfType[schema](entity, nextScheduledVisits);
            }
        }
    }

    evaluateLinkFunction(linkFunction, menuItem, user, authToken) {
        try {
            const ruleFunc = eval(linkFunction);
            return ruleFunc({
                params: _.merge({moment: moment, token: authToken}, this.getCommonParams(true))
            });
        } catch (e) {
            General.logDebug("Rule-Failure", e);
            General.logDebug("Rule-Failure",
                `Link function failed for: ${menuItem.toString()} Menu Item`);
            // this.saveFailedRules(e, menuItem.uuid, user.uuid);
            return null;

        }
    }

    // On SQLite, rows built while a rule runs drop their batch caches once it returns, so what the rule hands back stays small.
    withLazyScope(fn) {
        const scoped = this.db && typeof this.db.beginLazyScope === "function";
        if (scoped) this.db.beginLazyScope();
        try {
            return fn();
        } finally {
            if (scoped) this.db.endLazyScope();
        }
    }

    runEvalRule(ruleFunc, params, ruleLabel) {
        const lazyStatsBefore = this.db && this.db.takeLazyStats ? this.db.takeLazyStats() : null;
        const start = Date.now();
        const result = this.withLazyScope(() => ruleFunc(params));
        const elapsed = Date.now() - start;
        const lazyStats = lazyStatsBefore ? this.db.takeLazyStats() : null;
        if (elapsed > 50) {
            General.logWarn("RulePerf", `Eval rule [${ruleLabel}] took ${elapsed}ms${lazyStats ? ` (rowsBuilt=${lazyStats.rowsBuilt}, inQueries=${lazyStats.inQueries}, embeddedParsed=${lazyStats.embeddedParsed})` : ""}`);
        }
        return result;
    }

    getCommonParams(excludeDBAccess = false) {
        const user = this.getService(UserInfoService).getUserInfo();
        const myUserGroups = this.getService(PrivilegeService).ownedGroups();

        return excludeDBAccess ? {user, myUserGroups} :
          {db: this.db, services: this.services, user, myUserGroups};
    }
}

export default RuleEvaluationService;
