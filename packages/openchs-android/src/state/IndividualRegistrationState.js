import AbstractDataEntryState from "./AbstractDataEntryState";
import Wizard from "./Wizard";
import _ from "lodash";
import ConceptService from "../service/ConceptService";
import {StaticFormElementGroup, Individual, ObservationsHolder, WorkLists, WorkList, WorkItem, Concept} from "avni-models";
import General from "../utility/General";
import {logTaskStarted} from "../utility/Analytics";
import HouseholdState from "./HouseholdState";
import IndividualService from "../service/IndividualService";
import {ValidationResult} from "openchs-models";
import EntityService from "../service/EntityService";
import TimerState from "./TimerState";
import {CONSENT_KEYS, guardianOptions, validateSignerAge} from "../service/consent/ConsentRules";

class IndividualRegistrationState extends AbstractDataEntryState {
    constructor(validationResults, formElementGroup, wizard, genders, age, ageProvidedInYears, individual, group, isNewEntity, filteredFormElements, individualSubjectType, workLists, timerState) {
        super(validationResults, formElementGroup, wizard, isNewEntity, filteredFormElements, workLists, timerState, isNewEntity);
        this.genders = genders;
        this.age = age;
        this.ageProvidedInYears = ageProvidedInYears;
        this.individual = individual;
        this.group = group;
        // The consent taken so far on this registration (#2278); null until the consent step fills it.
        this.consentDraft = null;
        this.individualSubjectType = individualSubjectType;
        this.household = new HouseholdState(workLists);
    }

    getEntity() {
        return this.individual;
    }

    getEntityType() {
        return Individual.schema.name;
    }

    getEntityContext() {
        return {
            group: this.group,
            affiliatedGroups: this.getAffiliatedGroups()
        }
    }

    getAffiliatedGroups() {
        return this.groupAffiliation ?
          _.map(this.groupAffiliation.groupSubjectObservations, ({groupSubject}) => groupSubject) : [];
    }

    static createLoadState(form, genders, individual, workLists, minLevelTypeUUIDs, saveDrafts, groupAffiliationState, isNewEntity, group) {
        const wizard = new Wizard(_.isNil(form) ? 1 : form.numberOfPages + 1, 2);
        const individualRegistrationState = new IndividualRegistrationState([],
            new StaticFormElementGroup(form), wizard, genders, "", true, individual, group, isNewEntity,
            [], individual.subjectType,
            workLists || new WorkLists(new WorkList(new WorkItem(General.randomUUID(), WorkItem.type.REGISTRATION))), null);
        individualRegistrationState.form = form;
        individualRegistrationState.minLevelTypeUUIDs = minLevelTypeUUIDs;
        individualRegistrationState.saveDrafts = saveDrafts;
        individualRegistrationState.groupAffiliation = groupAffiliationState;
        // Telemetry: marks the start of the registration flow so we can time it end-to-end
        // (see completed() in PersonRegisterViewsMixin.js). Only for genuinely new subjects -
        // editing an existing one isn't "completing a registration".
        individualRegistrationState.registrationStartTime = isNewEntity ? Date.now() : null;
        if (isNewEntity) {
            logTaskStarted('registration', _.get(individual, 'subjectType.name'));
        }
        return individualRegistrationState;
    }

    clone() {
        const newState = new IndividualRegistrationState();
        // newState.individual = this.individual.cloneForEdit();
        newState.individual = this.individual;
        newState.group = this.group;
        newState.genders = this.genders;
        newState.age = this.age;
        newState.ageProvidedInYears = this.ageProvidedInYears;
        newState.form = this.form;
        newState.filteredFormElements = this.filteredFormElements;
        newState.individualSubjectType = this.individualSubjectType.clone();
        newState.household = this.household.clone();
        newState.minLevelTypeUUIDs = this.minLevelTypeUUIDs;
        newState.saveDrafts = this.saveDrafts;
        newState.groupAffiliation = this.groupAffiliation;
        newState.registrationStartTime = this.registrationStartTime;
        newState.consentDraft = this.consentDraft;
        super.clone(newState);
        return newState;
    }

    getWorkContext() {
        return {
            subjectTypeName: "Individual",
            subjectUUID: this.individual.uuid,
        };
    }

    get observationsHolder() {
        return new ObservationsHolder(this.individual.observations);
    }

    movePrevious() {
        this.wizard.movePrevious();
        this.formElementGroup = this.wizard.isNonFormPage() ?
            new StaticFormElementGroup(this.formElementGroup.form) :
            this.formElementGroup.previous();
    }

    get staticFormElementIds() {
        const groupAffiliationFormElements = this.filteredFormElements.filter(({concept}) => concept.dataType === Concept.dataType.GroupAffiliation).map(({uuid}) => uuid);
        return this.wizard.isFirstPage() ? [..._.keys(Individual.validationKeys), ..._.values(HouseholdState.validationKeys), CONSENT_KEYS.signerAge] : [...groupAffiliationFormElements];
    }

    validateEntity(context) {
        const validationResults = this.individual.validate();
        const locationValidation = this.validateLocation(
            this.individual.registrationLocation,
            Individual.validationKeys.REGISTRATION_LOCATION,
            context
        );
        if(!_.isEmpty(this.household.relativeGender)){
            validationResults.push(this.household.validateRelativeGender(this.individual.gender));
            validationResults.push(this.household.validateRelativeAge(this.individual));
        }
        validationResults.push(locationValidation);
        validationResults.push(this.validateName(context));
        validationResults.push(...this.groupAffiliation.validate(this.filteredFormElements));
        validationResults.push(this.validateConsentSignerAge());
        return validationResults;
    }

    // A child cannot consent for themselves (#2285): checked once the date of birth is known, against the consent taken.
    validateConsentSignerAge() {
        return validateSignerAge(this.individual, this.consentDraft, guardianOptions(_.get(this.individual, "subjectType")));
    }

    validateName(context) {
        const {firstName, middleName, lastName, subjectType, uuid} = this.individual;
        const nameValidationKey = Individual.validationKeys.NAME;
        if (subjectType.uniqueName) {
            const savedSubjectsWithSameName = context.get(IndividualService).getSubjectWithTheNameAndType({firstName, middleName, lastName, subjectType, uuid});
            return savedSubjectsWithSameName.length === 0 ? ValidationResult.successful(nameValidationKey) : ValidationResult.failure(nameValidationKey, 'duplicateValue', {subjectTypeName: subjectType.name});
        }
        return ValidationResult.successful(nameValidationKey);
    }

    validateEntityAgainstRule(ruleService) {
        throw new Error("Assertion: Not implemented as validation in handled asynchronously now");
    }

    async validateEntityAgainstRuleAsync(ruleService) {
        return await ruleService.validateAgainstRuleAsync(this.individual, this.formElementGroup.form, 'Individual', this.getEntityContext());
    }

    async executeRule(ruleService, context) {
        let decisions = await ruleService.getDecisions(this.individual, 'Individual', {}, this.getEntityContext());
        context.get(ConceptService).addDecisions(this.individual.observations, decisions.registrationDecisions);

        return decisions;
    }

    getEffectiveDataEntryDate() {
        return this.individual.registrationDate;
    }

    getNextScheduledVisits(ruleService, context) {
        const nextScheduledVisits = ruleService.getNextScheduledVisits(this.individual, Individual.schema.name, [], this.getEntityContext())
          .filter((x) => !this.isAlreadyScheduled(this.individual, x));
        return context.get(IndividualService).validateAndInjectOtherSubjectForScheduledVisit(this.individual, nextScheduledVisits);
    }

    getEntityResultSetByType(context) {
        return context.get(EntityService).getAllNonVoided(Individual.schema.name).filtered('subjectType.uuid = $0', this.individual.subjectType.uuid);
    }
}

export default IndividualRegistrationState;
