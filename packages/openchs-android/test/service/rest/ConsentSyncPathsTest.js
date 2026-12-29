/**
 * avni-client#2278: consents and withdrawals pull from the slice routes avni-server#1146 serves, published
 * notices pull from their lastModified route (avni-server#1145), and a sync uploads the person before their
 * consent, and the consent before its withdrawal.
 *
 * Run: npx jest --selectProjects unit --testPathPattern ConsentSyncPathsTest
 */
jest.mock('react-native-randombytes', () => ({
    randomBytes: (n, cb) => { const b = new Uint8Array(n || 16); if (cb) cb(null, b); return b; },
}));
jest.mock('react-native-zip-archive', () => ({
    zip: jest.fn(), unzip: jest.fn(), subscribe: jest.fn(() => ({remove: jest.fn()})),
}));
jest.mock('react-native-keychain', () => ({
    getGenericPassword: jest.fn(async () => false),
    setGenericPassword: jest.fn(async () => {}),
    resetGenericPassword: jest.fn(async () => {}),
}));
jest.mock('../../../src/utility/General', () => ({
    __esModule: true,
    default: {logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logDebug: jest.fn(), elapsedMs: () => 0},
}));
jest.mock('../../../src/task/PruneMedia', () => ({pruneConceptMedia: jest.fn(async () => {})}));

import _ from "lodash";
import {EntityMetaData} from "openchs-models";
import {noCountPullPath} from "../../../src/service/rest/NoCountPullPaths";
import SyncService from "../../../src/service/SyncService";

const metadataFor = (name) => _.find(EntityMetaData.model(), m => m.entityName === name);

describe("consent sync paths", () => {
    it("pulls consents and withdrawals from the slice routes", () => {
        expect(noCountPullPath(metadataFor("Consent"))).toBe("consent/v2");
        expect(noCountPullPath(metadataFor("ConsentWithdrawal"))).toBe("consentWithdrawal/v2");
    });

    it("pulls published notices by last modified, not by slice", () => {
        const md = metadataFor("PublishedConsentNotice");
        expect(noCountPullPath(md)).toBeUndefined();
        expect(md.resourceName).toBe("publishedConsentNotice");
        expect(md.resourceSearchFilterURL).toBe("lastModified");
    });

    it("pushes to /consents and /consentWithdrawals", () => {
        expect(metadataFor("Consent").resourceName).toBe("consent");
        expect(metadataFor("ConsentWithdrawal").resourceName).toBe("consentWithdrawal");
    });

    it("uploads the person, then the consent, then the withdrawal", () => {
        const svc = Object.create(SyncService.prototype);
        svc.entityQueueService = {
            getAllQueuedItems: (md) => ({
                metaData: md,
                entities: _.includes(["Individual", "Consent", "ConsentWithdrawal"], md.entityName) ? [{uuid: md.entityName}] : []
            })
        };
        const txMetadata = EntityMetaData.model().filter(m => m.type === "tx");
        const order = svc._queuedParentsFirst(txMetadata).map(queued => queued.metaData.entityName);
        expect(order).toEqual(["Individual", "Consent", "ConsentWithdrawal"]);
    });
});
