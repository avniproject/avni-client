jest.mock("@react-native-async-storage/async-storage", () => require("@react-native-async-storage/async-storage/jest/async-storage-mock"));
jest.mock("../../src/utility/General", () => ({__esModule: true, default: {logWarn: jest.fn()}}));

import AsyncStorage from "@react-native-async-storage/async-storage";
import SqliteCounts, {SQLITE_COUNTS_KEY} from "../../src/service/SqliteCounts";

const deferred = () => {
    let resolve;
    const promise = new Promise(r => resolve = r);
    return {promise, resolve};
};
const kept = async () => JSON.parse(await AsyncStorage.getItem(SQLITE_COUNTS_KEY));
const counts = (observations) => ({username: "user@org", observations, points: 1});

describe("SqliteCounts", () => {
    beforeEach(() => AsyncStorage.clear());

    it("drops a count that finishes after the kept counts were forgotten", async () => {
        const scan = deferred();
        const run = SqliteCounts.start(() => scan.promise);

        await SqliteCounts.forget();
        scan.resolve(counts(500));
        await run;

        expect(await kept()).toBeNull();
    });

    it("keeps a count started after a forget", async () => {
        await SqliteCounts.forget();

        await SqliteCounts.start(async () => counts(7));

        expect(await kept()).toEqual(counts(7));
    });

    it("recovers from a count that throws before its first await", async () => {
        await SqliteCounts.start(() => { throw new Error("boom"); });

        await SqliteCounts.start(async () => counts(3));

        expect(await kept()).toEqual(counts(3));
    });

    it("waits for a running count before work on the database files, and starts none meanwhile", async () => {
        const scan = deferred();
        const order = [];
        SqliteCounts.start(() => scan.promise.then(() => { order.push("count done"); return null; }));

        const work = SqliteCounts.withNoCountRunning(async () => {
            order.push("files replaced");
            const during = jest.fn(async () => counts(1));
            await SqliteCounts.start(during);
            expect(during).not.toHaveBeenCalled();
        });
        await Promise.resolve();
        expect(order).toEqual([]);
        scan.resolve();
        await work;

        expect(order).toEqual(["count done", "files replaced"]);
        const after = jest.fn(async () => counts(2));
        await SqliteCounts.start(after);
        expect(after).toHaveBeenCalled();
    });

    it("lets counting resume when the file work fails", async () => {
        await expect(SqliteCounts.withNoCountRunning(async () => { throw new Error("move failed"); })).rejects.toThrow("move failed");

        await SqliteCounts.start(async () => counts(4));

        expect(await kept()).toEqual(counts(4));
    });

    it("hands back what it forgot, and puts it back for the same database", async () => {
        await SqliteCounts.start(async () => counts(6));

        const forgotten = await SqliteCounts.forget();
        expect(await kept()).toBeNull();
        await SqliteCounts.putBack(forgotten);

        expect(await kept()).toEqual(counts(6));
    });

    it("still clears the kept counts when reading them fails", async () => {
        await SqliteCounts.start(async () => counts(6));
        AsyncStorage.getItem.mockImplementationOnce(async () => { throw new Error("CursorWindow"); });

        await SqliteCounts.forget();

        expect(await kept()).toBeNull();
    });

    it("does not put back counts that something else forgot in the meantime", async () => {
        await SqliteCounts.start(async () => counts(6));
        const forgotten = await SqliteCounts.forget();

        await SqliteCounts.forget();
        await SqliteCounts.putBack(forgotten);

        expect(await kept()).toBeNull();
    });

    it("reads nothing back without a user name, even when one was stored blank", async () => {
        await AsyncStorage.setItem(SQLITE_COUNTS_KEY, JSON.stringify({username: null, observations: 5, points: 0}));

        expect(await SqliteCounts.read(null)).toBeNull();
        expect(await SqliteCounts.read(undefined)).toBeNull();
    });
});
