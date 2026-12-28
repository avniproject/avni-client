/**
 * avni-client#2278: a person's consent status reads the same from records built in memory (the shape Realm hands
 * back after addConsent) and from records written to the SQLite database and read back. Realm itself is checked on
 * a phone.
 *
 * Run: npx jest --selectProjects integration --testPathPattern ConsentStatusParitySqliteTest
 */
jest.mock("../../../src/framework/bean/Service", () => () => (target) => target);
jest.mock("../../../src/store/AppStore", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/framework/db/RealmFactory", () => ({__esModule: true, default: {}}));

import {Consent, ConsentWithdrawal, EntityMappingConfig, Individual, SubjectType} from "openchs-models";
import SchemaGenerator from "../../../src/framework/db/SchemaGenerator";
import SqliteProxy from "../../../src/framework/db/SqliteProxy";
import RepositoryFactory from "../../../src/repository/RepositoryFactory";
import PrivilegeService from "../../../src/service/PrivilegeService";
import ConsentService from "../../../src/service/consent/ConsentService";
import PublishedConsentNoticeService from "../../../src/service/consent/PublishedConsentNoticeService";
import {open} from "@op-engineering/op-sqlite";

const SETTINGS = JSON.stringify({consentRequired: true, consentSwitchedOnDateTime: "2027-01-01T00:00:00.000Z"});
const day = (d, hour = 10) => new Date(`${d}T${String(hour).padStart(2, "0")}:00:00.000Z`);

// One case per row of the card's profile table, plus a same-day tie the save time decides.
const CASES = [
    {name: "given", registered: "2027-06-01", live: {uuid: "v1"}, consents: [["c1", "v1", "2027-06-01"]], withdrawals: []},
    {name: "withdrawn", registered: "2027-06-01", live: {uuid: "v1"}, consents: [["c1", "v1", "2027-06-01"]], withdrawals: [["w1", "c1", "2027-06-02"]]},
    {name: "outdated", registered: "2027-06-01", live: {uuid: "v2", reconsentRequired: true}, consents: [["c1", "v1", "2027-06-01"]], withdrawals: []},
    {name: "missing, registered after the start date", registered: "2027-05-13", live: {uuid: "v1"}, consents: [], withdrawals: []},
    {name: "registered before consent was switched on", registered: "2026-12-01", live: {uuid: "v1"}, consents: [], withdrawals: []},
    {name: "after one direct withdrawal", registered: "2027-05-12", live: {uuid: "v1"}, consents: [], withdrawals: [["w1", null, "2027-06-01"]]},
    {name: "consent again on the day of a withdrawal, saved later", registered: "2027-06-01", live: {uuid: "v1"},
        consents: [["c1", "v1", "2027-06-01", 9], ["c2", "v1", "2027-06-02", 12]], withdrawals: [["w1", "c1", "2027-06-02", 11]]},
];

describe("consent status on both on-device databases", () => {
    let rawDb, proxy, consentService, live;

    beforeEach(() => {
        rawDb = open({});
        const cfg = EntityMappingConfig.getInstance();
        const tableMetaMap = SchemaGenerator.generateAll(cfg);
        for (const sql of SchemaGenerator.generateCreateTableStatements(tableMetaMap)) rawDb.executeSync(sql);
        proxy = new SqliteProxy(rawDb, cfg, tableMetaMap, SchemaGenerator.buildRealmSchemaMap(cfg));
        const repositoryFactory = new RepositoryFactory(proxy);
        const services = new Map();
        const context = {getRepositoryFactory: () => repositoryFactory, getService: (key) => services.get(key)};
        services.set(PrivilegeService, {hasAllPrivileges: () => true});
        services.set(PublishedConsentNoticeService, {getLive: () => live, allFor: () => [live]});
        consentService = new ConsentService(proxy, context);
    });

    afterEach(() => rawDb && rawDb.close());

    const inMemory = ({registered, consents, withdrawals}) => {
        const subjectType = SubjectType.create("Person", false, false, SubjectType.types.Person);
        subjectType.uuid = "st";
        subjectType.settings = SETTINGS;
        const person = Individual.createEmptyInstance();
        person.uuid = "p";
        person.subjectType = subjectType;
        person.registrationDate = new Date(registered);
        consents.forEach(([uuid, noticeUuid, date, hour]) => {
            const c = new Consent();
            Object.assign(c, {uuid, publishedNoticeUuid: noticeUuid, consentDate: new Date(date), savedDateTime: day(date, hour), voided: false});
            person.addConsent(c);
        });
        withdrawals.forEach(([uuid, consentUuid, date, hour]) => {
            const w = new ConsentWithdrawal();
            Object.assign(w, {uuid, consentUuid, withdrawalDate: new Date(date), savedDateTime: day(date, hour), voided: false});
            person.addConsentWithdrawal(w);
        });
        return person;
    };

    const storedAndReadBack = ({registered, consents, withdrawals}) => {
        proxy.write(() => {
            proxy.create("SubjectType", {uuid: "st", name: "Person", type: "Person", voided: false, settings: SETTINGS}, true);
            proxy.create("Individual", {uuid: "p", firstName: "Asha", subjectType: {uuid: "st"}, registrationDate: new Date(registered), voided: false}, true);
            consents.forEach(([uuid, noticeUuid, date, hour]) => proxy.create("Consent",
                {uuid, individual: {uuid: "p"}, publishedNoticeUuid: noticeUuid, consentDate: new Date(date), savedDateTime: day(date, hour), voided: false}, true));
            withdrawals.forEach(([uuid, consentUuid, date, hour]) => proxy.create("ConsentWithdrawal",
                {uuid, individual: {uuid: "p"}, consentUuid, withdrawalDate: new Date(date), savedDateTime: day(date, hour), voided: false}, true));
        });
        return consentService.findByUUID("p", "Individual");
    };

    const answers = (person) => ({
        status: consentService.statusFor(person).status,
        current: _uuid(consentService.statusFor(person).current),
        canWithdraw: consentService.canWithdraw(person),
        canCaptureConsent: consentService.canCaptureConsent(person),
    });
    const _uuid = (record) => (record ? record.uuid : null);

    CASES.forEach((c) => it(`reads the same for a person ${c.name}`, () => {
        live = {voided: false, reconsentRequired: false, ...c.live};
        const fromMemory = answers(inMemory(c));
        const fromDatabase = answers(storedAndReadBack(c));
        expect(fromDatabase).toEqual(fromMemory);
    }));

    it("the cases cover every status the profile can show, except consent switched off", () => {
        const seen = new Set(CASES.map((c) => {
            live = {voided: false, reconsentRequired: false, ...c.live};
            return consentService.statusFor(inMemory(c)).status;
        }));
        expect([...seen].sort()).toEqual(["Given", "Missing", "Outdated", "RegisteredBeforeConsent", "Withdrawn"]);
    });
});
