import _ from "lodash";
import {DraftSubject, Individual} from "avni-models";

// SQLite rejects a draft subject without a name, a registration date and a real lowest address level.
export function canSaveRegistrationDraft(subject) {
    const addressUUID = _.get(subject, 'lowestAddressLevel.uuid');
    return !_.isEmpty(subject.firstName) && !_.isNil(subject.registrationDate)
        && !_.isEmpty(addressUUID) && addressUUID !== Individual.getAddressLevelDummyUUID();
}

// The membership fields are set to null rather than left out, so that saving over an earlier draft clears them.
export function createRegistrationDraft(subject, household, groupAffiliation) {
    const {totalMembers, member, individualRelative} = household;
    const relationUUID = _.isNil(member) ? null : _.get(individualRelative, 'relation.uuid', null);
    const draftSubject = DraftSubject.create(subject, totalMembers);
    draftSubject.setGroupMembership({
        groupSubjectUUID: _.get(member, 'groupSubject.uuid', null),
        groupRoleUUID: _.get(member, 'groupRole.uuid', null),
        membershipStartDate: _.get(member, 'membershipStartDate.value', null),
        relationUUID,
        headOfHouseholdUUID: _.isNil(relationUUID) ? null : _.get(individualRelative, 'individual.uuid', null)
    });
    draftSubject.setGroupAffiliations(_.map(_.get(groupAffiliation, 'groupSubjectObservations'), ({concept, groupSubject}) => ({
        conceptUUID: concept.uuid,
        groupSubjectUUID: groupSubject.groupSubject.uuid,
        groupRoleUUID: groupSubject.groupRole.uuid,
        membershipStartDate: groupSubject.membershipStartDate
    })));
    return draftSubject;
}
