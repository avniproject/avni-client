import RealmQueryParser, {maskQuotedLiterals} from "../../../src/framework/db/RealmQueryParser";
import General from "../../../src/utility/General";

jest.mock("../../../src/framework/errorHandling/ErrorUtil", () => ({
    __esModule: true,
    default: {notifyBugsnag: jest.fn()},
}));

describe("RealmQueryParser", () => {

    describe("simple comparisons", () => {
        it("should parse equality with string literal", () => {
            const result = RealmQueryParser.parse('uuid = "abc-123"');
            expect(result.unsupported).toBe(false);
            expect(result.where).toBe('t0."uuid" = ?');
            expect(result.params).toEqual(["abc-123"]);
        });

        it("should parse equality with single-quoted string", () => {
            const result = RealmQueryParser.parse("name = 'John'");
            expect(result.unsupported).toBe(false);
            expect(result.where).toBe('t0."name" = ?');
            expect(result.params).toEqual(["John"]);
        });

        it("should parse boolean value false", () => {
            const result = RealmQueryParser.parse("voided = false");
            expect(result.unsupported).toBe(false);
            expect(result.where).toBe('t0."voided" = ?');
            expect(result.params).toEqual([0]);
        });

        it("should parse boolean value true", () => {
            const result = RealmQueryParser.parse("active = true");
            expect(result.unsupported).toBe(false);
            expect(result.where).toBe('t0."active" = ?');
            expect(result.params).toEqual([1]);
        });

        it("should parse numeric value", () => {
            const result = RealmQueryParser.parse("level = 3.5");
            expect(result.unsupported).toBe(false);
            expect(result.where).toBe('t0."level" = ?');
            expect(result.params).toEqual([3.5]);
        });

        it("should parse null comparison (IS NULL)", () => {
            const result = RealmQueryParser.parse("encounterDateTime = null");
            expect(result.unsupported).toBe(false);
            expect(result.where).toBe('t0."encounter_date_time" IS NULL');
            expect(result.params).toEqual([]);
        });

        it("should parse not-null comparison (IS NOT NULL)", () => {
            const result = RealmQueryParser.parse("encounterDateTime != null");
            expect(result.unsupported).toBe(false);
            expect(result.where).toBe('t0."encounter_date_time" IS NOT NULL');
        });

        it("should parse inequality operators", () => {
            const result = RealmQueryParser.parse("level > 2");
            expect(result.where).toBe('t0."level" > ?');
            expect(result.params).toEqual([2]);
        });

        it("should handle <> as !=", () => {
            const result = RealmQueryParser.parse("level <> 0");
            expect(result.where).toBe('t0."level" != ?');
            expect(result.params).toEqual([0]);
        });
    });

    describe("parameter substitution", () => {
        it("should substitute $0", () => {
            const result = RealmQueryParser.parse("uuid = $0", ["my-uuid"]);
            expect(result.where).toBe('t0."uuid" = ?');
            expect(result.params).toEqual(["my-uuid"]);
        });

        it("should substitute multiple parameters", () => {
            const result = RealmQueryParser.parse("name = $0 AND level = $1", ["John", 5]);
            expect(result.where).toBe('(t0."name" = ? AND t0."level" = ?)');
            expect(result.params).toEqual(["John", 5]);
        });

        it("should handle Date parameter", () => {
            const date = new Date(2024, 0, 15);
            const result = RealmQueryParser.parse("registrationDate > $0", [date]);
            expect(result.where).toBe('t0."registration_date" > ?');
            expect(result.params).toEqual([date.getTime()]);
        });

        it("should bind a boolean parameter as 1/0 like a boolean literal", () => {
            // SQLite has no boolean type; a raw JS boolean is rejected at bind time.
            expect(RealmQueryParser.parse("voided = $0", [false]).params).toEqual([0]);
            expect(RealmQueryParser.parse("voided = $0", [true]).params).toEqual([1]);
        });
    });

    describe("IN with an array parameter", () => {
        it("binds the whole array as one JSON parameter", () => {
            const result = RealmQueryParser.parse("uuid IN $0", [["a", "b"]]);
            expect(result.unsupported).toBe(false);
            expect(result.where).toBe('t0."uuid" IN (SELECT value FROM json_each(?))');
            expect(result.params).toEqual(['["a","b"]']);
        });

        it("matches nothing for an empty array", () => {
            const result = RealmQueryParser.parse("voided = false AND uuid IN $0", [[]]);
            expect(result.unsupported).toBe(false);
            expect(result.where).toBe('(t0."voided" = ? AND 1=0)');
            expect(result.params).toEqual([0]);
        });

        it("keeps its position among other parameters", () => {
            const result = RealmQueryParser.parse("name = $0 AND uuid IN $1", ["John", ["a"]]);
            expect(result.where).toBe('(t0."name" = ? AND t0."uuid" IN (SELECT value FROM json_each(?)))');
            expect(result.params).toEqual(["John", '["a"]']);
        });

        it("binds dates and entity instances in the array the same way as single parameters", () => {
            const date = new Date(2026, 9, 1);
            expect(RealmQueryParser.parse("scheduledDate IN $0", [[date]]).params).toEqual([`[${date.getTime()}]`]);
            expect(RealmQueryParser.parse("uuid IN $0", [[{uuid: "i1"}, {uuid: "i2"}]]).params).toEqual(['["i1","i2"]']);
        });

        it("matches empty fields when the array contains null", () => {
            const result = RealmQueryParser.parse("gender IN $0", [["g1", null]]);
            expect(result.where).toBe('(t0."gender" IN (SELECT value FROM json_each(?)) OR t0."gender" IS NULL)');
            expect(result.params).toEqual(['["g1"]']);
        });

        it("matches only empty fields when the array holds only null", () => {
            const result = RealmQueryParser.parse("gender IN $0", [[null]]);
            expect(result.where).toBe('t0."gender" IS NULL');
            expect(result.params).toEqual([]);
        });

        it("is not translated when the parameter is not an array", () => {
            expect(RealmQueryParser.parse("uuid IN $0", ["a"]).unsupported).toBe(true);
        });
    });

    describe("logical operators", () => {
        it("should parse AND", () => {
            const result = RealmQueryParser.parse("voided = false AND active = true");
            expect(result.where).toBe('(t0."voided" = ? AND t0."active" = ?)');
            expect(result.params).toEqual([0, 1]);
        });

        it("should parse OR", () => {
            const result = RealmQueryParser.parse('name = "a" OR name = "b"');
            expect(result.where).toBe('(t0."name" = ? OR t0."name" = ?)');
            expect(result.params).toEqual(["a", "b"]);
        });

        it("should parse NOT", () => {
            const result = RealmQueryParser.parse("NOT voided = true");
            expect(result.where).toBe('NOT (t0."voided" = ?)');
            expect(result.params).toEqual([1]);
        });

        it("should handle parentheses grouping", () => {
            const result = RealmQueryParser.parse('(name = "a" OR name = "b") AND voided = false');
            expect(result.where).toBe('((t0."name" = ? OR t0."name" = ?) AND t0."voided" = ?)');
            expect(result.params).toEqual(["a", "b", 0]);
        });

        it("should parse bare ! as NOT rather than dropping it", () => {
            const result = RealmQueryParser.parse("!(voided = true)");
            expect(result.where).toBe('NOT (t0."voided" = ?)');
            expect(result.params).toEqual([1]);
        });

        it("should parse ! applied to a compound group", () => {
            const result = RealmQueryParser.parse('!(name = "a" OR name = "b")');
            expect(result.where).toBe('NOT ((t0."name" = ? OR t0."name" = ?))');
            expect(result.params).toEqual(["a", "b"]);
        });
    });

    describe("string operators", () => {
        it("should parse CONTAINS", () => {
            const result = RealmQueryParser.parse('name CONTAINS "john"');
            expect(result.where).toBe('instr(t0."name", ?) > 0');
            expect(result.params).toEqual(["john"]);
        });

        it("should parse BEGINSWITH", () => {
            const result = RealmQueryParser.parse('name BEGINSWITH "Jo"');
            expect(result.where).toBe('t0."name" GLOB ?');
            expect(result.params).toEqual(["Jo*"]);
        });

        it("should parse ENDSWITH", () => {
            const result = RealmQueryParser.parse('name ENDSWITH "hn"');
            expect(result.where).toBe('t0."name" GLOB ?');
            expect(result.params).toEqual(["*hn"]);
        });

        it("should parse case-insensitive CONTAINS[c]", () => {
            const result = RealmQueryParser.parse('name CONTAINS[c] "john"');
            expect(result.where).toBe("LOWER(t0.\"name\") LIKE ? ESCAPE '\\'");
            expect(result.params).toEqual(["%john%"]);
        });

        it("escapes wildcards so CONTAINS[c], BEGINSWITH and ENDSWITH match them literally", () => {
            expect(RealmQueryParser.parse('name CONTAINS[c] "50%_a"').params).toEqual(["%50\\%\\_a%"]);
            expect(RealmQueryParser.parse('name BEGINSWITH[c] $0', ["A\\b"]).params).toEqual(["a\\\\b%"]);
            expect(RealmQueryParser.parse('name BEGINSWITH $0', ["a*b?[c"]).params).toEqual(["a[*]b[?][[]c*"]);
            expect(RealmQueryParser.parse('name ENDSWITH "_x"').params).toEqual(["*_x"]);
        });

        it("matches BEGINSWITH and ENDSWITH case-sensitively unless [c], as Realm does", () => {
            expect(RealmQueryParser.parse('name BEGINSWITH "Jo"').where).toBe('t0."name" GLOB ?');
            expect(RealmQueryParser.parse('name ENDSWITH[c] "HN"').where).toBe("LOWER(t0.\"name\") LIKE ? ESCAPE '\\'");
            expect(RealmQueryParser.parse('name ENDSWITH[c] "HN"').params).toEqual(["%hn"]);
        });

        it("matches a null text the way Realm does and keeps the other values in place", () => {
            const literal = RealmQueryParser.parse('uuid = $0 AND name BEGINSWITH null', ["u1"]);
            expect(literal.where).toBe('(t0."uuid" = ? AND 1)');
            expect(literal.params).toEqual(["u1"]);
            const parameter = RealmQueryParser.parse('uuid = $0 AND name LIKE $1', ["u1", null]);
            expect(parameter.where).toBe('(t0."uuid" = ? AND t0."name" IS NULL)');
            expect(parameter.params).toEqual(["u1"]);
        });

        it("folds the non-ASCII letters of a [c] text, which SQLite's LOWER leaves alone", () => {
            const result = RealmQueryParser.parse('name CONTAINS[c] "ÉlÉa ß"');
            expect(result.where).toBe("REPLACE(LOWER(t0.\"name\"), 'É', 'é') LIKE ? ESCAPE '\\'");
            expect(result.params).toEqual(["%éléa ß%"]);
            expect(RealmQueryParser.parse('name CONTAINS[c] "e"').where).toBe("LOWER(t0.\"name\") LIKE ? ESCAPE '\\'");
            expect(RealmQueryParser.parse('name CONTAINS "É"').where).toBe('instr(t0."name", ?) > 0');
        });

        it("should parse LIKE with Realm wildcards", () => {
            const result = RealmQueryParser.parse('name LIKE "*test[1]?"');
            expect(result.where).toBe('t0."name" GLOB ?');
            expect(result.params[0]).toBe('*test[[]1]?');
            const ci = RealmQueryParser.parse('name LIKE[c] "*Te_st?"');
            expect(ci.where).toContain("LIKE ? ESCAPE");
            expect(ci.params[0]).toBe('%te\\_st_');
        });
    });

    describe("dot-notation (JOINs)", () => {
        const schemaMap = new Map();
        schemaMap.set("Individual", {
            name: "Individual",
            primaryKey: "uuid",
            properties: {
                uuid: "string",
                subjectType: {type: "object", objectType: "SubjectType"},
                lowestAddressLevel: {type: "object", objectType: "AddressLevel"},
            }
        });
        schemaMap.set("SubjectType", {
            name: "SubjectType",
            primaryKey: "uuid",
            properties: {
                uuid: "string",
                name: "string",
            }
        });
        schemaMap.set("Encounter", {
            name: "Encounter",
            primaryKey: "uuid",
            properties: {
                uuid: "string",
                individual: {type: "object", objectType: "Individual"},
            }
        });

        it("should generate JOIN for single dot-path", () => {
            const result = RealmQueryParser.parse(
                'subjectType.name = $0',
                ["Person"],
                "Individual",
                schemaMap
            );
            expect(result.unsupported).toBe(false);
            expect(result.joins.length).toBe(1);
            expect(result.joins[0].table).toBe("subject_type");
            expect(result.where).toContain('t1."name" = ?');
            expect(result.params).toEqual(["Person"]);
        });

        it("single dot-path ending in .uuid still JOINs rather than reading the FK column", () => {
            // Reading t0."subject_type_uuid" instead would be the same value only while no FK
            // dangles. The LEFT JOIN reads NULL for an orphaned row, which is what Realm gives
            // for a link to an absent object; the FK column would read the orphaned uuid.
            const result = RealmQueryParser.parse(
                'subjectType.uuid = $0',
                ["st-uuid"],
                "Individual",
                schemaMap
            );
            expect(result.unsupported).toBe(false);
            expect(result.joins.length).toBe(1);
            expect(result.where).toContain('t1."uuid" = ?');
            expect(result.params).toEqual(["st-uuid"]);
        });

        it("should generate chained JOINs for multi-level dot-path", () => {
            const result = RealmQueryParser.parse(
                'individual.subjectType.name = $0',
                ["Person"],
                "Encounter",
                schemaMap
            );
            expect(result.unsupported).toBe(false);
            expect(result.joins.length).toBe(2);
            expect(result.where).toContain('t2."name" = ?');
        });

        it("multi-level dot-path ending in .uuid JOINs all the way to the last link", () => {
            const result = RealmQueryParser.parse(
                'individual.subjectType.uuid = $0',
                ["st-uuid"],
                "Encounter",
                schemaMap
            );
            expect(result.unsupported).toBe(false);
            expect(result.joins.length).toBe(2);
            expect(result.where).toContain('t2."uuid" = ?');
        });

        it("should use aliasOffset to avoid collisions with existing JOINs from prior filtered() calls", () => {
            // Simulates chained .filtered() calls on GroupPrivileges:
            //   .filtered("group.name = $0", "g1")     → joins groups AS t1
            //   .filtered("privilege.name = $0", "x")  → should join privilege AS t2 (not t1 again)
            const groupPrivSchema = new Map();
            groupPrivSchema.set("GroupPrivileges", {
                name: "GroupPrivileges",
                primaryKey: "uuid",
                properties: {
                    uuid: "string",
                    group: {type: "object", objectType: "Groups"},
                    privilege: {type: "object", objectType: "Privilege"},
                    allow: {type: "bool", default: false},
                }
            });
            groupPrivSchema.set("Groups", {
                name: "Groups",
                primaryKey: "uuid",
                properties: {uuid: "string", name: "string"}
            });
            groupPrivSchema.set("Privilege", {
                name: "Privilege",
                primaryKey: "uuid",
                properties: {uuid: "string", name: "string", entityType: "string"}
            });

            // First filtered() call — aliasOffset=0
            const first = RealmQueryParser.parse(
                "group.name = $0",
                ["g1-name"],
                "GroupPrivileges",
                groupPrivSchema,
                0
            );
            expect(first.joins.length).toBe(1);
            expect(first.joins[0].alias).toBe("t1");
            expect(first.joins[0].table).toBe("groups");

            // Second filtered() call — aliasOffset=1 (one existing JOIN)
            const second = RealmQueryParser.parse(
                "privilege.name = $0 AND privilege.entityType = $1",
                ["Register subject", "Subject"],
                "GroupPrivileges",
                groupPrivSchema,
                1
            );
            expect(second.joins.length).toBe(1);
            expect(second.joins[0].alias).toBe("t2");
            expect(second.joins[0].table).toBe("privilege");
            expect(second.where).toContain('t2."name"');
            expect(second.where).toContain('t2."entity_type"');
        });
    });

    describe("TRUEPREDICATE sort/Distinct → SQL window", () => {
        const schemaMap = new Map();
        schemaMap.set("Encounter", {
            name: "Encounter", primaryKey: "uuid",
            properties: {
                uuid: "string",
                encounterDateTime: "date",
                programEnrolment: {type: "object", objectType: "ProgramEnrolment"},
            }
        });
        schemaMap.set("ProgramEnrolment", {
            name: "ProgramEnrolment", primaryKey: "uuid",
            properties: {
                uuid: "string",
                enrolmentDateTime: "date",
                individual: {type: "object", objectType: "Individual"},
            }
        });
        schemaMap.set("Individual", {
            name: "Individual", primaryKey: "uuid",
            properties: {uuid: "string"}
        });

        it("sort only (no distinct) → orderBy, no distinct descriptor", () => {
            const r = RealmQueryParser.parse(
                "TRUEPREDICATE sort(encounterDateTime desc)", [], "Encounter", schemaMap);
            expect(r.unsupported).toBe(false);
            expect(r.distinct).toBeFalsy();
            expect(r.orderByTerms).toEqual([{expr: 't0."encounter_date_time"', dir: "DESC"}]);
            expect(r.joins.length).toBe(0);
        });

        it("multi-key dot-path sort + distinct → window descriptor with JOINs", () => {
            const r = RealmQueryParser.parse(
                "TRUEPREDICATE sort(programEnrolment.individual.uuid asc , encounterDateTime desc) Distinct(programEnrolment.individual.uuid)",
                [], "Encounter", schemaMap);
            expect(r.unsupported).toBe(false);
            // two JOINs: Encounter→ProgramEnrolment (t1), ProgramEnrolment→Individual (t2)
            expect(r.joins.length).toBe(2);
            const expectedTerms = [
                {expr: 't2."uuid"', dir: "ASC"},
                {expr: 't0."encounter_date_time"', dir: "DESC"},
            ];
            expect(r.orderByTerms).toEqual(expectedTerms);
            expect(r.distinct.columns).toEqual(['t2."uuid"']);
            expect(r.distinct.orderByTerms).toEqual(expectedTerms);
        });

        it("bare Distinct (no sort) → distinct descriptor, orderBy null", () => {
            const r = RealmQueryParser.parse(
                "TRUEPREDICATE DISTINCT(entityName)", [], "EntitySyncStatus", new Map());
            expect(r.unsupported).toBe(false);
            expect(r.distinct.columns).toEqual(['t0."entity_name"']);
            expect(r.distinct.orderByTerms).toBeNull();
            expect(r.orderByTerms).toBeNull();
        });

        it("inline sort + distinct on different keys (CommentService shape)", () => {
            const cm = new Map();
            cm.set("Comment", {
                name: "Comment", primaryKey: "uuid",
                properties: {
                    uuid: "string", createdDateTime: "date",
                    commentThread: {type: "object", objectType: "CommentThread"},
                }
            });
            cm.set("CommentThread", {name: "CommentThread", primaryKey: "uuid", properties: {uuid: "string"}});
            const r = RealmQueryParser.parse(
                "TRUEPREDICATE sort(createdDateTime asc) Distinct(commentThread.uuid)", [], "Comment", cm);
            expect(r.unsupported).toBe(false);
            expect(r.distinct.orderByTerms).toEqual([{expr: 't0."created_date_time"', dir: "ASC"}]);
            expect(r.distinct.columns).toEqual(['t1."uuid"']);
        });

        it("non-grammar TRUEPREDICATE (leftover tokens) stays unsupported", () => {
            const r = RealmQueryParser.parse("TRUEPREDICATE AND voided = false", [], "Encounter", schemaMap);
            // Leftover "AND voided = false" after TRUEPREDICATE isn't the sort/distinct
            // grammar, so _tryTranslateTruePredicate returns null and the query falls
            // through to the pre-existing JS-fallback/partial-parse path — it never
            // produces the recognized sort/distinct descriptor.
            expect(r.unsupported === true || r.partialParse === true).toBe(true);
            expect(r.distinct).toBeFalsy();
        });

        it("malformed sort key degrades to JS fallback instead of throwing", () => {
            // "name asc desc" is rejected by Realm itself; "ascending" is not, and translates.
            expect(() => RealmQueryParser.parse("TRUEPREDICATE sort(name asc desc) Distinct(uuid)", [], "X", new Map())).not.toThrow();
            const r = RealmQueryParser.parse("TRUEPREDICATE sort(name asc desc) Distinct(uuid)", [], "X", new Map());
            expect(r.distinct).toBeFalsy();
        });

        it("translates the long spelling of the sort direction, as Realm accepts it", () => {
            const r = RealmQueryParser.parse("TRUEPREDICATE sort(name ascending, level descending)", [], "X", new Map());
            expect(r.unsupported).toBeFalsy();
            expect(r.orderByTerms.map(t => t.dir)).toEqual(["ASC", "DESC"]);
        });

        it("reversed Distinct(...) sort(...) is not translated (stays on fallback)", () => {
            const r = RealmQueryParser.parse("TRUEPREDICATE Distinct(entityName) sort(createdDateTime asc)", [], "X", new Map());
            expect(r.distinct).toBeFalsy();
            expect(r.orderByTerms).toBeFalsy();
        });

        it("a repeated descriptor stays on fallback rather than applying the first and dropping the rest", () => {
            for (const q of [
                "TRUEPREDICATE sort(name asc) sort(level desc)",
                "TRUEPREDICATE Distinct(uuid) Distinct(entityName)",
            ]) {
                const r = RealmQueryParser.parse(q, [], "X", new Map());
                expect(r.distinct).toBeFalsy();
                expect(r.orderByTerms).toBeFalsy();
            }
        });
    });

    describe("object-link properties resolve to FK columns", () => {
        const schemaMap = new Map();
        schemaMap.set("IdentifierAssignment", {
            name: "IdentifierAssignment",
            primaryKey: "uuid",
            properties: {
                uuid: "string",
                identifierSource: {type: "object", objectType: "IdentifierSource"},
                identifier: "string",
                individual: {type: "object", objectType: "Individual", optional: true},
                programEnrolment: {type: "object", objectType: "ProgramEnrolment", optional: true},
                voided: {type: "bool", default: false},
                used: {type: "bool", default: false},
            }
        });
        schemaMap.set("IdentifierSource", {
            name: "IdentifierSource",
            primaryKey: "uuid",
            properties: {uuid: "string", name: "string"}
        });

        it("should resolve object property = null to the _uuid FK column", () => {
            const result = RealmQueryParser.parse(
                'voided = false AND individual = null AND programEnrolment = null and used = false',
                [],
                "IdentifierAssignment",
                schemaMap
            );
            expect(result.unsupported).toBe(false);
            expect(result.where).toContain('t0."individual_uuid" IS NULL');
            expect(result.where).toContain('t0."program_enrolment_uuid" IS NULL');
        });

        it("should resolve object property at the end of a dot-path to the FK column", () => {
            const result = RealmQueryParser.parse(
                'identifierSource.uuid = $0 AND programEnrolment != null',
                ["is-uuid"],
                "IdentifierAssignment",
                schemaMap
            );
            expect(result.unsupported).toBe(false);
            expect(result.where).toContain('t0."program_enrolment_uuid" IS NOT NULL');
        });

        it("should leave scalar properties untouched without a schema", () => {
            const result = RealmQueryParser.parse("programEnrolment = null");
            expect(result.where).toBe('t0."program_enrolment" IS NULL');
        });

        it("should bind an entity instance parameter as its uuid", () => {
            const subjectType = {uuid: "st-uuid", name: "Household"};
            const result = RealmQueryParser.parse(
                "individual = $0", [subjectType], "IdentifierAssignment", schemaMap);
            expect(result.where).toBe('t0."individual_uuid" = ?');
            expect(result.params).toEqual(["st-uuid"]);
        });

        it("should bind entity instances inside IN as uuids", () => {
            const result = RealmQueryParser.parse(
                "individual IN {$0, $1}",
                [{uuid: "i1"}, {uuid: "i2"}],
                "IdentifierAssignment",
                schemaMap
            );
            expect(result.where).toBe('t0."individual_uuid" IN (?, ?)');
            expect(result.params).toEqual(["i1", "i2"]);
        });
    });

    describe("camelCase to snake_case", () => {
        it("should convert simple camelCase", () => {
            const result = RealmQueryParser.parse("encounterDateTime = null");
            expect(result.where).toBe('t0."encounter_date_time" IS NULL');
        });

        it("should convert multi-word camelCase", () => {
            const result = RealmQueryParser.parse("latestEntityApprovalStatus = null");
            expect(result.where).toBe('t0."latest_entity_approval_status" IS NULL');
        });
    });

    describe("unsupported queries", () => {
        it("should flag SUBQUERY as unsupported", () => {
            const result = RealmQueryParser.parse(
                'SUBQUERY(encounters, $encounter, $encounter.voided == false).@count > 0'
            );
            expect(result.unsupported).toBe(true);
        });

        it("should translate TRUEPREDICATE DISTINCT to a distinct descriptor", () => {
            const result = RealmQueryParser.parse(
                'TRUEPREDICATE DISTINCT(observationsTypeEntityUUID)'
            );
            expect(result.unsupported).toBe(false);
            expect(result.distinct.columns).toEqual(['t0."observations_type_entity_uuid"']);
        });

        it("should flag @links as unsupported", () => {
            const result = RealmQueryParser.parse(
                '@links.Individual.encounters.@count > 0'
            );
            expect(result.unsupported).toBe(true);
        });

        it("should flag @count as unsupported", () => {
            const result = RealmQueryParser.parse(
                'encounters.@count > 0'
            );
            expect(result.unsupported).toBe(true);
        });
    });

    describe("buildSelect", () => {
        it("should build a complete SELECT statement", () => {
            const parseResult = RealmQueryParser.parse("voided = false AND uuid = $0", ["test-uuid"]);
            const {sql, params} = RealmQueryParser.buildSelect("individual", parseResult);

            expect(sql).toContain("SELECT t0.* FROM individual AS t0");
            expect(sql).toContain("WHERE");
            expect(params).toEqual([0, "test-uuid"]);
        });

        it("should include JOINs in SELECT", () => {
            const schemaMap = new Map();
            schemaMap.set("Encounter", {
                name: "Encounter",
                primaryKey: "uuid",
                properties: {
                    uuid: "string",
                    individual: {type: "object", objectType: "Individual"},
                }
            });
            schemaMap.set("Individual", {
                name: "Individual",
                primaryKey: "uuid",
                properties: {uuid: "string", name: "string"}
            });

            const parseResult = RealmQueryParser.parse(
                'individual.name = $0',
                ["ind-name"],
                "Encounter",
                schemaMap
            );
            const {sql} = RealmQueryParser.buildSelect("encounter", parseResult);

            expect(sql).toContain("LEFT JOIN individual AS t1");
        });

        it("should add ORDER BY and LIMIT", () => {
            const parseResult = RealmQueryParser.parse("voided = false");
            const {sql} = RealmQueryParser.buildSelect(
                "individual",
                parseResult,
                "t0.name ASC",
                10,
                20
            );

            expect(sql).toContain("ORDER BY t0.name ASC");
            expect(sql).toContain("LIMIT 10");
            expect(sql).toContain("OFFSET 20");
        });
    });

    describe("limit extraction", () => {
        it("should extract limit(N) and return it separately from the parsed query", () => {
            const result = RealmQueryParser.parse("hasMigrated = false limit(1)");
            expect(result.unsupported).toBe(false);
            expect(result.where).toContain('"has_migrated"');
            expect(result.limit).toBe(1);
        });

        it("should return limit for standalone limit(N) with no other filter", () => {
            const result = RealmQueryParser.parse("limit(5)");
            expect(result.unsupported).toBe(false);
            expect(result.where).toBe("1=1");
            expect(result.limit).toBe(5);
        });

        it("should return limit alongside unsupported query", () => {
            const result = RealmQueryParser.parse(
                'SUBQUERY(observations, $obs, $obs.concept.uuid = "c1").@count > 0 limit(5)'
            );
            expect(result.unsupported).toBe(true);
            expect(result.limit).toBe(5);
        });

        it("should return null limit when no limit(N) is present", () => {
            const result = RealmQueryParser.parse("voided = false");
            expect(result.limit).toBeNull();
        });

        it("should handle limit with surrounding whitespace", () => {
            const result = RealmQueryParser.parse("voided = false limit( 10 )");
            expect(result.unsupported).toBe(false);
            expect(result.limit).toBe(10);
        });

        it("should strip trailing AND left by limit removal", () => {
            // "voided = false AND limit(1)" → after stripping → "voided = false AND" → strip trailing AND
            const result = RealmQueryParser.parse("voided = false AND limit(1)");
            expect(result.unsupported).toBe(false);
            expect(result.where).toContain('"voided"');
            expect(result.limit).toBe(1);
        });
    });

    describe("edge cases", () => {
        it("should handle empty query", () => {
            const result = RealmQueryParser.parse("");
            expect(result.where).toBe("1=1");
            expect(result.params).toEqual([]);
        });

        it("should handle null query", () => {
            const result = RealmQueryParser.parse(null);
            expect(result.where).toBe("1=1");
        });

        it("should handle escaped quotes in strings", () => {
            const result = RealmQueryParser.parse(`name = "it's"`);
            expect(result.params).toEqual(["it's"]);
        });

        it("should handle multiple ANDs", () => {
            const result = RealmQueryParser.parse("a = 1 AND b = 2 AND c = 3");
            expect(result.params).toEqual([1, 2, 3]);
            expect(result.unsupported).toBe(false);
        });

        it("should handle complex OR-AND combination from real queries", () => {
            const result = RealmQueryParser.parse(
                'uuid = "abc" OR uuid = "def" OR uuid = "ghi"'
            );
            expect(result.params).toEqual(["abc", "def", "ghi"]);
            expect(result.unsupported).toBe(false);
        });

        it("should handle && as AND operator (Realm compatibility)", () => {
            const result = RealmQueryParser.parse("entityName = 'Individual' && entityTypeUuid = 'abc-123'");
            expect(result.unsupported).toBe(false);
            expect(result.where).toBe('(t0."entity_name" = ? AND t0."entity_type_uuid" = ?)');
            expect(result.params).toEqual(["Individual", "abc-123"]);
        });

        it("should handle || as OR operator (Realm compatibility)", () => {
            const result = RealmQueryParser.parse("uuid = 'a' || uuid = 'b'");
            expect(result.unsupported).toBe(false);
            expect(result.where).toBe('(t0."uuid" = ? OR t0."uuid" = ?)');
            expect(result.params).toEqual(["a", "b"]);
        });

        it("should handle mixed && and || with parentheses", () => {
            const result = RealmQueryParser.parse("entityName = 'Individual' && ( entityTypeUuid = '' || entityTypeUuid = 'abc')");
            expect(result.unsupported).toBe(false);
            expect(result.where).toBe('(t0."entity_name" = ? AND (t0."entity_type_uuid" = ? OR t0."entity_type_uuid" = ?))');
            expect(result.params).toEqual(["Individual", "", "abc"]);
        });

        it("should handle && in real resetSync query pattern", () => {
            const result = RealmQueryParser.parse("entityName = 'Individual' && ( entityTypeUuid = '' OR entityTypeUuid = 'uuid1' OR entityTypeUuid = 'uuid2')");
            expect(result.unsupported).toBe(false);
            expect(result.params).toEqual(["Individual", "", "uuid1", "uuid2"]);
        });
    });

    describe("SUBQUERY referenced-list conditions (OR / numeric / guard)", () => {
        const schemaMap = new Map();
        schemaMap.set("Individual", {name: "Individual", primaryKey: "uuid", properties: {
            uuid: "string", voided: "bool",
            enrolments: {type: "list", objectType: "ProgramEnrolment"},
        }});
        schemaMap.set("ProgramEnrolment", {name: "ProgramEnrolment", primaryKey: "uuid", properties: {
            uuid: "string", voided: "bool", programExitDateTime: "date",
            individual: {type: "object", objectType: "Individual"},
            program: {type: "object", objectType: "Program"},
        }});
        schemaMap.set("Program", {name: "Program", primaryKey: "uuid", properties: {uuid: "string", name: "string"}});

        it("conditions AFTER a leading SUBQUERY are translated, not dropped", () => {
            const r = RealmQueryParser.parse(
                "SUBQUERY(enrolments, $e, $e.program.name = 'Child' and $e.voided = false).@count > 0 and voided = false",
                [], "Individual", schemaMap);
            expect(r.unsupported).toBe(false);
            expect(r.where).toContain('t0."uuid" IN (SELECT "individual_uuid" FROM program_enrolment');
            expect(r.where).toMatch(/t0\."voided" = \?/);   // the trailing clause survives
        });

        it("translates IN with an array parameter inside a SUBQUERY", () => {
            const r = RealmQueryParser.parse(
                "SUBQUERY(enrolments, $e, $e.voided = false AND $e.uuid IN $0).@count > 0",
                [["e1", "e2"]], "Individual", schemaMap);
            expect(r.unsupported).toBe(false);
            expect(r.where).toContain('"uuid" IN (SELECT value FROM json_each(?))');
            expect(r.params).toContain('["e1","e2"]');
        });

        it("a SUBQUERY with a single bare-column condition keeps its trailing clause", () => {
            const r = RealmQueryParser.parse(
                "SUBQUERY(enrolments, $e, $e.voided = false).@count > 0 and voided = false",
                [], "Individual", schemaMap);
            expect(r.unsupported).toBe(false);
            expect(r.where).toMatch(/t0\."voided" = \?/);
        });

        // Both spellings must translate; several production cards use uppercase AND.
        it("uppercase 'AND' after the SUBQUERY count comparison also survives", () => {
            const r = RealmQueryParser.parse(
                "SUBQUERY(enrolments, $e, $e.program.name = 'Child' and $e.voided = false).@count > 0 AND voided = false",
                [], "Individual", schemaMap);
            expect(r.unsupported).toBe(false);
            expect(r.where).toContain('t0."uuid" IN (SELECT "individual_uuid" FROM program_enrolment');
            expect(r.where).toMatch(/t0\."voided" = \?/);
        });

        it("'&&' after the SUBQUERY count comparison also survives", () => {
            const r = RealmQueryParser.parse(
                "SUBQUERY(enrolments, $e, $e.voided = false).@count > 0 && voided = false",
                [], "Individual", schemaMap);
            expect(r.unsupported).toBe(false);
            expect(r.where).toMatch(/t0\."voided" = \?/);
        });

        it("OR inside conditions → parenthesized OR in the IN-subquery", () => {
            const r = RealmQueryParser.parse(
                "SUBQUERY(enrolments, $e, $e.program.name = 'Child' OR $e.voided = false).@count > 0",
                [], "Individual", schemaMap);
            expect(r.unsupported).toBe(false);
            expect(r.where).toContain('t0."uuid" IN (SELECT "individual_uuid" FROM program_enrolment WHERE (');
            expect(r.where).toContain(' OR ');
            expect(r.where).toContain('"program_uuid"'); // FK-ref leaf
        });

        it("unqualified identifier binds to the child (voided → enrolment.voided)", () => {
            const r = RealmQueryParser.parse(
                "SUBQUERY(enrolments, $e, $e.program.name = 'Child' and voided = false).@count > 0",
                [], "Individual", schemaMap);
            expect(r.unsupported).toBe(false);
            expect(r.where).toMatch(/"voided" = \?/); // bare child column, no alias
            expect(r.where).not.toContain("t1.");
        });

        it("unknown unqualified child property → stays on JS fallback", () => {
            const r = RealmQueryParser.parse(
                "SUBQUERY(enrolments, $e, nonExistentField = false).@count > 0",
                [], "Individual", schemaMap);
            expect(r.unsupported).toBe(true);
        });

        it("numeric FK-ref value is accepted", () => {
            // program.someNumber = 3 style — numeric RHS on an FK dot-ref
            const r = RealmQueryParser.parse(
                "SUBQUERY(enrolments, $e, $e.program.name = 'Child' and $e.programExitDateTime = null).@count > 0",
                [], "Individual", schemaMap);
            expect(r.unsupported).toBe(false);
            expect(r.where).toMatch(/"program_exit_date_time" IS NULL/);
        });

        it("a link's .uuid inside a SUBQUERY leaf stays on JS fallback", () => {
            // `= null` isn't in the FK dot-ref regex's literal alternation (quoted | $N | number),
            // so this leaf falls to the scalar/AST path, resolves the dot-path through a JOIN, and
            // trips the "JOIN can't live in a bare subquery" guard.
            const r = RealmQueryParser.parse(
                "SUBQUERY(enrolments, $e, $e.program.uuid = null).@count > 0",
                [], "Individual", schemaMap);
            expect(r.unsupported).toBe(true);
        });

        it("guard also fires for unknown field inside && / || / NOT compounds", () => {
            for (const q of [
                "SUBQUERY(enrolments, $e, nonExistentField = false && voided = true).@count > 0",
                "SUBQUERY(enrolments, $e, nonExistentField = false || voided = true).@count > 0",
                "SUBQUERY(enrolments, $e, NOT (nonExistentField = false)).@count > 0",
            ]) {
                const r = RealmQueryParser.parse(q, [], "Individual", schemaMap);
                expect(r.unsupported).toBe(true);
            }
        });

        const obsSchemaMap = () => {
            const sm = new Map(schemaMap);
            sm.set("Individual", {name: "Individual", primaryKey: "uuid", properties: {
                uuid: "string", voided: "bool",
                observations: {type: "list", objectType: "Observation"},
            }});
            sm.set("Observation", {name: "Observation", primaryKey: undefined, properties: {}});
            return sm;
        };

        it("a comma inside a quoted value does not truncate the SUBQUERY conditions", () => {
            const r = RealmQueryParser.parse(
                "SUBQUERY(observations, $o, $o.valueJSON contains 'Fever, cough').@count > 0",
                [], "Individual", obsSchemaMap());
            expect(r.unsupported).toBe(false);
            expect(r.params).toEqual(["Fever, cough"]);
        });

        it("an ' and ' inside a quoted value does not split the condition", () => {
            const r = RealmQueryParser.parse(
                "SUBQUERY(observations, $o, $o.valueJSON contains 'Diarrhoea and Vomiting' and $o.concept.uuid = 'c1').@count > 0",
                [], "Individual", obsSchemaMap());
            expect(r.unsupported).toBe(false);
            expect(r.params).toEqual(["Diarrhoea and Vomiting", "c1"]);
        });

        it("binds a boolean $N on an FK dot-ref as 1/0", () => {
            const sm = new Map(schemaMap);
            sm.set("Program", {name: "Program", primaryKey: "uuid", properties: {
                uuid: "string", name: "string", active: "bool"}});
            const r = RealmQueryParser.parse(
                "SUBQUERY(enrolments, $e, $e.program.active = $0).@count > 0",
                [true], "Individual", sm);
            expect(r.unsupported).toBe(false);
            expect(r.params).toEqual([1]);
        });

        it("an ' or ' inside a quoted value does not split the condition", () => {
            const r = RealmQueryParser.parse(
                "SUBQUERY(observations, $o, $o.valueJSON contains 'Fever or Chills').@count > 0",
                [], "Individual", obsSchemaMap());
            expect(r.unsupported).toBe(false);
            expect(r.params).toEqual(["Fever or Chills"]);
        });

        it("matches a SUBQUERY contains case-sensitively unless [c], and reads valueJSON whatever its case", () => {
            const plain = RealmQueryParser.parse(
                "SUBQUERY(observations, $o, $o.valuejson contains 'Ab').@count > 0", [], "Individual", obsSchemaMap());
            expect(plain.where).toContain("instr(json_extract(jobs.value, '$.valueJSON'), ?) > 0");
            expect(plain.params).toEqual(["Ab"]);
            const ci = RealmQueryParser.parse(
                "SUBQUERY(observations, $o, $o.valueJSON CONTAINS[c] '5%_').@count > 0", [], "Individual", obsSchemaMap());
            expect(ci.where).toContain("json_extract(jobs.value, '$.valueJSON') LIKE ? ESCAPE '\\'");
            expect(ci.params).toEqual(["%5\\%\\_%"]);
        });

        it("B: nested SUBQUERY on an embedded list → json_each EXISTS inside the IN-subquery", () => {
            const sm = new Map(schemaMap);
            sm.set("ProgramEnrolment", {name: "ProgramEnrolment", primaryKey: "uuid", properties: {
                uuid: "string", voided: "bool",
                individual: {type: "object", objectType: "Individual"},
                program: {type: "object", objectType: "Program"},
                programExitObservations: {type: "list", objectType: "Observation"},
            }});
            sm.set("Observation", {name: "Observation", primaryKey: undefined, properties: {}}); // embedded
            const r = RealmQueryParser.parse(
                "SUBQUERY(enrolments, $e, $e.program.name = 'Child' and SUBQUERY($e.programExitObservations, $o, $o.concept.uuid = 'c1').@count > 0).@count > 0",
                [], "Individual", sm);
            expect(r.unsupported).toBe(false);
            expect(r.where).toContain('EXISTS (SELECT 1 FROM json_each("program_exit_observations") AS jobs');
            expect(r.where).toContain("json_extract(jobs.value, '$.concept.uuid') = ?");
            expect(r.where).not.toContain('t0."program_exit_observations"'); // bare, not t0-scoped
        });

        it("C: list→list path (enrolments.encounters) → nested IN", () => {
            const sm = new Map(schemaMap);
            sm.set("ProgramEnrolment", {name: "ProgramEnrolment", primaryKey: "uuid", properties: {
                uuid: "string", individual: {type: "object", objectType: "Individual"},
                encounters: {type: "list", objectType: "ProgramEncounter"},
            }});
            sm.set("ProgramEncounter", {name: "ProgramEncounter", primaryKey: "uuid", properties: {
                uuid: "string", encounterDateTime: "date",
                programEnrolment: {type: "object", objectType: "ProgramEnrolment"},
            }});
            const r = RealmQueryParser.parse(
                "SUBQUERY(enrolments.encounters, $enc, $enc.encounterDateTime = null).@count > 0",
                [], "Individual", sm);
            expect(r.unsupported).toBe(false);
            expect(r.where).toBe(
                't0."uuid" IN (SELECT "individual_uuid" FROM program_enrolment WHERE "uuid" IN ' +
                '(SELECT "program_enrolment_uuid" FROM program_encounter WHERE "encounter_date_time" IS NULL))');
        });

        it("C: multi-hop @count comparison (>= 2) stays on JS fallback (not miscorrelated SQL)", () => {
            const sm = new Map();
            sm.set("Individual", {name: "Individual", primaryKey: "uuid", properties: {
                uuid: "string", enrolments: {type: "list", objectType: "ProgramEnrolment"}}});
            sm.set("ProgramEnrolment", {name: "ProgramEnrolment", primaryKey: "uuid", properties: {
                uuid: "string", individual: {type: "object", objectType: "Individual"},
                encounters: {type: "list", objectType: "ProgramEncounter"}}});
            sm.set("ProgramEncounter", {name: "ProgramEncounter", primaryKey: "uuid", properties: {
                uuid: "string", encounterDateTime: "date",
                programEnrolment: {type: "object", objectType: "ProgramEnrolment"}}});
            const r = RealmQueryParser.parse(
                "SUBQUERY(enrolments.encounters, $enc, $enc.encounterDateTime = null).@count >= 2",
                [], "Individual", sm);
            expect(r.unsupported).toBe(true); // falls back, not miscorrelated SQL
        });

        it("C: object→list path (programEnrolment.encounters) with @count == 0 → correlated NOT EXISTS", () => {
            const sm = new Map();
            sm.set("ProgramEncounter", {name: "ProgramEncounter", primaryKey: "uuid", properties: {
                uuid: "string", encounterDateTime: "date",
                programEnrolment: {type: "object", objectType: "ProgramEnrolment"},
            }});
            sm.set("ProgramEnrolment", {name: "ProgramEnrolment", primaryKey: "uuid", properties: {
                uuid: "string", encounters: {type: "list", objectType: "ProgramEncounter"},
            }});
            const r = RealmQueryParser.parse(
                "SUBQUERY(programEnrolment.encounters, $enc, $enc.encounterDateTime != null).@count == 0",
                [], "ProgramEncounter", sm);
            expect(r.unsupported).toBe(false);
            expect(r.where).toContain('NOT EXISTS (SELECT 1 FROM program_enrolment WHERE "uuid" = t0."program_enrolment_uuid" AND "uuid" IN (SELECT "program_enrolment_uuid" FROM program_encounter WHERE "encounter_date_time" IS NOT NULL))');
            expect(r.where).not.toContain("NOT IN"); // NOT IN is UNKNOWN against a NULL FK
        });

        it("splits AND/OR across newlines (real rule formatting) — nested embedded still translates", () => {
            const sm = new Map();
            sm.set("Individual", {name: "Individual", primaryKey: "uuid", properties: {
                uuid: "string", encounters: {type: "list", objectType: "Encounter"}}});
            sm.set("Encounter", {name: "Encounter", primaryKey: "uuid", properties: {
                uuid: "string", name: "string", individual: {type: "object", objectType: "Individual"},
                observations: {type: "list", objectType: "Observation"}}});
            const q = 'SUBQUERY(encounters, $e,\n  $e.name == "Delivery" and\n  SUBQUERY(observations, $o, $o.concept.uuid == "x").@count > 0\n).@count > 0';
            const r = RealmQueryParser.parse(q, [], "Individual", sm);
            expect(r.unsupported).toBe(false);
            expect(r.where).toContain('json_each("observations")');
        });

        it("nested object-hop list-path does not leak the outer t0 alias", () => {
            const sm = new Map();
            sm.set("A", {name: "A", primaryKey: "uuid", properties: {
                uuid: "string", bs: {type: "list", objectType: "B"}}});
            sm.set("B", {name: "B", primaryKey: "uuid", properties: {
                uuid: "string", a: {type: "object", objectType: "A"},
                c: {type: "object", objectType: "C"}}});
            sm.set("C", {name: "C", primaryKey: "uuid", properties: {
                uuid: "string", ds: {type: "list", objectType: "D"}}});
            sm.set("D", {name: "D", primaryKey: "uuid", properties: {
                uuid: "string", x: "date", c: {type: "object", objectType: "C"}}});
            const q = "SUBQUERY(bs, $b, SUBQUERY($b.c.ds, $d, $d.x = null).@count > 0).@count > 0";
            const r = RealmQueryParser.parse(q, [], "A", sm);
            expect(r.unsupported).toBe(false);
            // The nested subquery's inner condition must reference the bare child FK, not t0.
            const innerIn = r.where.slice(r.where.indexOf("IN (") + 4);
            expect(innerIn).not.toContain("t0.");
        });

        describe("nesting depth cap", () => {
            // Chain of referenced lists deep enough to exceed the cap: A→B→C→D→E→F.
            const deepSchemaMap = () => {
                const sm = new Map();
                const link = (name, childProp, childType, parentProp, parentType) => {
                    const props = {uuid: "string", name: "string"};
                    if (childProp) props[childProp] = {type: "list", objectType: childType};
                    if (parentProp) props[parentProp] = {type: "object", objectType: parentType};
                    sm.set(name, {name, primaryKey: "uuid", properties: props});
                };
                link("A", "bs", "B", null, null);
                link("B", "cs", "C", "a", "A");
                link("C", "ds", "D", "b", "B");
                link("D", "es", "E", "c", "C");
                link("E", "fs", "F", "d", "D");
                link("F", null, null, "e", "E");
                return sm;
            };

            it("translates a nest within the depth cap", () => {
                const q = "SUBQUERY(bs, $b, SUBQUERY($b.cs, $c, SUBQUERY($c.ds, $d, $d.name = 'x').@count > 0).@count > 0).@count > 0";
                const r = RealmQueryParser.parse(q, [], "A", deepSchemaMap());
                expect(r.unsupported).toBe(false);
            });

            it("stays on JS fallback once nesting exceeds the depth cap", () => {
                const q = "SUBQUERY(bs, $b, SUBQUERY($b.cs, $c, SUBQUERY($c.ds, $d, SUBQUERY($d.es, $e, SUBQUERY($e.fs, $f, $f.name = 'x').@count > 0).@count > 0).@count > 0).@count > 0).@count > 0";
                const r = RealmQueryParser.parse(q, [], "A", deepSchemaMap());
                expect(r.unsupported).toBe(true);
            });
        });
    });

    describe("a TRUEPREDICATE translation that throws", () => {
        const ErrorUtil = require("../../../src/framework/errorHandling/ErrorUtil").default;
        let logError;

        beforeEach(() => {
            ErrorUtil.notifyBugsnag.mockClear();
            logError = jest.spyOn(General, "logError").mockImplementation(() => {});
        });

        afterEach(() => {
            jest.restoreAllMocks();
        });

        it("reports the query with the original stack, once per query, and still falls back", () => {
            const boom = new Error("boom");
            jest.spyOn(RealmQueryParser, "_tryTranslateTruePredicate").mockImplementation(() => {
                throw boom;
            });
            const q = "TRUEPREDICATE sort(name asc) Distinct(uuid)";

            const r = RealmQueryParser.parse(q, [], "X", new Map());
            expect(r.distinct).toBeFalsy();
            expect(logError).toHaveBeenCalledWith(expect.stringContaining(q), boom);
            expect(ErrorUtil.notifyBugsnag).toHaveBeenCalledTimes(1);
            const [reported, source] = ErrorUtil.notifyBugsnag.mock.calls[0];
            expect(reported.message).toContain(q);
            expect(reported.stack).toBe(boom.stack);
            expect(source).toBe("RealmQueryParser::TruePredicateTranslation");

            // Every card using this query would otherwise report it on every render.
            RealmQueryParser.parse(q, [], "X", new Map());
            expect(ErrorUtil.notifyBugsnag).toHaveBeenCalledTimes(1);
        });
    });

    describe("comparison on a path into an embedded list", () => {
        const schemaMap = new Map([
            ["Individual", {name: "Individual", primaryKey: "uuid", properties: {
                uuid: "string", voided: "bool",
                observations: {type: "list", objectType: "Observation"},
                location: {type: "object", objectType: "Point"},
            }}],
            ["Observation", {name: "Observation", primaryKey: undefined, properties: {}}],
            ["Point", {name: "Point", primaryKey: undefined, properties: {}}],
        ]);
        const parse = (query, args = []) => RealmQueryParser.parse(query, args, "Individual", schemaMap);
        const anyElement = (condition) => `EXISTS (SELECT 1 FROM json_each(t0."observations") AS jobs WHERE ${condition})`;

        it("== matches when any element has the value", () => {
            const r = parse("observations.concept.uuid == 'c1'");
            expect(r.unsupported).toBe(false);
            expect(r.where).toBe(anyElement("json_extract(jobs.value, '$.concept.uuid') = ?"));
            expect(r.params).toEqual(["c1"]);
        });

        it("!= matches when any element has another value", () => {
            const r = parse("observations.concept.uuid != 'c1'");
            expect(r.where).toBe(anyElement("json_extract(jobs.value, '$.concept.uuid') != ?"));
        });

        it("compares with null per element", () => {
            expect(parse("observations.concept.uuid = null").where).toBe(anyElement("json_extract(jobs.value, '$.concept.uuid') IS NULL"));
            expect(parse("observations.concept.uuid != null").where).toBe(anyElement("json_extract(jobs.value, '$.concept.uuid') IS NOT NULL"));
        });

        it("binds a $N argument", () => {
            const r = parse("observations.concept.uuid = $0", ["c1"]);
            expect(r.where).toBe(anyElement("json_extract(jobs.value, '$.concept.uuid') = ?"));
            expect(r.params).toEqual(["c1"]);
        });

        it("keeps the coded custom-filter query a per-element concept check plus a text search", () => {
            const r = parse("(observations.concept.uuid == 'c1' AND  observations.valueJSON CONTAINS[c] 'a1') OR (observations.concept.uuid == 'c1' AND  observations.valueJSON CONTAINS[c] 'a2')");
            expect(r.unsupported).toBe(false);
            expect(r.where).toBe(
                `((${anyElement("json_extract(jobs.value, '$.concept.uuid') = ?")} AND (LOWER(t0."observations") LIKE ? AND ${anyElement("LOWER(json_extract(jobs.value, '$.valueJSON')) LIKE ? ESCAPE '\\'")})) OR ` +
                `(${anyElement("json_extract(jobs.value, '$.concept.uuid') = ?")} AND (LOWER(t0."observations") LIKE ? AND ${anyElement("LOWER(json_extract(jobs.value, '$.valueJSON')) LIKE ? ESCAPE '\\'")})))`);
            expect(r.params).toEqual(["c1", "%a1%", "%a1%", "c1", "%a2%", "%a2%"]);
        });

        it("searches the text of each element's field, unescaped, as Realm does", () => {
            const r = parse("observations.valueJSON CONTAINS[c] '\"A1\"'");
            expect(r.where).toBe(anyElement("LOWER(json_extract(jobs.value, '$.valueJSON')) LIKE ? ESCAPE '\\'"));
            expect(r.params).toEqual(['%"a1"%']);
        });

        it("narrows rows with a whole-column LIKE first when the text has no quote or backslash", () => {
            const r = parse("observations.valueJSON CONTAINS[c] 'A1'");
            expect(r.where).toBe(`(LOWER(t0."observations") LIKE ? AND ${anyElement("LOWER(json_extract(jobs.value, '$.valueJSON')) LIKE ? ESCAPE '\\'")})`);
            expect(r.params).toEqual(["%a1%", "%a1%"]);
            expect(parse("observations.valueJSON BEGINSWITH $0", ["a1"]).params).toEqual(["%a1%", "a1*"]);
            expect(parse("observations.valueJSON LIKE 'a*'").where).toBe(anyElement("json_extract(jobs.value, '$.valueJSON') GLOB ?"));
        });

        it("leaves a comparison into an embedded object as before", () => {
            expect(parse("location.x = 'p1'").where).toBe('t0."location" = ?');
        });
    });

    describe("a path into an embedded list that its stored elements don't hold", () => {
        const schemaMap = new Map([
            ["Individual", {name: "Individual", primaryKey: "uuid", properties: {
                uuid: "string", voided: "bool",
                observations: {type: "list", objectType: "Observation"},
                encounters: {type: "list", objectType: "Encounter"},
            }}],
            ["Encounter", {name: "Encounter", primaryKey: "uuid", properties: {
                uuid: "string", voided: "bool",
                individual: {type: "object", objectType: "Individual"},
                observations: {type: "list", objectType: "Observation"},
            }}],
            ["Observation", {name: "Observation", properties: {concept: {type: "object", objectType: "Concept"}, valueJSON: "string"}}],
            ["Concept", {name: "Concept", primaryKey: "uuid", properties: {
                uuid: "string", name: "string", keyValues: {type: "list", objectType: "EmbeddedKeyValue"}}}],
        ]);
        const parse = (query) => RealmQueryParser.parse(query, [], "Individual", schemaMap);

        it("counts an answers list inside a SUBQUERY with its length", () => {
            const r = parse("SUBQUERY(encounters, $enc, $enc.observations.@count > 0).@count > 0");
            expect(r.unsupported).toBe(false);
            expect(r.where).toContain('COALESCE(json_array_length("observations"), 0) > ?');
            expect(r.params).toEqual([0]);
        });

        it.each([
            "observations.concept.keyValues.key = 'primary_contact'",
            "observations.concept.name = 'Phone'",
            "observations.concept.name CONTAINS 'Phone'",
            "observations.valueJSON.answer = 'x'",
        ])("leaves %s to the JS fallback", (query) => {
            expect(parse(query).unsupported).toBe(true);
        });

        it("still compares a linked object's uuid and an element's own field in SQL", () => {
            expect(parse("observations.concept.uuid = 'c1'").unsupported).toBe(false);
            expect(parse("observations.valueJSON CONTAINS 'a1'").where).toBe(`(t0."observations" LIKE ? AND EXISTS (SELECT 1 FROM json_each(t0."observations") AS jobs WHERE instr(json_extract(jobs.value, '$.valueJSON'), ?) > 0))`);
        });
    });
});

describe("maskQuotedLiterals (#2273)", () => {
    it("blanks the text inside double quotes and keeps the quotes", () => {
        expect(maskQuotedLiterals('name="Any congenital malformations"'))
            .toBe('name="' + " ".repeat("Any congenital malformations".length) + '"');
    });

    it("blanks the text inside single quotes", () => {
        expect(maskQuotedLiterals("name = 'All villages' AND voided = false"))
            .toBe("name = '" + " ".repeat(12) + "' AND voided = false");
    });

    it("leaves a query with no quotes unchanged", () => {
        const q = "ANY enrolments.voided = false AND encounters.@count > 0 limit(1)";
        expect(maskQuotedLiterals(q)).toBe(q);
    });

    it("treats a backslash-quote as data, as the tokenizer does", () => {
        // name = "a\"b" — the literal is a"b and ends at the last quote
        expect(maskQuotedLiterals('name = "a\\"b" AND x = 1')).toBe('name = "    " AND x = 1');
    });

    it("closes the literal after an escaped backslash, as the tokenizer does", () => {
        // name = "a\\" — the literal is a\ and the quote after the escaped backslash closes it
        expect(maskQuotedLiterals('name = "a\\\\" AND x = 1')).toBe('name = "   " AND x = 1');
    });

    it("keeps an escaped quote inside the literal", () => {
        const q = 'name = "say \\"Any\\"" AND voided = false';
        const masked = maskQuotedLiterals(q);
        expect(masked.length).toBe(q.length);
        expect(masked).not.toMatch(/Any/);
        expect(masked.endsWith(' AND voided = false')).toBe(true);
    });

    it("masks an unclosed quote to the end", () => {
        expect(maskQuotedLiterals('name = "Any')).toBe('name = "   ');
    });

    it("keeps the length for any input", () => {
        ['', '"', "''", 'a = "x" OR b = \'y\'', 'SUBQUERY(o, $o, $o.concept.name = "None").@count > 0']
            .forEach(q => expect(maskQuotedLiterals(q).length).toBe(q.length));
    });
});

describe("a quoted value holding a query keyword is still a plain comparison (#2273)", () => {
    const parse = q => RealmQueryParser.parse(q, [], "Concept", new Map());

    [
        'name="Any congenital malformations"',
        'name="Referred to any medical facility?"',
        'name="None"',
        "name='All villages'",
        'name="Visit SUBQUERY(x"',
        'name="see @links"',
        'name="Count @count"',
        'name="TRUEPREDICATE"',
    ].forEach(q => {
        it(`translates ${q} to SQL`, () => {
            const result = parse(q);
            const value = q.slice(q.indexOf("=") + 2, -1);
            expect(result.unsupported).toBe(false);
            expect(result.where).toBe('t0."name" = ?');
            expect(result.params).toEqual([value]);
        });
    });

    it("translates a compound query whose name holds 'Any'", () => {
        const result = parse('voided = false AND name = "Any congenital malformations"');
        expect(result.unsupported).toBe(false);
        expect(result.partialParse).toBeFalsy();
        expect(result.where).toBe('(t0."voided" = ? AND t0."name" = ?)');
        expect(result.params).toEqual([0, "Any congenital malformations"]);
    });

    it("still sends a real ANY, @links, @count and bare TRUEPREDICATE to the fallback", () => {
        ["ANY enrolments.voided = false", "@links.Individual.lowestAddressLevel.@count > 0",
         "enrolments.@count > 0", "TRUEPREDICATE"].forEach(q => {
            const result = parse(q);
            expect(result.unsupported || result.partialParse).toBeTruthy();
        });
    });

    it("routes an observation SUBQUERY the same whatever words the concept name holds", () => {
        const q = name => `SUBQUERY(observations, $o, $o.concept.name = "${name}").@count > 0`;
        const withKeyword = parse(q("Any congenital malformations"));
        const without = parse(q("Xny congenital malformations"));
        expect(JSON.stringify(withKeyword).replace(/Any/g, "Xny")).toBe(JSON.stringify(without));
    });
});

describe("limit(N) inside a quoted value is not a result limit (#2273)", () => {
    const parse = q => RealmQueryParser.parse(q, [], "Concept", new Map());

    it("keeps the value whole and sets no limit", () => {
        const result = parse('name = "Visit limit(3)"');
        expect(result.unsupported).toBe(false);
        expect(result.limit).toBeNull();
        expect(result.params).toEqual(["Visit limit(3)"]);
    });

    it("takes the real limit and leaves a quoted limit(N) in the value", () => {
        const result = parse('name = "Visit limit(3)" limit(1)');
        expect(result.limit).toBe(1);
        expect(result.where).toBe('t0."name" = ?');
        expect(result.params).toEqual(["Visit limit(3)"]);
    });

    it("still strips a plain trailing limit", () => {
        const result = parse("voided = false limit(1)");
        expect(result.limit).toBe(1);
        expect(result.where).toBe('t0."voided" = ?');
    });
});

describe("an OR branch whose quoted value holds != (#2273)", () => {
    const schemaMap = new Map();
    schemaMap.set("Individual", {name: "Individual", primaryKey: "uuid", properties: {
        uuid: "string", voided: "bool", name: "string",
        enrolments: {type: "list", objectType: "ProgramEnrolment"},
    }});
    schemaMap.set("ProgramEnrolment", {name: "ProgramEnrolment", primaryKey: "uuid", properties: {
        uuid: "string", voided: "bool",
        individual: {type: "object", objectType: "Individual"},
    }});
    const subquery = "SUBQUERY(enrolments, $e, $e.voided = false).@count > 0";

    it("translates the branch to SQL instead of sending it to the JS fallback", () => {
        const r = RealmQueryParser.parse(`${subquery} OR name = "a != b"`, [], "Individual", schemaMap);
        expect(r.unsupported).toBe(false);
        expect(r.partialParse).toBeFalsy();
        expect(r.where).toContain('t0."name" = ?');
        expect(r.params).toContain("a != b");
    });

    it("still declines a real != so NULL compares as Realm does", () => {
        const r = RealmQueryParser.parse(`${subquery} OR name != "x"`, [], "Individual", schemaMap);
        expect(r.where || "").not.toContain('t0."name" != ?');
    });
});

