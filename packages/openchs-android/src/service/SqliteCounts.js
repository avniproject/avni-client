import AsyncStorage from '@react-native-async-storage/async-storage';
import General from "../utility/General";

// Imports nothing else from the app: the services that replace or wipe the database use it too.
export const SQLITE_COUNTS_KEY = "sqliteObservationAndPointCounts";

let running = null;
let paused = 0;
let generation = 0;

const logWarn = (message) => General.logWarn("SqliteCounts", message);

class SqliteCounts {
    // Runs one count at a time; count() resolves to {username, observations, points}. Never rejects.
    static start(count) {
        if (running) return running;
        if (paused > 0) return Promise.resolve();
        const startedIn = generation;
        const thisRun = Promise.resolve()
            .then(() => count())
            .then((counts) => {
                // A forget while counting means the database changed under the count.
                if (counts && startedIn === generation) return AsyncStorage.setItem(SQLITE_COUNTS_KEY, JSON.stringify(counts));
            })
            .catch((e) => logWarn(`Could not count observations and points: ${e && e.message}`))
            .then(() => {
                if (running === thisRun) running = null;
            });
        running = thisRun;
        return thisRun;
    }

    // For work that moves or deletes the database files: closing the counting connection
    // mid-scan would block the JS thread, so this waits for the count and starts no new one.
    static async withNoCountRunning(work) {
        paused++;
        try {
            if (running) await running;
            return await work();
        } finally {
            paused--;
        }
    }

    // Resolves to a token for putBack, which restores what was kept only if nothing has forgotten since.
    static async forget() {
        const forgotten = {kept: null, generation: ++generation};
        try {
            forgotten.kept = await AsyncStorage.getItem(SQLITE_COUNTS_KEY);
        } catch (e) {
            logWarn(`Could not read the kept counts: ${e.message}`);
        }
        try {
            await AsyncStorage.removeItem(SQLITE_COUNTS_KEY);
        } catch (e) {
            logWarn(`Could not clear the kept counts: ${e.message}`);
        }
        return forgotten;
    }

    // Only if nothing has forgotten the counts since.
    static async putBack(forgotten) {
        if (!forgotten || !forgotten.kept || forgotten.generation !== generation) return;
        try {
            await AsyncStorage.setItem(SQLITE_COUNTS_KEY, forgotten.kept);
        } catch (e) {
            logWarn(`Could not put the kept counts back: ${e.message}`);
        }
    }

    static async read(username) {
        if (!username) return null;
        try {
            const counts = JSON.parse(await AsyncStorage.getItem(SQLITE_COUNTS_KEY));
            return counts && counts.username === username ? counts : null;
        } catch (e) {
            return null;
        }
    }
}

export default SqliteCounts;
