jest.mock('react-native-randombytes', () => ({
    randomBytes: (n, cb) => { const b = new Uint8Array(n || 16); if (cb) cb(null, b); return b; },
}));
jest.mock('react-native-keychain', () => ({
    getGenericPassword: jest.fn(async () => false),
    setGenericPassword: jest.fn(async () => {}),
    resetGenericPassword: jest.fn(async () => {}),
}));
jest.mock('../../src/utility/General', () => ({
    __esModule: true,
    default: {logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logDebug: jest.fn()},
}));

import EncryptionService from '../../src/service/EncryptionService';
import SqliteCounts from '../../src/service/SqliteCounts';

// Swapping the database files under the counting connection risks the new database's WAL, and
// closing that connection mid-scan would block the JS thread: the swap waits for the count instead.
describe('EncryptionService and a running SQLite observation count', () => {
    const build = ({alreadyEncrypted}) => {
        const svc = Object.create(EncryptionService.prototype);
        const order = [];
        svc.isAlreadyEncrypted = jest.fn(async () => alreadyEncrypted);
        svc.createKey = jest.fn(async () => 'key');
        svc.resetEncryptionKey = jest.fn(async () => {});
        svc._rewriteDatabases = jest.fn(async () => order.push('files swapped'));
        svc._reinitializeDatabases = jest.fn(async () => {});
        return {svc, order};
    };

    const runningCount = (order) => {
        let finish;
        SqliteCounts.start(() => new Promise(r => finish = r).then(() => { order.push('count done'); return null; }));
        return () => finish();
    };

    it('encrypts only after the running count has finished', async () => {
        const {svc, order} = build({alreadyEncrypted: false});
        const finish = runningCount(order);

        const encrypting = svc.encryptDb();
        await new Promise(r => setImmediate(r));
        expect(order).toEqual([]);
        finish();
        await encrypting;

        expect(order).toEqual(['count done', 'files swapped']);
    });

    it('decrypts only after the running count has finished', async () => {
        const {svc, order} = build({alreadyEncrypted: true});
        const finish = runningCount(order);

        const decrypting = svc.decryptDb();
        await new Promise(r => setImmediate(r));
        finish();
        await decrypting;

        expect(order).toEqual(['count done', 'files swapped']);
    });

    it('does not wait for the count when there is nothing to flip', async () => {
        const {svc, order} = build({alreadyEncrypted: true});
        const finish = runningCount(order);

        await svc.encryptDb();

        expect(svc._rewriteDatabases).not.toHaveBeenCalled();
        finish();
    });
});
