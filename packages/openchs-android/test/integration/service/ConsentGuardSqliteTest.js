/**
 * avni-client#2288: the refusal follows the consent records stored on the phone's SQLite database. A withdrawal saved on
 * the profile refuses new data and edits at once; a consent captured later the same day opens everything again.
 *
 * Run: npx jest --selectProjects integration --testPathPattern ConsentGuardSqliteTest
 */
jest.mock("../../../src/framework/bean/Service", () => () => (target) => target);
jest.mock("../../../src/store/AppStore", () => ({__esModule: true, default: {}}));
jest.mock("../../../src/framework/db/RealmFactory", () => ({__esModule: true, default: {}}));
jest.mock('react-native-randombytes', () => ({
    randomBytes: (n, cb) => { const b = new Uint8Array(n || 16); if (cb) cb(null, b); return b; },
}));
jest.mock('react-native-zip-archive', () => ({zip: jest.fn(), unzip: jest.fn(), subscribe: jest.fn(() => ({remove: jest.fn()}))}));
jest.mock('react-native-keychain', () => ({
    getGenericPassword: jest.fn(async () => false), setGenericPassword: jest.fn(async () => {}), resetGenericPassword: jest.fn(async () => {}),
}));
jest.mock("react-native-share", () => ({open: jest.fn(() => Promise.resolve())}));
jest.mock("react-native-html-to-pdf", () => ({convert: jest.fn(() => Promise.resolve({filePath: "/tmp/x.pdf"}))}));

import fs from "fs";
import path from "path";
import I18n from "i18n-js";
import {Consent, EntityMappingConfig} from "openchs-models";
import SchemaGenerator from "../../../src/framework/db/SchemaGenerator";
import SqliteProxy from "../../../src/framework/db/SqliteProxy";
import RepositoryFactory from "../../../src/repository/RepositoryFactory";
import MediaQueueService from "../../../src/service/MediaQueueService";
import PrivilegeService from "../../../src/service/PrivilegeService";
import ConsentService from "../../../src/service/consent/ConsentService";
import ConsentDraft from "../../../src/service/consent/ConsentDraft";
import PublishedConsentNoticeService from "../../../src/service/consent/PublishedConsentNoticeService";
import RuleEvaluationService from "../../../src/service/RuleEvaluationService";
import {allowsDataEntry} from "../../../src/service/consent/ConsentGuard";
import {open} from "@op-engineering/op-sqlite";

I18n.translations = {en: JSON.parse(fs.readFileSync(path.join(__dirname, "../../../translations/en.json"), "utf8")).translations};
I18n.locale = "en";
I18n.defaultSeparator = "::::";

const CONSENT_ON = JSON.stringify({consentRequired: true, consentSwitchedOnDateTime: "2027-01-01T00:00:00.000Z"});
const docs = JSON.stringify({en: {sections: [], withdrawalSections: [], hash: "h"}});

describe("refusal after a withdrawal, on SQLite", () => {
    let rawDb, proxy, consentService, noticeService, services, ruleEvaluationService;

    beforeEach(() => {
        rawDb = open({});
        const cfg = EntityMappingConfig.getInstance();
        const tableMetaMap = SchemaGenerator.generateAll(cfg);
        for (const sql of SchemaGenerator.generateCreateTableStatements(tableMetaMap)) rawDb.executeSync(sql);
        proxy = new SqliteProxy(rawDb, cfg, tableMetaMap, SchemaGenerator.buildRealmSchemaMap(cfg));
        const repositoryFactory = new RepositoryFactory(proxy);
        services = new Map();
        const context = {getRepositoryFactory: () => repositoryFactory, getService: (key) => services.get(key)};
        services.set("userInfoService", {getUserInfo: () => ({userUUID: "u1", name: "worker"})});
        services.set("clinicMediaService", {isFromAnotherPhone: () => false, recordOwnMedia: () => {}});
        services.set(PrivilegeService, {hasAllPrivileges: () => true});
        services.set("FormMappingService", {findConsentForm: () => null});
        services.set("messageService", {getI18n: () => I18n});
        services.set("mediaQueueService", new MediaQueueService(proxy, context));
        noticeService = new PublishedConsentNoticeService(proxy, context);
        services.set(PublishedConsentNoticeService, noticeService);
        consentService = new ConsentService(proxy, context);
        services.set("consentService", consentService);
        ruleEvaluationService = new RuleEvaluationService({}, {beansMap: new Map()});
        ruleEvaluationService.getService = (key) => services.get(key);

        proxy.write(() => {
            proxy.create("SubjectType", {uuid: "st", name: "Person", type: "Person", voided: false, settings: CONSENT_ON}, true);
            proxy.create("AddressLevel", {uuid: "village", name: "Village", level: 1, type: "Village", voided: false}, true);
            proxy.create("Individual", {uuid: "p1", firstName: "Asha", lastName: "Devi", subjectType: {uuid: "st"}, lowestAddressLevel: {uuid: "village"}, registrationDate: new Date("2027-06-01"), voided: false}, true);
            proxy.create("PublishedConsentNotice", {
                uuid: "v1", subjectTypeUuid: "st", versionLabel: "v1", versionOrder: 1, status: "live", reconsentRequired: false,
                documents: docs, completeLanguages: ["en"], voided: false,
            }, true);
        });
    });

    afterEach(() => rawDb && rawDb.close());

    const personNow = () => consentService.findByUUID("p1", "Individual");
    const draftOn = (date) => ({...ConsentDraft.start(noticeService.documentFor(noticeService.getLive({uuid: "st"}), "en")), consentDate: date});
    // A consent saved at a known moment, through the same write a profile capture uses.
    const consentAt = (date, savedAt) => consentService._saveForPerson(personNow(), (person) =>
        consentService.saveRecordInTransaction(person, consentService.buildConsent(person, draftOn(date), new Date(savedAt)), Consent.schema.name));
    const withdrawAt = (date, savedAt) => consentService.saveWithdrawal(personNow(),
        consentService.buildWithdrawal(personNow(), {withdrawalDate: new Date(date)}, null, new Date(savedAt)));
    const editRefused = () => ruleEvaluationService.runEditFormRule({editFormRule: ""}, {uuid: "en1", individual: {uuid: "p1"}}, "Encounter").isDisallowed();

    it("refuses after a withdrawal, and opens again after consent is captured", () => {
        consentAt("2027-06-02", "2027-06-02T10:00:00Z");
        expect(allowsDataEntry({uuid: "p1"}, (k) => services.get(k))).toEqual({allowed: true});
        expect(editRefused()).toBe(false);

        withdrawAt("2027-06-05", "2027-06-05T09:00:00Z");
        expect(allowsDataEntry({uuid: "p1"}, (k) => services.get(k))).toEqual({
            allowed: false,
            message: "Consent withdrawn on 05 Jun 2027. New forms and edits can't be recorded for Asha Devi. Information already recorded is kept until the organisation's deletion process.",
        });
        expect(editRefused()).toBe(true);

        consentAt("2027-06-05", "2027-06-05T11:00:00Z");
        expect(allowsDataEntry({uuid: "p1"}, (k) => services.get(k))).toEqual({allowed: true});
        expect(editRefused()).toBe(false);
    });
});
