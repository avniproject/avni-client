import {open} from "@op-engineering/op-sqlite";
import SqliteProxy from "../../../../src/framework/db/SqliteProxy";

// Bugsnag attaches the latest console lines to whatever it sends next.
describe("The log line for a database error", () => {
    let db, proxy;

    beforeEach(() => {
        db = open({});
        db.executeSync("CREATE TABLE person (uuid TEXT PRIMARY KEY, name TEXT NOT NULL, address TEXT NOT NULL)");
        proxy = new SqliteProxy(db, {}, new Map(), new Map());
        jest.spyOn(console, "error").mockImplementation(() => {});
    });
    afterEach(() => {
        jest.restoreAllMocks();
        db.close();
    });

    const logged = () => console.error.mock.calls.map((args) => args.map(String).join(" ")).join("\n");

    it("says what failed, without the values, when a record cannot be stored", () => {
        expect(() => proxy._executeRaw("INSERT INTO person (uuid, name, address) VALUES (?, ?, ?)", ["p1", "Ravi Kumar", null])).toThrow(/NOT NULL/);
        expect(logged()).toContain("INSERT INTO person");
        expect(logged()).toContain("NOT NULL constraint failed: person.address");
        expect(logged()).not.toContain("Ravi Kumar");
    });

    it("says what failed, without the values, when a search cannot run", () => {
        expect(() => proxy._executeQuery("SELECT * FROM person WHERE missing = ?", ["Ravi Kumar"])).toThrow(/missing/);
        expect(logged()).toContain("SELECT * FROM person");
        expect(logged()).not.toContain("Ravi Kumar");
    });
});
