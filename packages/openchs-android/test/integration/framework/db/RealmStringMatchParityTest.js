// Run: npx jest --selectProjects integration --testPathPattern RealmStringMatchParityTest
import {RealmQueryParser} from "../../../../src/framework/db/RealmQueryParser";
import {open} from "@op-engineering/op-sqlite";

// Each query's matching rows as Realm 12.14.2 returned them for these values; SQLite must return the same.
const NAMES = ["Asha", "asha devi", "bina", "BINA", "", null, "Élodie", "élodie", "ÉLODIE", "50%_x", "a*b", "a?c", "[x]", "back\\slash", "Ñandú", "straße", "АНЯ", "аня", "ΣΟΦΙΑ", "σοφια", "Ŋa", "ŋa", "Ǆ", "ǆ", "Ø", "ø", "Þ", "þ", "Ÿ", "ÿ"];
const QUERIES = [
    ["name CONTAINS 'as'"], ["name CONTAINS[c] 'AS'"], ["name BEGINSWITH 'as'"], ["name BEGINSWITH[c] 'AS'"],
    ["name ENDSWITH 'NA'"], ["name ENDSWITH[c] 'na'"], ["name CONTAINS '%_'"], ["name CONTAINS[c] '%'"], ["name BEGINSWITH 'a*'"],
    ["name BEGINSWITH 'a?'"], ["name BEGINSWITH '['"], ["name ENDSWITH[c] ']'"], ["name CONTAINS $0", "\\"], ["name CONTAINS[c] $0", "\\S"],
    ["name CONTAINS[c] 'élo'"], ["name CONTAINS[c] 'ÉLO'"], ["name BEGINSWITH[c] 'é'"], ["name ENDSWITH[c] 'DIE'"], ["name CONTAINS 'Élo'"],
    ["name CONTAINS[c] 'ñ'"], ["name CONTAINS[c] 'NANDÚ'"], ["name CONTAINS[c] 'SS'"], ["name CONTAINS[c] 'ß'"],
    ["name CONTAINS ''"], ["name BEGINSWITH[c] ''"], ["name CONTAINS $0", null], ["name BEGINSWITH $0", null], ["name ENDSWITH[c] $0", null],
    ["name CONTAINS null"], ["name LIKE $0", null], ["name LIKE ''"], ["name LIKE 'a*'"], ["name LIKE[c] 'A?C'"], ["name LIKE '*%*'"], ["name LIKE 'A*'"], ["name LIKE '*[x]*'"], ["name LIKE[c] 'É*'"], ["name LIKE '?'"],
    ["name CONTAINS[c] 'аня'"], ["name CONTAINS[c] 'ΣΟΦΙΑ'"], ["name CONTAINS[c] 'ŋa'"], ["name CONTAINS[c] 'Ǆ'"], ["name CONTAINS[c] 'ø'"], ["name CONTAINS[c] 'Ø'"],
    ["name CONTAINS[c] 'þ'"], ["name BEGINSWITH[c] 'ÿ'"], ["name ENDSWITH[c] 'Ÿ'"], ["name LIKE[c] 'ø'"],
    ["NOT name CONTAINS 'as'"], ["NOT name BEGINSWITH[c] 'A'"], ["NOT name LIKE 'a*'"], ["NOT name CONTAINS $0", null], ["NOT (name CONTAINS 'a' OR name ENDSWITH 'A')"],
];
const REALM_MATCHES = [[1, 13], [0, 1, 13], [1], [0, 1], [3], [2, 3], [9], [9], [10], [11], [12], [12], [13], [13], [6, 7, 8], [6, 7, 8], [6, 7, 8], [6, 7, 8], [6], [14], [], [], [15], [0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29], [0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29], [5], [4], [1, 10, 11], [11], [9], [0], [12], [6, 7, 8], [22, 23, 24, 25, 26, 27, 28, 29], [17], [18], [21], [22], [24, 25], [24, 25], [26, 27], [29], [28], [24, 25], [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29], [2, 3, 4, 5, 6, 7, 8, 9, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29], [0, 2, 3, 4, 5, 6, 7, 8, 9, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29], [], [4, 5, 6, 7, 8, 9, 12, 16, 17, 18, 19, 22, 23, 24, 25, 26, 27, 28, 29]];

describe("string matching on SQLite gives what Realm gives", () => {
    let db;
    beforeAll(() => {
        db = open({});
        db.executeSync('CREATE TABLE p ("id" INTEGER PRIMARY KEY, "name" TEXT)');
        NAMES.forEach((name, id) => db.executeSync('INSERT INTO p ("id", "name") VALUES (?, ?)', [id, name]));
    });
    afterAll(() => db.close());

    const schemaMap = new Map([["P", {name: "P", primaryKey: "id", properties: {id: "int", name: "string?"}}]]);
    test.each(QUERIES.map((query, i) => [query[0], query.slice(1), REALM_MATCHES[i]]))("%s %j", (query, args, realmMatches) => {
        const parsed = RealmQueryParser.parse(query, args, "P", schemaMap);
        expect(parsed.unsupported).toBe(false);
        const ids = db.executeSync(`SELECT "id" FROM p AS t0 WHERE ${parsed.where} ORDER BY "id"`, parsed.params).rows.map((row) => row.id);
        expect(ids.map((id) => NAMES[id])).toEqual(realmMatches.map((id) => NAMES[id]));
    });
});

// Realm keeps a backslash in a quoted value as part of the text; an escaped quote only keeps the value from ending there.
const ESCAPE_NAMES = ["it's", "it\\'s", 'say "hi"', 'say \\"hi\\"', "back\\slash", "a\\nb"];
const ESCAPE_QUERIES = [
    ["name == 'it\\'s'", [1]], ["name == \"it's\"", [0]], ["name CONTAINS 'it\\'s'", [1]], ["name CONTAINS[c] 'IT\\'S'", [1]],
    ["name == \"say \\\"hi\\\"\"", [3]], ["name CONTAINS \"\\\"hi\\\"\"", [3]], ["name CONTAINS '\"hi\"'", [2]],
    ["name CONTAINS 'k\\\\s'", []], ["name CONTAINS 'a\\nb'", [5]],
    ["name BEGINSWITH 'it\\''", [1]], ["name ENDSWITH '\\'s'", [1]], ["name LIKE 'it\\'*'", [1]],
];

describe("quoted values with a backslash match on SQLite what they match on Realm", () => {
    let db;
    beforeAll(() => {
        db = open({});
        db.executeSync('CREATE TABLE p ("id" INTEGER PRIMARY KEY, "name" TEXT)');
        ESCAPE_NAMES.forEach((name, id) => db.executeSync('INSERT INTO p ("id", "name") VALUES (?, ?)', [id, name]));
    });
    afterAll(() => db.close());

    const schemaMap = new Map([["P", {name: "P", primaryKey: "id", properties: {id: "int", name: "string?"}}]]);
    test.each(ESCAPE_QUERIES)("%s", (query, realmMatches) => {
        const parsed = RealmQueryParser.parse(query, [], "P", schemaMap);
        expect(parsed.unsupported).toBe(false);
        const ids = db.executeSync(`SELECT "id" FROM p AS t0 WHERE ${parsed.where} ORDER BY "id"`, parsed.params).rows.map((row) => row.id);
        expect(ids.map((id) => ESCAPE_NAMES[id])).toEqual(realmMatches.map((id) => ESCAPE_NAMES[id]));
    });
});
