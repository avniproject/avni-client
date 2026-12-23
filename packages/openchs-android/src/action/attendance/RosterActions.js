import _ from "lodash";
import moment from "moment";
import {AttendanceRecord, Encounter, ProgramEncounter, Session, WorkItem} from "avni-models";
import General from "../../utility/General";
import GroupSubjectService from "../../service/GroupSubjectService";
import SessionService from "../../service/SessionService";
import AttendanceRecordService from "../../service/AttendanceRecordService";
import ConceptService from "../../service/ConceptService";
import UserInfoService from "../../service/UserInfoService";
import {resolveFollowUps} from "../../service/attendance/FollowUpResolver";
import {dataEntryRefusal} from "../../service/consent/ConsentGuard";

export class RosterActions {
    static getInitialState() {
        return {
            groupSubject: null,
            attendanceType: null,
            scheduledDate: null,
            dayType: null,
            existingSession: null,
            roster: [],
            notes: "",
            absenceReasonAnswers: [],
            otherReasonConceptUUID: null,
            sessionReasonAnswers: [],
            sessionReasonConceptUUID: null,
            followUpEncounterTypeUuid: null,
            saveError: null,
            pendingAutoShareWorkItem: null,
        };
    }

    static onLoad(state, action, context) {
        const {groupSubject, attendanceType, scheduledDate, dayType} = action;
        const groupSubjectService = context.get(GroupSubjectService);
        const sessionService = context.get(SessionService);
        const recordService = context.get(AttendanceRecordService);
        const conceptService = context.get(ConceptService);

        const members = groupSubjectService.getGroupSubjects(groupSubject)
            .filter(gs => !gs.memberSubject.voided && RosterActions._isEligibleOn(gs, scheduledDate));

        const realmSession = sessionService.findExistingSession(groupSubject.uuid, scheduledDate, attendanceType.uuid);
        const existingRecords = realmSession
            ? _.keyBy(recordService.findBySession(realmSession.uuid), "subjectUUID")
            : {};

        const roster = members.map(gs => {
            const prior = existingRecords[gs.memberSubject.uuid];
            return {
                subjectUUID: gs.memberSubject.uuid,
                name: gs.memberSubject.nameString,
                status: prior ? prior.status : AttendanceRecord.status.PRESENT,
                reasonConceptUUIDs: prior ? [...(prior.reasonConceptUUIDs || [])] : [],
                otherReasonText: prior ? (prior.otherReasonText || "") : "",
                needsFollowUp: prior ? !!prior.needsFollowUp : false,
                followUpEncounterUUID: prior ? (prior.followUpEncounterUUID || null) : null,
            };
        }).sort((a, b) => a.name.localeCompare(b.name));

        const absenceReasonConceptUUID = attendanceType.getAbsenceReasonConceptUUID();
        const absenceReasonAnswers = absenceReasonConceptUUID
            ? RosterActions._answersFor(conceptService, absenceReasonConceptUUID)
            : [];

        // The "Other → fill it in" answer is declared explicitly in the attendance type
        // config (one of the absence-reason answers); the free-text box shows only when it
        // is the selected reason. Empty when the org hasn't configured an Other reason.
        const otherReasonConceptUUID = attendanceType.getConfig().otherReasonConcept || null;

        const sessionOutcomeConceptUUID = attendanceType.getSessionOutcomeReasonConceptUUID();
        const sessionReasonAnswers = sessionOutcomeConceptUUID
            ? RosterActions._answersFor(conceptService, sessionOutcomeConceptUUID)
            : [];

        return {
            ...state,
            groupSubject,
            attendanceType,
            scheduledDate,
            dayType: dayType || null,
            existingSession: RosterActions._snapshotSession(realmSession),
            roster,
            notes: realmSession ? (realmSession.notes || "") : "",
            absenceReasonAnswers,
            otherReasonConceptUUID,
            sessionReasonAnswers,
            sessionReasonConceptUUID: realmSession ? (realmSession.reasonConceptUUID || null) : null,
            followUpEncounterTypeUuid: attendanceType.getFollowUpEncounterTypeUUID(),
            saveError: null,
            pendingAutoShareWorkItem: null,
        };
    }

    static onSetSessionReason(state, action) {
        return {...state, sessionReasonConceptUUID: action.reasonConceptUUID};
    }

    static isHolidayLikeDayType(dayType) {
        return dayType === "weekly_off" || dayType === "public_holiday";
    }

    static onTogglePresence(state, action) {
        const roster = state.roster.map(r => {
            if (r.subjectUUID !== action.subjectUUID) return r;
            const flipped = r.status === AttendanceRecord.status.PRESENT
                ? AttendanceRecord.status.ABSENT
                : AttendanceRecord.status.PRESENT;
            const becamePresent = flipped === AttendanceRecord.status.PRESENT;
            return {
                ...r,
                status: flipped,
                reasonConceptUUIDs: becamePresent ? [] : r.reasonConceptUUIDs,
                otherReasonText: becamePresent ? "" : r.otherReasonText,
                needsFollowUp: becamePresent ? false : r.needsFollowUp,
            };
        });
        return {...state, roster};
    }

    // Single-tap toggle: adds the reason if absent, removes it if already selected.
    // 0/1/many selections are all valid.
    static onToggleReason(state, action) {
        const roster = state.roster.map(r => {
            if (r.subjectUUID !== action.subjectUUID) return r;
            const current = r.reasonConceptUUIDs || [];
            const reasonConceptUUIDs = current.includes(action.reasonConceptUUID)
                ? current.filter(uuid => uuid !== action.reasonConceptUUID)
                : [...current, action.reasonConceptUUID];
            // "Other" free text only lives while the configured Other reason is selected.
            const otherReasonText = RosterActions._hasOtherReasonSelected(state, reasonConceptUUIDs)
                ? r.otherReasonText
                : "";
            return {...r, reasonConceptUUIDs, otherReasonText};
        });
        return {...state, roster};
    }

    static onSetOtherReasonText(state, action) {
        const roster = state.roster.map(r =>
            r.subjectUUID === action.subjectUUID
                ? {...r, otherReasonText: action.text}
                : r
        );
        return {...state, roster};
    }

    // The "Other → fill it in" answer is declared in the attendance type config
    // (otherReasonConcept); the free text lives only while that answer is selected.
    static _hasOtherReasonSelected(state, reasonConceptUUIDs) {
        const otherUUID = state.otherReasonConceptUUID;
        return !!otherUUID && (reasonConceptUUIDs || []).includes(otherUUID);
    }

    static onToggleNeedsFollowUp(state, action) {
        const roster = state.roster.map(r =>
            r.subjectUUID === action.subjectUUID
                ? {...r, needsFollowUp: !r.needsFollowUp}
                : r
        );
        return {...state, roster};
    }

    static onMarkAllAbsent(state) {
        const roster = state.roster.map(r => ({
            ...r,
            status: AttendanceRecord.status.ABSENT,
        }));
        return {...state, roster};
    }

    static onMarkAllPresent(state) {
        const roster = state.roster.map(r => ({
            ...r,
            status: AttendanceRecord.status.PRESENT,
            reasonConceptUUIDs: [],
            otherReasonText: "",
            needsFollowUp: false,
        }));
        return {...state, roster};
    }

    static onSetNotes(state, action) {
        return {...state, notes: action.notes};
    }

    static onSave(state, action, context) {
        const {groupSubject, attendanceType, scheduledDate, dayType, existingSession, roster, notes, sessionReasonConceptUUID} = state;
        if (_.isEmpty(roster)) {
            return {...state, saveError: "rosterEmptyError", lastSaveResult: null, pendingAutoShareWorkItem: null};
        }
        if (RosterActions.isHolidayLikeDayType(dayType) && _.isEmpty((sessionReasonConceptUUID || "").trim())) {
            return {...state, saveError: "sessionReasonRequiredOnHoliday", lastSaveResult: null, pendingAutoShareWorkItem: null};
        }

        const sessionService = context.get(SessionService);
        const recordService = context.get(AttendanceRecordService);
        const userInfoService = context.get(UserInfoService);

        const session = new Session();
        session.uuid = existingSession ? existingSession.uuid : General.randomUUID();
        session.groupSubjectUUID = groupSubject.uuid;
        session.scheduledDate = scheduledDate;
        session.attendanceTypeUUID = attendanceType.uuid;
        session.notes = notes || null;
        session.markedByUserName = userInfoService.getUserInfo().username;
        session.voided = false;

        // Re-mark path: reuse prior AttendanceRecord UUIDs so the upsert replaces the
        // same Realm row instead of creating duplicates.
        const priorRecordRealmObjects = existingSession ? recordService.findBySession(existingSession.uuid) : [];
        const previousRecords = priorRecordRealmObjects.map(RosterActions._snapshotRecord);
        const priorByStudent = _.keyBy(previousRecords, "subjectUUID");

        const rosterByStudentUUID = _.keyBy(
            roster.map(r => ({...r})),
            "subjectUUID"
        );
        const attendanceRecords = session.markHeld(rosterByStudentUUID, sessionReasonConceptUUID || null);
        attendanceRecords.forEach(r => {
            const prior = priorByStudent[r.subjectUUID];
            if (!prior) return;
            r.uuid = prior.uuid;
            // Preserve the follow-up encounter link only when BOTH prior and new
            // states warrant a follow-up (Absent + needsFollowUp). Otherwise:
            //   - prior warranted, new doesn't → voidStaleFollowUps voids the prior
            //     encounter; carrying the link forward would leave a dangling reference.
            //   - prior didn't warrant → any link on the prior is already dangling;
            //     don't propagate it, otherwise autoCreateFollowUps' skip-if-linked
            //     guard suppresses a legitimate new follow-up.
            const newWarrants = r.status === AttendanceRecord.status.ABSENT && r.needsFollowUp;
            const priorWarranted = prior.status === AttendanceRecord.status.ABSENT && !!prior.needsFollowUp;
            if (newWarrants && priorWarranted) {
                r.followUpEncounterUUID = prior.followUpEncounterUUID || null;
            }
        });

        // Preserve the attendance history of students not on this date's roster (since
        // departed, or not yet enrolled): scope all write/void logic to currently-rendered
        // members only. Reopening an old sheet must never touch a departed student's records
        // or their linked follow-ups — hence no cross-roster void, and voidStaleFollowUps is
        // fed only the prior records of rendered members.
        const renderedSubjectUUIDs = new Set(attendanceRecords.map(r => r.subjectUUID));
        const scopedPreviousRecords = previousRecords.filter(r => renderedSubjectUUIDs.has(r.subjectUUID));

        const memberSubjectType = state.groupSubject.subjectType.group
            ? RosterActions._inferMemberSubjectType(context, state.groupSubject)
            : state.groupSubject.subjectType;

        let followUps = [];
        // A follow-up visit is new data about the member, so none is created for a member who withdrew consent
        // (#2288). Their attendance is still saved, the others' follow-ups are still created, and the refusals are
        // returned for the roster screen to show. The lookup is asked only for members who would get a follow-up.
        const refusedFollowUps = [];
        const followUpResolution = memberSubjectType
            ? resolveFollowUps({attendanceType, studentSubjectType: memberSubjectType, context})
            : null;
        if (followUpResolution) {
            const studentLookup = (subjectUUID) => {
                const student = followUpResolution.studentLookup(subjectUUID);
                if (_.isNil(student)) return null;
                const message = dataEntryRefusal(student, (name) => context.get(name));
                if (_.isNil(message)) return student;
                refusedFollowUps.push({subjectUUID, message});
                return null;
            };
            followUps = session.autoCreateFollowUps({
                attendanceRecords,
                attendanceType,
                encounterType: followUpResolution.encounterType,
                programUUID: followUpResolution.programUUID,
                studentLookup,
                enrolmentLookup: followUpResolution.enrolmentLookup,
            });
        }

        const followUpsForSave = followUps.map(e => ({
            encounter: e,
            schemaName: e.programEnrolment ? ProgramEncounter.schema.name : Encounter.schema.name,
        }));

        const saveResult = sessionService.saveOrUpdate({
            session,
            attendanceRecords,
            followUps: followUpsForSave,
            previousRecords: scopedPreviousRecords,
        });

        const pendingAutoShareWorkItem = RosterActions._buildAutoShareWorkItem(attendanceType, session);

        return {
            ...state,
            existingSession: RosterActions._snapshotSession(session),
            saveError: null,
            lastSaveResult: {
                createdFollowUps: followUps.map(e => ({
                    uuid: e.uuid,
                    encounterTypeName: _.get(e, "encounterType.name", ""),
                    subjectUUID: _.get(e, "individual.uuid") || _.get(e, "programEnrolment.individual.uuid"),
                    earliestVisitDateTime: e.earliestVisitDateTime,
                    maxVisitDateTime: e.maxVisitDateTime,
                })),
                voidedFollowUpCount: saveResult.voidedFollowUps.length,
                skippedFollowUps: saveResult.skippedFollowUps,
                refusedFollowUps,
            },
            pendingAutoShareWorkItem,
            saveCompletedAt: Date.now(),
        };
    }

    static _snapshotSession(realmSession) {
        if (!realmSession) return null;
        return {
            uuid: realmSession.uuid,
            status: realmSession.status,
            notes: realmSession.notes || null,
            reasonConceptUUID: realmSession.reasonConceptUUID || null,
        };
    }

    static _buildAutoShareWorkItem(attendanceType, session) {
        if (!attendanceType || !_.isFunction(attendanceType.isAutoShareOnSave)) return null;
        let enabled = false;
        try {
            enabled = !!attendanceType.isAutoShareOnSave();
        } catch (e) {
            General.logError("RosterActions._buildAutoShareWorkItem", `isAutoShareOnSave threw: ${e.message}`);
            return null;
        }
        if (!enabled) return null;
        return new WorkItem(General.randomUUID(), WorkItem.type.SHARE_SESSION, {sessionUUID: session.uuid, format: "text"});
    }

    static _snapshotRecord(record) {
        return {
            uuid: record.uuid,
            subjectUUID: record.subjectUUID,
            status: record.status,
            reasonConceptUUIDs: record.reasonConceptUUIDs ? [...record.reasonConceptUUIDs] : [],
            otherReasonText: record.otherReasonText || null,
            followUpEncounterUUID: record.followUpEncounterUUID || null,
            needsFollowUp: !!record.needsFollowUp,
        };
    }

    static _inferMemberSubjectType(context, groupSubject) {
        const members = context.get(GroupSubjectService).getGroupSubjects(groupSubject)
            .filter(gs => !gs.memberSubject.voided);
        return members.length > 0 ? members[0].memberSubject.subjectType : null;
    }

    // A member appears on a sheet only for dates within their class-membership window:
    // [start, end], where start = membershipStartDate (falling back to the member's
    // registrationDate when unset) and end = membershipEndDate (open if unset). Both
    // bounds inclusive; compared as YYYY-MM-DD calendar dates (scheduledDate is already
    // canonical), so a since-departed student still shows on the past sheets where they
    // were enrolled, and a newly-added student never shows on pre-join sheets.
    static _isEligibleOn(gs, scheduledDate) {
        const start = gs.membershipStartDate || (gs.memberSubject && gs.memberSubject.registrationDate);
        if (start && RosterActions._toCalendarDate(start) > scheduledDate) return false;
        if (!_.isNil(gs.membershipEndDate) && RosterActions._toCalendarDate(gs.membershipEndDate) < scheduledDate) return false;
        return true;
    }

    static _toCalendarDate(d) {
        return moment(d).format("YYYY-MM-DD");
    }

    static _answersFor(conceptService, conceptUUID) {
        const concept = conceptService.getConceptByUUID(conceptUUID);
        if (!concept) return [];
        const answers = concept.getAnswers ? concept.getAnswers() : [];
        return answers
            .filter(a => a && a.concept && !a.concept.voided)
            .map(a => ({uuid: a.concept.uuid, name: a.concept.name}));
    }

    static clone(state) {
        return {
            ...state,
            roster: state.roster.map(r => ({...r})),
            absenceReasonAnswers: state.absenceReasonAnswers.slice(),
            sessionReasonAnswers: state.sessionReasonAnswers.slice(),
        };
    }
}

const Prefix = "Roster";
RosterActions.Names = {
    ON_LOAD: `${Prefix}.ON_LOAD`,
    TOGGLE_PRESENCE: `${Prefix}.TOGGLE_PRESENCE`,
    TOGGLE_REASON: `${Prefix}.TOGGLE_REASON`,
    SET_OTHER_REASON_TEXT: `${Prefix}.SET_OTHER_REASON_TEXT`,
    TOGGLE_NEEDS_FOLLOW_UP: `${Prefix}.TOGGLE_NEEDS_FOLLOW_UP`,
    SET_SESSION_REASON: `${Prefix}.SET_SESSION_REASON`,
    MARK_ALL_ABSENT: `${Prefix}.MARK_ALL_ABSENT`,
    MARK_ALL_PRESENT: `${Prefix}.MARK_ALL_PRESENT`,
    SET_NOTES: `${Prefix}.SET_NOTES`,
    SAVE: `${Prefix}.SAVE`,
};

RosterActions.Map = new Map([
    [RosterActions.Names.ON_LOAD, RosterActions.onLoad],
    [RosterActions.Names.TOGGLE_PRESENCE, RosterActions.onTogglePresence],
    [RosterActions.Names.TOGGLE_REASON, RosterActions.onToggleReason],
    [RosterActions.Names.SET_OTHER_REASON_TEXT, RosterActions.onSetOtherReasonText],
    [RosterActions.Names.TOGGLE_NEEDS_FOLLOW_UP, RosterActions.onToggleNeedsFollowUp],
    [RosterActions.Names.SET_SESSION_REASON, RosterActions.onSetSessionReason],
    [RosterActions.Names.MARK_ALL_ABSENT, RosterActions.onMarkAllAbsent],
    [RosterActions.Names.MARK_ALL_PRESENT, RosterActions.onMarkAllPresent],
    [RosterActions.Names.SET_NOTES, RosterActions.onSetNotes],
    [RosterActions.Names.SAVE, RosterActions.onSave],
]);

export default RosterActions;
