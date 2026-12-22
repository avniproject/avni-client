import BaseService from "./BaseService.js";
import Service from "../framework/bean/Service";
import {
    CustomFilter,
    Duration,
    Encounter,
    EntityQueue,
    getUnderlyingRealmCollection,
    Individual,
    KeyValue,
    ObservationsHolder,
    Privilege,
    ProgramEncounter,
    ProgramEnrolment
} from "openchs-models";
import _ from 'lodash';
import moment from 'moment';
import MediaQueueService from "./MediaQueueService";
import IdentifierAssignmentService from "./IdentifierAssignmentService";
import FormMappingService from "./FormMappingService";
import RuleEvaluationService from "./RuleEvaluationService";
import General from "../utility/General";
import Colors from "../views/primitives/Colors";
import EncounterService from "./EncounterService";
import PrivilegeService from "./PrivilegeService";
import EntityApprovalStatusService from "./EntityApprovalStatusService";
import GroupSubjectService from "./GroupSubjectService";
import OrganisationConfigService from './OrganisationConfigService';
import RealmQueryService from "./query/RealmQueryService";
import {DashboardReportFilter} from "../model/DashboardReportFilter";
import CustomFilterService from "./CustomFilterService";
import ConceptService from "./ConceptService";
import UpdateMode from "../repository/UpdateMode";
import {INDIVIDUAL_CHILD_LISTS, keepStoredChildren} from "./StoredChildren";

function uniqSubjectWithVisitName(individualsWithVisits, individualWithVisit) {
    const permissionAllowed = individualWithVisit.visitInfo.allow;
    if (individualsWithVisits.has(individualWithVisit.individual.uuid)) {
        const prevDate = individualsWithVisits.get(individualWithVisit.individual.uuid).visitInfo.sortingBy;
        const smallerDate = moment(prevDate).isBefore(individualWithVisit.visitInfo.sortingBy) ? prevDate : individualWithVisit.visitInfo.sortingBy;
        const presentEntry = individualWithVisit.visitInfo.visitName;
        const previousEntries = individualsWithVisits.get(individualWithVisit.individual.uuid).visitInfo.visitName;
        individualsWithVisits.set(individualWithVisit.individual.uuid,
            {
                individual: individualWithVisit.individual,
                visitInfo: {
                    uuid: individualWithVisit.individual.uuid,
                    visitName: permissionAllowed ? [...previousEntries, ...presentEntry] : previousEntries,
                    groupingBy: smallerDate && General.formatDate(smallerDate) || '',
                    sortingBy: smallerDate,
                }
            })
    } else {
        permissionAllowed && individualsWithVisits.set(individualWithVisit.individual.uuid, individualWithVisit);
    }
    return individualsWithVisits;
}

function countAfterFilters(entities, criteria, reportFilters, schema, customFilterService) {
    entities = applyConfiguredFilters(entities, criteria);
    entities = applyUserFilters(entities, reportFilters, schema, customFilterService);
    // SQLite proxy has count() which uses SELECT COUNT(*) without hydration.
    // Realm.Results only has .length (which is already O(1) internally).
    return (typeof entities.count === 'function') ? entities.count() : entities.length;
}

function filterSubjects(subjects, subjectCriteria, reportFilters, customFilterService) {
    subjects = applyConfiguredFilters(subjects, subjectCriteria);
    subjects = applyUserFilters(subjects, reportFilters, Individual.schema.name, customFilterService);

    const returnSubjects = subjects.map((subject) => {
        const registrationDate = subject.registrationDate;
        return {
            individual: subject,
            visitInfo: {
                uuid: subject.uuid,
                visitName: [],
                groupingBy: General.formatDate(registrationDate),
                sortingBy: registrationDate,
                allow: true,
            }
        };
    });
    return [...returnSubjects
        .reduce(uniqSubjectWithVisitName, new Map())
        .values()]
        .map(_.identity);
}

function getDateRange(date, duration) {
    const fromDate = moment(date).subtract(duration.durationValue, duration.durationUnit).startOf('day').toDate();
    const tillDate = moment(date).endOf('day').toDate();
    return {fromDate, tillDate};
}

function get24HoursDateRange(date) {
    const dateMidnight = moment(date).endOf('day').toDate();
    const dateMorning = moment(date).startOf('day').toDate();
    return {dateMidnight, dateMorning};
}

function getSubjectUUIDsForCustomFilters(customFilterService, reportFilters, entityService) {
    let uniqueSubjects = [];
    let filterApplied = false;
    reportFilters.forEach((filter) => {
        General.logDebug("IndividualService", `Filtering by ${filter.toDisplayText()}.`, "Filter value", filter.filterValue);
        let scope, conceptUUID, scopeParameters;
        switch (filter.type) {
            case CustomFilter.type.Concept:
                scope = filter.getScope(reportFilters);
                conceptUUID = filter.getConceptUUID();
                scopeParameters = filter.getScopeParameters();
            case CustomFilter.type.RegistrationDate:
            case CustomFilter.type.EnrolmentDate:
            case CustomFilter.type.ProgramEncounterDate:
            case CustomFilter.type.EncounterDate:
            case CustomFilter.type.GroupSubject:
                filterApplied = true;
                const filterQueryByTypeFunction = customFilterService.getFilterQueryByTypeFunctionV2({
                    type: filter.type,
                    widget: filter.dataType,
                    conceptUUID: conceptUUID
                }, filter.filterValue);
                const subjects = customFilterService.getSubjects(conceptUUID, filter.filterValue, filter.type, scope, scopeParameters, filter.dataType, filterQueryByTypeFunction, false);
                if (_.isEmpty(uniqueSubjects)) {
                    uniqueSubjects = subjects;
                } else {
                    uniqueSubjects = _.intersection(subjects, uniqueSubjects);
                }
                General.logDebug("IndividualService", `Filtered by ${filter.toDisplayText()}. Matching subjects: ${subjects.length}.`);
                break;
            default:
                break;
        }
    });
    return {uniqueSubjects, filterApplied};
}

// Read only by the eager reference path (EntityHydrator.eagerReferenceMode); lazy SQLite reads ignore them.
const SUBJECT_VIA_ENROLMENT = {skipLists: true, depth: 2};
const SUBJECT_DIRECT = {skipLists: true, depth: 1};
const SUBJECT_VIA_ENROLMENT_WITH_BADGES = {skipLists: true, depth: 3, listsToInclude: new Set(['Individual.enrolments'])};
const SUBJECT_DIRECT_WITH_BADGES = {skipLists: true, depth: 2, listsToInclude: new Set(['Individual.enrolments'])};
const SUBJECT_WITH_BADGES = {skipLists: true, depth: 1, listsToInclude: new Set(['Individual.enrolments'])};

// withHydration exists only on the SQLite backend; Realm collections are left exactly as they were.
function forListDisplay(results, hydrationOptions) {
    return results.withHydration ? results.withHydration(hydrationOptions) : results;
}

function applyConfiguredFilters(entities, criteria) {
    let filteredEntities = entities;
    if (!_.isEmpty(criteria)) {
        General.logDebug("IndividualService", "Configured filter", criteria);
        filteredEntities = filteredEntities.filtered(criteria);
    }
    return filteredEntities;
}

const subjectUuidQueries = {
    [ProgramEncounter.schema.name]: "programEnrolment.individual.uuid",
    [Encounter.schema.name]: "individual.uuid",
    [ProgramEnrolment.schema.name]: "individual.uuid",
    [Individual.schema.name]: "uuid"
};

// The custom-filter scan depends only on the filters, so a caller querying several tables can
// resolve it once and pass it in.
function applyUserFilters(entities, reportFilters, schema, customFilterService,
                          customFilterSubjects = getSubjectUUIDsForCustomFilters(customFilterService, reportFilters)) {
    const addressFilter = DashboardReportFilter.getAddressFilter(reportFilters);
    const genders = DashboardReportFilter.getGenderFilterValues(reportFilters);

    const {uniqueSubjects, filterApplied} = customFilterSubjects;
    General.logDebug("IndividualService", `uniqueSubjects: ${uniqueSubjects.length}, filterApplied: ${filterApplied}`);

    let filteredEntities = entities;
    filteredEntities = RealmQueryService.filterBasedOnAddress(schema, filteredEntities, addressFilter);
    filteredEntities = RealmQueryService.filterBasedOnGenders(schema, filteredEntities, genders);

    if (filterApplied) {
        if (uniqueSubjects.length > 0)
            filteredEntities = filteredEntities.filtered(RealmQueryService.orKeyValueQuery(subjectUuidQueries[schema], uniqueSubjects));
        else
        filteredEntities = filteredEntities.filtered('uuid = null');
    }
    return filteredEntities;
}

// The drill-down drops a subject whose every qualifying visit is of a type the user
// cannot performVisit on, so the count has to apply the same filter.
function applyPerformVisitPrivilege(entities, allowedEncounterTypeUuids) {
    if (_.isNil(allowedEncounterTypeUuids)) return entities;
    if (_.isEmpty(allowedEncounterTypeUuids)) return null;
    return entities.filtered(RealmQueryService.orKeyValueQuery('encounterType.uuid', allowedEncounterTypeUuids));
}

function mayPerformVisit(allowedEncounterTypeUuids, encounterTypeUuid) {
    return _.isNil(allowedEncounterTypeUuids) || _.includes(allowedEncounterTypeUuids, encounterTypeUuid);
}

// One row per subject, projected in the database so the count stays hydration-free.
function distinctSubjectUuids(entities, schema) {
    const subjectUuidPath = subjectUuidQueries[schema];
    if (typeof entities.distinctValues === 'function') return entities.distinctValues(subjectUuidPath);
    return entities.filtered(`TRUEPREDICATE DISTINCT(${subjectUuidPath})`).map(entity => _.get(entity, subjectUuidPath));
}

function countDistinctSubjects(entities, schema) {
    const subjectUuidPath = subjectUuidQueries[schema];
    if (typeof entities.countDistinct === 'function') return entities.countDistinct(subjectUuidPath);
    return entities.filtered(`TRUEPREDICATE DISTINCT(${subjectUuidPath})`).length;
}

function subjectUuidsAfterFilters(entities, criteria, reportFilters, schema, customFilterService, customFilterSubjects, allowedEncounterTypeUuids) {
    entities = applyConfiguredFilters(entities, criteria);
    entities = applyUserFilters(entities, reportFilters, schema, customFilterService, customFilterSubjects);
    entities = applyPerformVisitPrivilege(entities, allowedEncounterTypeUuids);
    return _.isNil(entities) ? [] : distinctSubjectUuids(entities, schema);
}

@Service("individualService")
class IndividualService extends BaseService {
    constructor(db, context) {
        super(db, context);
        this.allCompletedVisitsIn = this.allCompletedVisitsIn.bind(this);
        this.allScheduledVisitsIn = this.allScheduledVisitsIn.bind(this);
        this.allOverdueVisitsIn = this.allOverdueVisitsIn.bind(this);
        this.recentlyRegistered = this.recentlyRegistered.bind(this);
        this.recentlyCompletedVisitsIn = this.recentlyCompletedVisitsIn.bind(this);
        this.recentlyEnrolled = this.recentlyEnrolled.bind(this);
        this.allIn = this.allIn.bind(this);
        this.dueChecklists = this.dueChecklists.bind(this);
    }

    getSchema() {
        return Individual.schema.name;
    }

    init() {
        this.encounterService = this.getService(EncounterService);
        this.entityApprovalStatusService = this.getService(EntityApprovalStatusService);
        this.hideTotalForProgram = this.getService(OrganisationConfigService).hasHideTotalForProgram;
        // Kept as the function, like hideTotalForProgram, so it reads the setting where it is
        // now: init() runs on Realm at launch and sync never reruns it (#2196).
        this.showDueChecklistOnDashboard = this.getService(OrganisationConfigService).hasShowDueChecklistOnDashboard;
    }

    // ── Count-only methods for dashboard cards (no hydration) ──
    //
    // Each card counts subjects, matching the drill-down it opens onto: the two encounter
    // tables are deduplicated together, since one subject can hold a due visit in both.

    performVisitEncounterTypeUuids() {
        const privilegeService = this.getService(PrivilegeService);
        if (privilegeService.hasAllPrivileges()) return {programEncounterTypes: null, encounterTypes: null};
        const criteria = `privilege.name = '${Privilege.privilegeName.performVisit}' AND privilege.entityType = '${Privilege.privilegeEntityType.encounter}'`;
        return {
            programEncounterTypes: privilegeService.allowedEntityTypeUUIDListForCriteria(criteria, 'programEncounterTypeUuid'),
            encounterTypes: privilegeService.allowedEntityTypeUUIDListForCriteria(criteria, 'encounterTypeUuid')
        };
    }

    // options.queryProgramEncounter / options.queryGeneralEncounter drop a visit table, exactly as
    // the drill-down's flags do, so a card never counts visits its list will not show.
    countSubjectsAcross(queries, reportFilters, options = {}) {
        const customFilterService = this.getService(CustomFilterService);
        const customFilterSubjects = getSubjectUUIDsForCustomFilters(customFilterService, reportFilters);
        const subjectUuids = new Set();
        const queriedTables = queries.filter(({schema}) => schema === ProgramEncounter.schema.name ?
            options.queryProgramEncounter !== false : options.queryGeneralEncounter !== false);
        queriedTables.forEach(({entities, criteria, schema, allowedEncounterTypeUuids}) => {
            subjectUuidsAfterFilters(entities, criteria, reportFilters, schema, customFilterService, customFilterSubjects, allowedEncounterTypeUuids)
                .forEach(subjectUuid => subjectUuids.add(subjectUuid));
        });
        return subjectUuids.size;
    }

    countScheduledVisits(date, reportFilters, programEncounterCriteria, encounterCriteria, options = {}) {
        const {dateMidnight, dateMorning} = get24HoursDateRange(date);
        const allowed = options.allowedEncounterTypeUuids || this.performVisitEncounterTypeUuids();

        const peQuery = this.getRepository(ProgramEncounter.schema.name).findAll()
            .filtered('earliestVisitDateTime <= $0 AND maxVisitDateTime >= $1 AND encounterDateTime = null AND cancelDateTime = null AND programEnrolment.programExitDateTime = null AND programEnrolment.voided = false AND programEnrolment.individual.voided = false AND voided = false',
                dateMidnight, dateMorning);
        const encQuery = this.getRepository(Encounter.schema.name).findAll()
            .filtered('earliestVisitDateTime <= $0 AND maxVisitDateTime >= $1 AND encounterDateTime = null AND cancelDateTime = null AND individual.voided = false AND voided = false',
                dateMidnight, dateMorning);

        return this.countSubjectsAcross([
            {entities: peQuery, criteria: programEncounterCriteria, schema: ProgramEncounter.schema.name, allowedEncounterTypeUuids: allowed.programEncounterTypes},
            {entities: encQuery, criteria: encounterCriteria, schema: Encounter.schema.name, allowedEncounterTypeUuids: allowed.encounterTypes}
        ], reportFilters, options);
    }

    countOverdueVisits(date, reportFilters, programEncounterCriteria, encounterCriteria, options = {}) {
        const {dateMorning} = get24HoursDateRange(date);
        const allowed = options.allowedEncounterTypeUuids || this.performVisitEncounterTypeUuids();

        const peQuery = this.getRepository(ProgramEncounter.schema.name).findAll()
            .filtered('maxVisitDateTime < $0 AND cancelDateTime = null AND encounterDateTime = null AND programEnrolment.programExitDateTime = null AND programEnrolment.voided = false AND programEnrolment.individual.voided = false AND voided = false',
                dateMorning);
        const encQuery = this.getRepository(Encounter.schema.name).findAll()
            .filtered('maxVisitDateTime < $0 AND cancelDateTime = null AND encounterDateTime = null AND individual.voided = false AND voided = false',
                dateMorning);

        return this.countSubjectsAcross([
            {entities: peQuery, criteria: programEncounterCriteria, schema: ProgramEncounter.schema.name, allowedEncounterTypeUuids: allowed.programEncounterTypes},
            {entities: encQuery, criteria: encounterCriteria, schema: Encounter.schema.name, allowedEncounterTypeUuids: allowed.encounterTypes}
        ], reportFilters, options);
    }

    countAllIn(date, reportFilters, subjectCriteria) {
        const {dateMidnight} = get24HoursDateRange(date);
        let subjects = this.repository.findAll()
            .filtered('voided = false AND registrationDate <= $0', dateMidnight);
        return countAfterFilters(subjects, subjectCriteria, reportFilters, Individual.schema.name, this.getService(CustomFilterService));
    }

    // My Dashboard's Total list (allIn) ignores the dashboard date, so its count does too.
    countAllNonVoided(subjectCriteria) {
        return countAfterFilters(this.repository.getAllNonVoided(), subjectCriteria, [], Individual.schema.name, this.getService(CustomFilterService));
    }

    countRecentlyRegistered(date, reportFilters, subjectCriteria, duration = new Duration(1, Duration.Day)) {
        const {tillDate, fromDate} = getDateRange(date, duration);
        let subjects = this.repository.findAll()
            .filtered('voided = false AND registrationDate <= $0 AND registrationDate >= $1', tillDate, fromDate);
        return countAfterFilters(subjects, subjectCriteria, reportFilters, Individual.schema.name, this.getService(CustomFilterService));
    }

    countRecentlyEnrolled(date, reportFilters, programEnrolmentCriteria, duration = new Duration(1, Duration.Day)) {
        const {fromDate, tillDate} = getDateRange(date, duration);
        let enrolments = this.getRepository(ProgramEnrolment.schema.name).findAll()
            .filtered('voided = false AND individual.voided = false AND enrolmentDateTime <= $0 AND enrolmentDateTime >= $1', tillDate, fromDate);
        enrolments = applyConfiguredFilters(enrolments, programEnrolmentCriteria);
        enrolments = applyUserFilters(enrolments, reportFilters, ProgramEnrolment.schema.name, this.getService(CustomFilterService));
        return countDistinctSubjects(enrolments, ProgramEnrolment.schema.name);
    }

    countRecentlyCompletedVisits(date, reportFilters, programEncounterCriteria, encounterCriteria, duration = new Duration(1, Duration.Day), options = {}) {
        const {fromDate, tillDate} = getDateRange(date, duration);

        const peQuery = this.getRepository(ProgramEncounter.schema.name).findAll()
            .filtered('encounterDateTime <= $0 AND encounterDateTime >= $1 AND programEnrolment.voided = false AND programEnrolment.individual.voided = false AND voided = false',
                tillDate, fromDate);
        const encQuery = this.getRepository(Encounter.schema.name).findAll()
            .filtered('encounterDateTime <= $0 AND encounterDateTime >= $1 AND individual.voided = false AND voided = false',
                tillDate, fromDate);

        // A completed visit needs no performVisit privilege — the drill-down allows every row.
        return this.countSubjectsAcross([
            {entities: peQuery, criteria: programEncounterCriteria, schema: ProgramEncounter.schema.name},
            {entities: encQuery, criteria: encounterCriteria, schema: Encounter.schema.name}
        ], reportFilters, options);
    }

    search(criteria, individualUUIDs) {
        const filterCriteria = criteria.getFilterCriteria();
        let searchResults, finalSearchResults = [];

        // Shallow, but keep enrolments — the result card shows active-program badges.
        const shallowOpts = {skipLists: true, depth: 1, listsToInclude: new Set(['Individual.enrolments'])};
        const allResults = this.repository.findAll();
        const base = allResults.withHydration ? allResults.withHydration(shallowOpts) : allResults;

        if (_.isEmpty(filterCriteria)) {
            searchResults = base.sorted("name");
            finalSearchResults = getUnderlyingRealmCollection(searchResults);
        } else {
            function filterIndividualsByChunks(baseResult) {
                // if chunkSize is less/more than 500, processing is slower
                const chunkSize = 500, noOfChunks = individualUUIDs.length / chunkSize;
                for (let chunk = 0; chunk < noOfChunks; chunk++) {
                    let individualUuidsChunk = _.slice(individualUUIDs, chunk * chunkSize, ((chunk + 1) * chunkSize) - 1);
                    let individualQuery = _.map(individualUuidsChunk, individualUUID => `uuid = "${individualUUID}"`).join(" OR ")
                    let searchResultsChunk = baseResult.filtered(individualQuery, ...individualUuidsChunk);
                    finalSearchResults = _.concat(finalSearchResults, searchResultsChunk.asArray());
                }
            }

            const baseResult = base
                .filtered(
                    filterCriteria,
                    criteria.getMinDateOfBirth(),
                    criteria.getMaxDateOfBirth()
                ).sorted("name");

            if (_.isEmpty(individualUUIDs))
                finalSearchResults = getUnderlyingRealmCollection(baseResult);
            else {
                filterIndividualsByChunks(baseResult);
                finalSearchResults = _.orderBy(finalSearchResults, [individual => individual.name.toLowerCase()]);
            }
        }

        return finalSearchResults;
    }

    // consentDraft (#2278) is saved only for a new person, in the same write, so neither is kept without the other.
    // An edit never adds or drops a consent.
    register(individual, nextScheduledVisits, skipCreatingPendingStatus, groupSubjectObservations, consentDraft) {
        ObservationsHolder.convertObsForSave(individual.observations);
        const formMappingService = this.getService(FormMappingService);
        const registrationForm = formMappingService.findRegistrationForm(individual.subjectType);
        const isApprovalEnabled = formMappingService.isApprovalEnabledForRegistrationForm(individual.subjectType);
        const isNew = this.isNew(individual);
        const saveConsent = isNew && !_.isNil(consentDraft);
        if (isNew && _.isNil(consentDraft) && this.getService("consentService").isConsentRequired(individual.subjectType))
            throw new Error("A new person on a subject type that needs consent cannot be saved without a consent draft");
        this.transactionManager.write(() => {
            if (!skipCreatingPendingStatus && isApprovalEnabled)
                this.entityApprovalStatusService.createPendingStatus(individual, Individual.schema.name, individual.subjectType.uuid);
            individual.updateAudit(this.getUserInfo(), isNew);
            if (!isNew) keepStoredChildren(individual, this.findByUUID(individual.uuid, Individual.schema.name), INDIVIDUAL_CHILD_LISTS);
            const saved = this.repository.create(individual, UpdateMode.Modified);
            this.getRepository(EntityQueue.schema.name).create(EntityQueue.create(individual, Individual.schema.name));
            this.getService(MediaQueueService).addMediaToQueue(individual, Individual.schema.name);
            if (saveConsent) this.getService("consentService").addConsentInTransaction(saved, consentDraft);
            this.getService(IdentifierAssignmentService).assignPopulatedIdentifiersFromObservations(registrationForm, individual.observations, saved);
            _.forEach(groupSubjectObservations, this.getService(GroupSubjectService).addSubjectToGroup(saved));
            this.encounterService.saveScheduledVisits(saved, nextScheduledVisits, saved.registrationDate);
        });
    }

    updateObservations(individual) {
        individual.updateAudit(this.getUserInfo(), false);
        this.transactionManager.write(() => {
            ObservationsHolder.convertObsForSave(individual.observations);
            this.repository.create({
                uuid: individual.uuid,
                observations: individual.observations,
                profilePicture: individual.profilePicture
            }, UpdateMode.Modified);
            this.getRepository(EntityQueue.schema.name).create(EntityQueue.create(individual, Individual.schema.name));
        });
    }

    updateSubjectLocation(individual) {
        individual.updateAudit(this.getUserInfo(), false);
        this.transactionManager.write(() => {
            this.repository.create({
                uuid: individual.uuid,
                subjectLocation: individual.subjectLocation
            }, UpdateMode.Modified);
            this.getRepository(EntityQueue.schema.name).create(EntityQueue.create(individual, Individual.schema.name));
        });
    }

    eligiblePrograms(individualUUID) {
        const individual = this.findByUUID(individualUUID);
        const programs = this.getService(FormMappingService).findActiveProgramsForSubjectType(individual.subjectType);
        const nonEnrolledPrograms = individual.staticallyEligiblePrograms(programs);
        const ruleEvaluationService = this.getService(RuleEvaluationService);
        const enrolProgramCriteria = `privilege.name = '${Privilege.privilegeName.enrolSubject}' AND privilege.entityType = '${Privilege.privilegeEntityType.enrolment}'`;
        const privilegeService = this.getService(PrivilegeService);

        const allowedEnrolmentTypeUuids = privilegeService.allowedEntityTypeUUIDListForCriteria(enrolProgramCriteria, 'programUuid');
        return _.filter(nonEnrolledPrograms, (program) => ruleEvaluationService.isEligibleForProgram(individual, program) && (privilegeService.hasAllPrivileges() || _.includes(allowedEnrolmentTypeUuids, program.uuid)));
    }

    _uniqIndividualsFrom(individuals, individual) {
        individuals.has(individual.uuid) || individuals.set(individual.uuid, individual);
        return individuals;
    }

    allInWithFilters(ignored, reportFilters, queryAdditions, programs = [], encounterTypes = []) {
        if (!this.hideTotalForProgram() || (_.isEmpty(programs) && _.isEmpty(encounterTypes))) {
            return this.allIn(ignored, reportFilters, queryAdditions);
        }
        return null;
    }

    allIn(ignored, reportFilters, queryAdditions) {
        const addressFilter = DashboardReportFilter.getAddressFilter(reportFilters);
        let individuals = forListDisplay(this.repository.getAllNonVoided(), SUBJECT_WITH_BADGES);
        if (!_.isEmpty(queryAdditions)) {
            individuals = individuals.filtered(queryAdditions);
        }
        individuals = RealmQueryService.filterBasedOnAddress(Individual.schema.name, individuals, addressFilter);
        return individuals.sorted('name');
    }

    allScheduledVisitsIn(date, reportFilters, programEncounterCriteria, encounterCriteria, queryProgramEncounter = true, queryGeneralEncounter = true) {
        const allowed = this.performVisitEncounterTypeUuids();
        const {dateMidnight, dateMorning} = get24HoursDateRange(date);

        let programEncounters = [];
        if (queryProgramEncounter) {
            programEncounters = forListDisplay(this.getRepository(ProgramEncounter.schema.name).findAll(), SUBJECT_VIA_ENROLMENT)
                .filtered('earliestVisitDateTime <= $0 ' +
                    'AND maxVisitDateTime >= $1 ' +
                    'AND encounterDateTime = null ' +
                    'AND cancelDateTime = null ' +
                    'AND programEnrolment.programExitDateTime = null ' +
                    'AND programEnrolment.voided = false ' +
                    'AND programEnrolment.individual.voided = false ' +
                    'AND voided = false ',
                    dateMidnight,
                    dateMorning);

            programEncounters = applyConfiguredFilters(programEncounters, programEncounterCriteria);
            programEncounters = applyUserFilters(programEncounters, reportFilters, ProgramEncounter.schema.name, this.getService(CustomFilterService));

            programEncounters = programEncounters.map((enc) => {
                const individual = enc.programEnrolment.individual;
                const visitName = enc.name || enc.encounterType.operationalEncounterTypeName;
                const programName = enc.programEnrolment.program.operationalProgramName || enc.programEnrolment.program.name;
                const earliestVisitDateTime = enc.earliestVisitDateTime;
                return {
                    individual,
                    visitInfo: {
                        uuid: individual.uuid,
                        visitName: [{
                            visit: [programName, visitName, General.formatDate(earliestVisitDateTime)],
                            encounter: enc,
                            color: Colors.AccentColor,
                        }],
                        groupingBy: General.formatDate(earliestVisitDateTime),
                        sortingBy: earliestVisitDateTime,
                        allow: mayPerformVisit(allowed.programEncounterTypes, enc.encounterType.uuid)
                    }
                };
            });
        }

        let encounters = [];
        if (queryGeneralEncounter) {
            encounters = forListDisplay(this.getRepository(Encounter.schema.name).findAll(), SUBJECT_DIRECT)
                .filtered('earliestVisitDateTime <= $0 ' +
                    'AND maxVisitDateTime >= $1 ' +
                    'AND encounterDateTime = null ' +
                    'AND cancelDateTime = null ' +
                    'AND individual.voided = false ' +
                    'AND voided = false ',
                    dateMidnight,
                    dateMorning);

            encounters = applyConfiguredFilters(encounters, encounterCriteria);
            encounters = applyUserFilters(encounters, reportFilters, Encounter.schema.name, this.getService(CustomFilterService));

            encounters = encounters.map((enc) => {
                const individual = enc.individual;
                const visitName = enc.name || enc.encounterType.operationalEncounterTypeName;
                const earliestVisitDateTime = enc.earliestVisitDateTime;
                return {
                    individual,
                    visitInfo: {
                        uuid: individual.uuid,
                        visitName: [{
                            visit: [visitName, General.formatDate(earliestVisitDateTime)],
                            encounter: enc,
                            color: Colors.AccentColor,
                        }],
                        groupingBy: General.formatDate(earliestVisitDateTime),
                        sortingBy: earliestVisitDateTime,
                        allow: mayPerformVisit(allowed.encounterTypes, enc.encounterType.uuid)
                    }
                };
            });
        }
        const allEncounters = [...
            [...programEncounters, ...encounters]
                .reduce(uniqSubjectWithVisitName, new Map())
                .values()
        ];
        return allEncounters;
    }

    allOverdueVisitsIn(date, reportFilters, programEncounterCriteria, encounterCriteria, queryProgramEncounter = true, queryGeneralEncounter = true) {
        const allowed = this.performVisitEncounterTypeUuids();
        const dateMorning = moment(date).startOf('day').toDate();

        let programEncounters = [];
        if (queryProgramEncounter) {
            programEncounters = forListDisplay(this.getRepository(ProgramEncounter.schema.name).findAll(), SUBJECT_VIA_ENROLMENT)
                .filtered('maxVisitDateTime < $0 ' +
                    'AND cancelDateTime = null ' +
                    'AND encounterDateTime = null ' +
                    'AND programEnrolment.programExitDateTime = null ' +
                    'AND programEnrolment.voided = false ' +
                    'AND programEnrolment.individual.voided = false ' +
                    'AND voided = false ',
                    dateMorning);

            programEncounters = applyConfiguredFilters(programEncounters, programEncounterCriteria);
            programEncounters = applyUserFilters(programEncounters, reportFilters, ProgramEncounter.schema.name, this.getService(CustomFilterService));

            programEncounters = programEncounters.map((enc) => {
                const individual = enc.programEnrolment.individual;
                const visitName = enc.name || enc.encounterType.operationalEncounterTypeName;
                const programName = enc.programEnrolment.program.operationalProgramName || enc.programEnrolment.program.name;
                const maxVisitDateTime = enc.maxVisitDateTime;
                return {
                    individual,
                    visitInfo: {
                        uuid: individual.uuid,
                        visitName: [{
                            visit: [programName, visitName, General.formatDate(maxVisitDateTime)],
                            encounter: enc,
                            color: '#d0011b',
                        }],
                        groupingBy: General.formatDate(maxVisitDateTime),
                        sortingBy: maxVisitDateTime,
                        allow: mayPerformVisit(allowed.programEncounterTypes, enc.encounterType.uuid)
                    }
                };
            });
        }

        let encounters = [];
        if (queryGeneralEncounter) {
            encounters = forListDisplay(this.getRepository(Encounter.schema.name).findAll(), SUBJECT_DIRECT)
                .filtered('maxVisitDateTime < $0 ' +
                    'AND cancelDateTime = null ' +
                    'AND encounterDateTime = null ' +
                    'AND individual.voided = false ' +
                    'AND voided = false ',
                    dateMorning);

            encounters = applyConfiguredFilters(encounters, encounterCriteria);
            encounters = applyUserFilters(encounters, reportFilters, Encounter.schema.name, this.getService(CustomFilterService));

            encounters = encounters.map((enc) => {
                const individual = enc.individual;
                const visitName = enc.name || enc.encounterType.operationalEncounterTypeName;
                const maxVisitDateTime = enc.maxVisitDateTime;
                return {
                    individual,
                    visitInfo: {
                        uuid: individual.uuid,
                        visitName: [{
                            visit: [visitName, General.formatDate(maxVisitDateTime)],
                            encounter: enc,
                            color: '#d0011b',
                        }],
                        groupingBy: General.formatDate(maxVisitDateTime),
                        sortingBy: maxVisitDateTime,
                        allow: mayPerformVisit(allowed.encounterTypes, enc.encounterType.uuid)
                    }
                };
            })
        }
        const allEncounters = [...
            [...programEncounters, ...encounters]
                .reduce(uniqSubjectWithVisitName, new Map())
                .values()
        ];
        return allEncounters;
    }

    allCompletedVisitsIn(date, queryAdditions) {
        const {dateMidnight, dateMorning} = get24HoursDateRange(date);
        return [...this.getRepository(ProgramEncounter.schema.name).findAll()
            .filtered('encounterDateTime <= $0 ' +
                'AND encounterDateTime >= $1 ',
                dateMidnight,
                dateMorning)
            .filtered((_.isEmpty(queryAdditions) ? 'uuid != null' : `${queryAdditions}`))
            .map((enc) => {
                return enc.programEnrolment.individual;
            })
            .reduce(this._uniqIndividualsFrom, new Map())
            .values()]
            .map(_.identity);
    }

    recentlyCompletedVisitsIn(date, reportFilters, programEncounterCriteria, encounterCriteria, queryProgramEncounter, queryGeneralEncounter, duration = new Duration(1, Duration.Day)) {
        const {fromDate, tillDate} = getDateRange(date, duration);

        let programEncounters = [];
        if (queryProgramEncounter) {
            programEncounters = forListDisplay(this.getRepository(ProgramEncounter.schema.name).findAll(), SUBJECT_VIA_ENROLMENT_WITH_BADGES)
                .filtered('voided = false ' +
                    'AND programEnrolment.voided = false ' +
                    'AND programEnrolment.individual.voided = false ' +
                    'AND encounterDateTime <= $0 ' +
                    'AND encounterDateTime >= $1 ',
                    tillDate,
                    fromDate);

            programEncounters = applyConfiguredFilters(programEncounters, programEncounterCriteria);
            programEncounters = applyUserFilters(programEncounters, reportFilters, ProgramEncounter.schema.name, this.getService(CustomFilterService));

            programEncounters = programEncounters.map((enc) => {
                const individual = enc.programEnrolment.individual;
                const encounterDateTime = enc.encounterDateTime;
                return {
                    individual,
                    visitInfo: {
                        uuid: individual.uuid,
                        visitName: [],
                        groupingBy: General.formatDate(encounterDateTime),
                        sortingBy: encounterDateTime,
                        allow: true,
                    }
                };
            });
        }

        let encounters = [];
        if (queryGeneralEncounter) {
            encounters = forListDisplay(this.getRepository(Encounter.schema.name).findAll(), SUBJECT_DIRECT_WITH_BADGES)
                .filtered('voided = false ' +
                    'AND individual.voided = false ' +
                    'AND encounterDateTime <= $0 ' +
                    'AND encounterDateTime >= $1 ',
                    tillDate,
                    fromDate);
            encounters = applyConfiguredFilters(encounters, encounterCriteria);
            encounters = applyUserFilters(encounters, reportFilters, Encounter.schema.name, this.getService(CustomFilterService));

            encounters = encounters.map((enc) => {
                const individual = enc.individual;
                const encounterDateTime = enc.encounterDateTime;
                return {
                    individual,
                    visitInfo: {
                        uuid: individual.uuid,
                        visitName: [],
                        groupingBy: General.formatDate(encounterDateTime),
                        sortingBy: encounterDateTime,
                        allow: true,
                    }
                };
            })
        }
        return [...[...programEncounters, ...encounters]
            .reduce(uniqSubjectWithVisitName, new Map())
            .values()]
            .map(_.identity);
    }

    recentlyRegistered(date, reportFilters, addressQuery, programs = [], encounterTypes = []) {
        const {fromDate, tillDate} = getDateRange(date, new Duration(1, Duration.Day));
        const addressFilter = DashboardReportFilter.getAddressFilter(reportFilters);

        let individuals = forListDisplay(this.repository.findAll(), SUBJECT_WITH_BADGES)
            .filtered('voided = false ' +
                'AND registrationDate <= $0 ' +
                'AND registrationDate >= $1 ',
                tillDate,
                fromDate);
        if (!_.isEmpty(addressQuery)) {
            individuals = individuals.filtered(`${addressQuery}`);
        }
        individuals = RealmQueryService.filterBasedOnAddress(Individual.schema.name, individuals, addressFilter);
        individuals = individuals.map((individual) => individual);

        if (encounterTypes.length > 0 && programs.length > 0) {
            individuals = _.filter(individuals, (individual) => individual.hasProgramEncounterOfType(encounterTypes));
        } else if (encounterTypes.length > 0) {
            individuals = _.filter(individuals, (individual) => individual.hasEncounterOfType(encounterTypes));
        }
        individuals = individuals.map((individual) => {
            const registrationDate = individual.registrationDate;
            return {
                individual,
                visitInfo: {
                    uuid: individual.uuid,
                    visitName: [],
                    groupingBy: General.formatDate(registrationDate),
                    sortingBy: registrationDate,
                    allow: true,
                }
            };
        });
        return [...individuals
            .reduce(uniqSubjectWithVisitName, new Map())
            .values()]
            .map(_.identity);
    }

    allInV2(date, reportFilters, subjectCriteria) {
        let {dateMidnight} = get24HoursDateRange(date);
        let subjects = this.repository.findAll()
            .filtered('voided = false AND registrationDate <= $0', dateMidnight);

        return filterSubjects(subjects, subjectCriteria, reportFilters, this.getService(CustomFilterService));
    }

    recentlyRegisteredV2(date, reportFilters, subjectCriteria, duration) {
        const {tillDate, fromDate} = getDateRange(date, duration);

        let subjects = this.repository.findAll()
            .filtered('voided = false ' +
                'AND registrationDate <= $0 ' +
                'AND registrationDate >= $1 ',
                tillDate,
                fromDate);

        return filterSubjects(subjects, subjectCriteria, reportFilters, this.getService(CustomFilterService));
    }

    recentlyEnrolled(date, reportFilters = [], programEnrolmentCriteria = "", duration = new Duration(1, Duration.Day)) {
        const {fromDate, tillDate} = getDateRange(date, duration);

        General.logDebug("IndividualService", "recentlyEnrolled", "fromDate", fromDate, "tillDate", tillDate, programEnrolmentCriteria);

        let enrolments = forListDisplay(this.getRepository(ProgramEnrolment.schema.name).findAll(), SUBJECT_DIRECT_WITH_BADGES)
            .filtered('voided = false ' +
                'AND individual.voided = false ' +
                'AND enrolmentDateTime <= $0 ' +
                'AND enrolmentDateTime >= $1 ',
                tillDate,
                fromDate);

        enrolments = applyConfiguredFilters(enrolments, programEnrolmentCriteria);
        enrolments = applyUserFilters(enrolments, reportFilters, ProgramEnrolment.schema.name, this.getService(CustomFilterService));

        enrolments = enrolments.map((enc) => {
            const individual = enc.individual;
            const enrolmentDateTime = enc.enrolmentDateTime;
            return {
                individual,
                visitInfo: {
                    uuid: individual.uuid,
                    visitName: [],
                    groupingBy: General.formatDate(enrolmentDateTime),
                    sortingBy: enrolmentDateTime,
                    allow: true,
                }
            };
        });
        return [...enrolments
            .reduce(uniqSubjectWithVisitName, new Map())
            .values()]
            .map(_.identity);
    }

    dueChecklistForDefaultDashboard = (date, queryAdditions) => {
        if (!this.showDueChecklistOnDashboard()) {
            return {individual: [], checklistItemNames: []}
        }
        return this.dueChecklists(date, [], queryAdditions);
    }

    dueChecklists(ignored, reportFilters, queryAdditions) {
        const addressFilter = DashboardReportFilter.getAddressFilter(reportFilters);
        let childEnrolments = this.getRepository(ProgramEnrolment.schema.name).findAll()
            .filtered('voided = false ' + 'AND individual.voided = false ' + 'AND program.name = $0', 'Child');
        if (!_.isEmpty(queryAdditions)) {
            childEnrolments = childEnrolments.filtered(`${queryAdditions}`);
        }
        childEnrolments = RealmQueryService.filterBasedOnAddress(ProgramEnrolment.schema.name, childEnrolments, addressFilter);
        const checklistItemNames = [];
        const enrolmentsWithDueChecklist = childEnrolments.filter(enrolment => {
            let stateArray = [];
            _.some(enrolment.checklists, checklist => {
                _.forEach(checklist.items, items => {
                    let applicableState = items.calculateApplicableState();
                    if (!!applicableState.status && applicableState.status.state === "Due") {
                        checklistItemNames.push(items.detail.concept.name)
                        stateArray.push(applicableState.status.state)
                    }
                })
            })
            return _.includes(stateArray, "Due");
        }).map(_.identity);

        let individualsWithVisitInfo = _.map(enrolmentsWithDueChecklist, enl => {
            const individual = enl.individual;
            const enrolmentDateTime = enl.enrolmentDateTime;
            return {
                individual,
                visitInfo: {
                    uuid: individual.uuid,
                    visitName: [],
                    groupingBy: General.formatDate(enrolmentDateTime),
                    sortingBy: enrolmentDateTime,
                    allow: true,
                }
            };
        });
        return {
            individual: individualsWithVisitInfo, checklistItemNames
        }
    }

    voidUnVoidIndividual(individualUUID, setVoided, groupAffiliation) {
        const individual = this.findByUUID(individualUUID);
        let individualClone = individual.cloneForEdit();
        individualClone.voided = setVoided;
        const groupSubjectObservations = this.updateGroupSubjectVoidedStatus(groupAffiliation, setVoided);
        this.register(individualClone, [], undefined, groupSubjectObservations);
    }

    updateGroupSubjectVoidedStatus(groupAffiliation, setVoided) {
        const groupSubjectObservations = groupAffiliation.groupSubjectObservations.map(grpSubject => {
            const clonedGrpSubject = {groupSubject: grpSubject.groupSubject.cloneForEdit()};
            clonedGrpSubject.groupSubject.voided = setVoided;
            return clonedGrpSubject;
        }) || [];
        return groupSubjectObservations;
    }

    determineSubjectForVisitToBeScheduled(individual, nextScheduledVisit) {
        return nextScheduledVisit.subject ? nextScheduledVisit.subject : individual;
    }

    validateAndInjectOtherSubjectForScheduledVisit(individual, nextScheduledVisits) {
        const filteredNextScheduledVisits = [];
        nextScheduledVisits.map(nsv => {
            if ((!_.isEmpty(nsv.subjectUUID) && individual.uuid !== nsv.subjectUUID) ||
                (!_.isEmpty(nsv.programEnrolment) && individual.uuid !== nsv.programEnrolment.individual.uuid)) {
                const subject = !_.isEmpty(nsv.programEnrolment) ? nsv.programEnrolment.individual : this.findByUUID(nsv.subjectUUID);
                try {
                    if (_.isEmpty(subject)) {
                        throw Error(`Attempted to schedule visit for non-existent subject with uuid ${nsv.subjectUUID}`)
                    }
                    if (!this.unVoided(subject)) {
                        throw Error(`Attempted to schedule visit for voided subject with uuid: ${subject.uuid}`);
                    }
                    nsv.subject = subject;
                    filteredNextScheduledVisits.push(nsv);
                } catch (e) {
                    General.logDebug("Rule-Failure", `Error while saving visit schedule for other subject: ${nsv.subjectUUID}`);
                    const subjectTypeUUID = _.isEmpty(subject) ? individual.subjectType.uuid : subject.subjectType.uuid;
                    this.getService(RuleEvaluationService).saveFailedRules(e, subjectTypeUUID, individual.uuid,
                        'VisitSchedule', individual.subjectType.uuid, !_.isEmpty(nsv.programEnrolment) ? 'ProgramEncounter' : 'Encounter', nsv.uuid);
                }
            } else {
                //not setting nsv.subject here to differentiate these from visits being scheduled for other subjects
                filteredNextScheduledVisits.push(nsv);
            }
        });
        return filteredNextScheduledVisits;
    }

    getSubjectsInLocation(addressLevel, subjectTypeName) {
        return this.getAllNonVoided()
            .filtered('lowestAddressLevel.uuid = $0 and subjectType.name = $1', addressLevel.uuid, subjectTypeName);
    }

    getSubjectWithTheNameAndType({firstName, middleName, lastName, subjectType, uuid}) {
        return this.getAllNonVoided()
            .filtered(`uuid <> $0 and firstName = $1 and lastName = $2 and subjectType.uuid = $3 and middleName = $4`,
                uuid, firstName, lastName, subjectType.uuid, middleName);
    }

    getAllBySubjectTypeUUID(subjectTypeUUID) {
        return this.getAllNonVoided().filtered('subjectType.uuid = $0', subjectTypeUUID)
            .sorted('name');
    }

    findAllWithMobileNumber(mobileNumber, subjectTypeUUID = null) {
        const toMatchMobileNumber = _.toString(mobileNumber).slice(-10);
        if (_.isEmpty(toMatchMobileNumber)) return [];
        // Match on contact-question uuids: SQLite cannot query past an answer's concept uuid.
        const contactConceptUUIDs = this.getService(ConceptService).getAll()
            .filtered(`keyValues.key = "${KeyValue.PrimaryContactKey}" or keyValues.key = "${KeyValue.ContactNumberKey}"`)
            .map(concept => concept.uuid);
        if (_.isEmpty(contactConceptUUIDs)) return [];
        const allSubjects = subjectTypeUUID ? this.getAllBySubjectTypeUUID(subjectTypeUUID) : this.getAllNonVoided();
        const contactConceptClause = contactConceptUUIDs.map(uuid => `observations.concept.uuid = "${uuid}"`).join(" or ");
        const probableSubjects = allSubjects.filtered(`observations.valueJSON CONTAINS $0 and (${contactConceptClause})`, toMatchMobileNumber);
        return probableSubjects.filter((subject) => {
            return _.toString(subject.getMobileNumber()).slice(-10) === toMatchMobileNumber;
        });
    }

    getAllBySubjectType(subjectType) {
        // getAll(), not getAllNonVoided() — restore/delete flows must also remove voided subjects
        return this.getAll().filtered('subjectType.uuid = $0', subjectType.uuid);
    }
}

export default IndividualService;
