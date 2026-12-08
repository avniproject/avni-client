// Run: npx jest --selectProjects integration --testPathPattern ValueJsonQuotedContainsTest
import {assert} from "chai";

jest.mock("../../../../src/framework/bean/Service", () => () => (target) => target);

import {EntityMappingConfig} from "openchs-models";
import SchemaGenerator from "../../../../src/framework/db/SchemaGenerator";
import SqliteProxy from "../../../../src/framework/db/SqliteProxy";
import ObservationsHolderActions from "../../../../src/action/common/ObservationsHolderActions";
import {open} from "@op-engineering/op-sqlite";

const PHONE = "c-phone";
const NAME = "c-name";
const COUNT = "c-count";
const DOB = "c-dob";
const RESULT = "c-result";
const POSITIVE = "a-pos";
const NEGATIVE = "a-neg";
const obs = (concept, value) => ({concept: {uuid: concept}, valueJSON: JSON.stringify(value)});

describe("valueJSON CONTAINS a text with double quotes, on SQLite", () => {
    let rawDb, proxy;

    beforeEach(() => {
        rawDb = open({});
        const cfg = EntityMappingConfig.getInstance();
        const tableMetaMap = SchemaGenerator.generateAll(cfg);
        rawDb.executeSync("PRAGMA foreign_keys = OFF");
        for (const sql of SchemaGenerator.generateCreateTableStatements(tableMetaMap)) rawDb.executeSync(sql);
        proxy = new SqliteProxy(rawDb, cfg, tableMetaMap, SchemaGenerator.buildRealmSchemaMap(cfg));

        proxy.write(() => {
            const create = (schema, data) => proxy.create(schema, data, true, {skipHydration: true});
            create("SubjectType", {uuid: "st", name: "Person", voided: false, active: true, type: "Person"});
            create("EncounterType", {uuid: "et", name: "Visit", voided: false, active: true});
            const person = (uuid, observations, visitObservations) => {
                create("Individual", {uuid, firstName: uuid, registrationDate: new Date(2026, 0, 1), voided: false, subjectType: {uuid: "st"}, observations});
                if (visitObservations) create("Encounter", {uuid: `visit-${uuid}`, encounterDateTime: new Date(2026, 1, 1), voided: false, individual: {uuid}, encounterType: {uuid: "et"}, observations: visitObservations});
            };
            person("asha", [
                obs(PHONE, {phoneNumber: "9876543210", verified: false}),
                obs(NAME, {value: "Asha Devi"}),
                obs(COUNT, {answer: 5}),
                obs(DOB, {answer: "2026-03-04T00:00:00.000Z"}),
                obs(RESULT, {answer: [POSITIVE]}),
            ], [obs(RESULT, {answer: POSITIVE})]);
            person("bina", [
                obs(PHONE, {phoneNumber: "98765432100", verified: false}),
                obs(NAME, {value: "Asha Devi Rao"}),
                obs(COUNT, {answer: 50}),
                obs(DOB, {answer: "2026-03-14T00:00:00.000Z"}),
                obs(RESULT, {answer: [NEGATIVE]}),
            ], [obs(RESULT, {answer: NEGATIVE})]);
            person("élodie", [obs(NAME, {value: "Élodie Kerr"})]);
        });
    });

    afterEach(() => rawDb && rawDb.close());

    const subjects = (query, ...args) => proxy.objects("Individual").filtered(query, ...args).map((s) => s.uuid).sort();
    const subquery = (concept, condition) => `SUBQUERY(observations, $o, $o.concept.uuid == '${concept}' AND ${condition}).@count > 0`;

    it("finds an earlier record for a unique phone number, text and number question", () => {
        const uniqueQuery = (concept, datatype, value) => ObservationsHolderActions._getObservationFilterQueryByConceptType({uuid: concept, datatype}, value);
        assert.deepEqual(subjects(uniqueQuery(PHONE, "PhoneNumber", "9876543210")), ["asha"]);
        assert.deepEqual(subjects(uniqueQuery(NAME, "Text", "Asha Devi")), ["asha"]);
        assert.deepEqual(subjects(uniqueQuery(PHONE, "PhoneNumber", "1111111111")), []);
    });

    it("finds one exact number or date answer, as the search filters ask", () => {
        assert.deepEqual(subjects(subquery(COUNT, `$o.valueJSON CONTAINS[c] '"answer":5'`)), ["asha", "bina"]);
        assert.deepEqual(subjects(subquery(COUNT, `$o.valueJSON CONTAINS[c] '"answer":50'`)), ["bina"]);
        assert.deepEqual(subjects(subquery(DOB, `$o.valueJSON CONTAINS[c] '"answer":"2026-03-04'`)), ["asha"]);
    });

    it("finds a coded answer quoted the way report cards write it", () => {
        assert.deepEqual(subjects(`SUBQUERY(observations, $o, $o.valueJSON CONTAINS '"${POSITIVE}"').@count > 0`), ["asha"]);
        assert.deepEqual(subjects(`SUBQUERY(observations, $o, $o.valueJSON CONTAINS '${POSITIVE}').@count > 0`), ["asha"]);
        assert.deepEqual(subjects(`SUBQUERY(encounters, $e, SUBQUERY($e.observations, $o, $o.valueJSON CONTAINS '"${NEGATIVE}"').@count > 0).@count > 0`), ["bina"]);
    });

    it("keeps a backslash in the search text as Realm does, so \\\" matches only a quote the stored JSON escapes", () => {
        proxy.write(() => proxy.create("Individual", {uuid: "hi", firstName: "hi", registrationDate: new Date(2026, 0, 1), voided: false, subjectType: {uuid: "st"}, observations: [obs(NAME, {value: 'say "hi"'})]}, true, {skipHydration: true}));
        // Realm 12.14.2: "\"a-pos\"" finds nobody (the stored JSON has "a-pos" unescaped); "\"hi\"" finds the escaped quotes of 'say "hi"'.
        assert.deepEqual(subjects(`SUBQUERY(observations, $o, $o.valueJSON CONTAINS "\\"${POSITIVE}\\"").@count > 0`), []);
        assert.deepEqual(subjects(`observations.valueJSON CONTAINS "\\"${POSITIVE}\\""`), []);
        assert.deepEqual(subjects(`SUBQUERY(observations, $o, $o.valueJSON CONTAINS "\\"hi\\"").@count > 0`), ["hi"]);
        assert.deepEqual(subjects(`observations.valueJSON CONTAINS "\\"hi\\""`), ["hi"]);
        // BEGINSWITH inside a SUBQUERY is not translated to SQL, so these are filtered in JS.
        assert.deepEqual(subjects(subquery(RESULT, `$o.valueJSON CONTAINS "\\"${POSITIVE}\\"" AND $o.valueJSON BEGINSWITH '{'`)), []);
        assert.deepEqual(subjects(`SUBQUERY(observations, $o, $o.valueJSON CONTAINS "\\"hi\\"" AND $o.valueJSON BEGINSWITH '{').@count > 0`), ["hi"]);
    });

    it("gives the same answer whether or not the whole-column pre-check applies", () => {
        assert.deepEqual(subjects(`observations.valueJSON CONTAINS[c] 'ASHA DEVI'`), ["asha", "bina"]);
        assert.deepEqual(subjects(`observations.valueJSON CONTAINS[c] $0`, "asha devi rao"), ["bina"]);
        assert.deepEqual(subjects(`observations.valueJSON BEGINSWITH '{"value":"Asha'`), ["asha", "bina"]);
        assert.deepEqual(subjects(`observations.valueJSON ENDSWITH 'Rao"}'`), ["bina"]);
    });

    it("finds a quoted text on the whole answers list, outside a SUBQUERY", () => {
        assert.deepEqual(subjects(`observations.valueJSON CONTAINS '"${POSITIVE}"'`), ["asha"]);
        assert.deepEqual(subjects(`observations.valueJSON CONTAINS[c] '"PHONENUMBER":"9876543210"'`), ["asha"]);
        assert.deepEqual(subjects(`observations.concept.uuid == '${RESULT}' AND observations.valueJSON CONTAINS[c] '${NEGATIVE}'`), ["bina"]);
    });

    it("matches case only with [c] and takes % and _ literally, as Realm does", () => {
        assert.deepEqual(subjects(subquery(NAME, `$o.valueJSON CONTAINS 'asha devi'`)), []);
        assert.deepEqual(subjects(subquery(NAME, `$o.valuejson CONTAINS 'Devi Rao'`)), ["bina"]);
        assert.deepEqual(subjects(`observations.valueJSON CONTAINS 'asha devi'`), []);
        assert.deepEqual(subjects(`observations.valueJSON CONTAINS[c] 'Asha_Devi'`), []);
        assert.deepEqual(subjects(subquery(NAME, `$o.valueJSON CONTAINS[c] 'Asha%Rao'`)), []);
        assert.deepEqual(subjects(`firstName BEGINSWITH '_sha'`), []);
    });

    it("matches BEGINSWITH and ENDSWITH case only with [c], takes * ? [ literally and a null text as empty", () => {
        assert.deepEqual(subjects(`firstName BEGINSWITH 'as'`), ["asha"]);
        assert.deepEqual(subjects(`firstName BEGINSWITH 'AS'`), []);
        assert.deepEqual(subjects(`firstName BEGINSWITH[c] 'AS'`), ["asha"]);
        assert.deepEqual(subjects(`firstName ENDSWITH 'NA'`), []);
        assert.deepEqual(subjects(`firstName ENDSWITH[c] 'NA'`), ["bina"]);
        assert.deepEqual(subjects(`firstName BEGINSWITH 'a*'`), []);
        assert.deepEqual(subjects(`firstName ENDSWITH '?a'`), []);
        assert.deepEqual(subjects(`firstName BEGINSWITH $0`, null), ["asha", "bina", "élodie"]);
        assert.deepEqual(subjects(`firstName CONTAINS null AND firstName ENDSWITH $0`, "na"), ["bina"]);
    });

    it("folds accented letters for [c] the way Realm does", () => {
        assert.deepEqual(subjects(subquery(NAME, `$o.valueJSON CONTAINS[c] 'ÉLODIE'`)), ["élodie"]);
        assert.deepEqual(subjects(`observations.valueJSON CONTAINS[c] 'ÉLODIE'`), ["élodie"]);
        assert.deepEqual(subjects(`observations.valueJSON CONTAINS 'ÉLODIE'`), []);
    });

    it("does not match the question's uuid or other keys of the stored answer", () => {
        assert.deepEqual(subjects(`SUBQUERY(observations, $o, $o.valueJSON CONTAINS '${PHONE}').@count > 0`), []);
        assert.deepEqual(subjects(`observations.valueJSON CONTAINS '${RESULT}'`), []);
    });
});
