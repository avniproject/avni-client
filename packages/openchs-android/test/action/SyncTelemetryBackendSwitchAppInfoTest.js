import {expect} from 'chai';
import {SyncTelemetryActions} from '../../src/action/SyncTelemetryActions';
import EntityService from '../../src/service/EntityService';

const contextOn = (isSqlite) => ({
    get: (service) => (service === EntityService
        ? {db: {isSqlite}, saveAndPushToEntityQueue: () => {}, getAll: () => []}
        : {})
});

const REALM_AT_START = {dbSize: 851968, observationCount: 0, pointCount: 0, activeBackend: 'realm', pageSize: 100};

describe('SyncTelemetryActions.syncCompleted and the app info of a sync that moved the phone', () => {
    const started = () => SyncTelemetryActions.onSyncStart(SyncTelemetryActions.getInitialState(), {appInfo: REALM_AT_START, syncSource: 'test'}, {});

    it('replaces the start\'s size and counts with the app info read at the end', () => {
        const atEnd = {dbSize: 7680656, observationCount: null, pointCount: null, activeBackend: 'sqlite', pageSize: 100};

        const state = SyncTelemetryActions.syncCompleted(started(), {appInfo: atEnd}, contextOn(true));

        expect(JSON.parse(state.syncTelemetry.appInfo)).to.deep.equal(atEnd);
    });

    it('keeps the start\'s app info, with the backend at the end, when none was read again', () => {
        const state = SyncTelemetryActions.syncCompleted(started(), {}, contextOn(true));

        expect(JSON.parse(state.syncTelemetry.appInfo)).to.deep.equal({...REALM_AT_START, activeBackend: 'sqlite'});
    });

    it('records the app info handed over before a failure on the failed row', () => {
        const atEnd = {dbSize: 7680656, observationCount: null, pointCount: null, activeBackend: 'sqlite', pageSize: 100};
        const saved = [];
        const context = {get: () => ({db: {isSqlite: true}, saveAndPushToEntityQueue: (row) => saved.push(row), getAll: () => []})};

        let state = SyncTelemetryActions.appInfoRefreshed(started(), {appInfo: atEnd}, context);
        state = SyncTelemetryActions.syncFailed(state, {error: new Error('x')}, context);

        expect(JSON.parse(saved[0].appInfo)).to.deep.equal(atEnd);
        expect(saved[0].syncStatus).to.equal('failed');
    });

    it('leaves the slice alone when no sync is running', () => {
        const idle = SyncTelemetryActions.getInitialState();

        expect(SyncTelemetryActions.appInfoRefreshed(idle, {appInfo: {dbSize: 1}}, contextOn(true))).to.equal(idle);
    });
});
