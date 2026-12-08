import {expect} from 'chai';
import {SyncTelemetryActions} from '../../src/action/SyncTelemetryActions';
import EntityService from '../../src/service/EntityService';

const contextFor = (db) => {
    const saved = [];
    return {
        saved,
        get: (service) => (service === EntityService
            ? {db, saveAndPushToEntityQueue: (entity) => saved.push(entity), getAll: () => []}
            : {})
    };
};

const stateWithAppInfo = (appInfo) => {
    const state = SyncTelemetryActions.getInitialState();
    state.syncTelemetry.appInfo = JSON.stringify(appInfo);
    state.syncStarted = true;
    return state;
};

describe('SyncTelemetryActions.syncCompleted app info', () => {
    it('uses the completed SQLite sync size and leaves counts blank', () => {
        const context = contextFor({isSqlite: true});
        const state = stateWithAppInfo({
            activeBackend: 'realm',
            dbSize: 851968,
            observationCount: 0,
            pointCount: 0
        });

        const completed = SyncTelemetryActions.syncCompleted(state, {
            appInfo: {dbSize: 7680656}
        }, context);

        expect(JSON.parse(completed.syncTelemetry.appInfo)).to.deep.equal({
            activeBackend: 'sqlite',
            dbSize: 7680656,
            observationCount: null,
            pointCount: null
        });
        expect(context.saved).to.have.length(1);
    });

    it('does not replace Realm metrics with the completion snapshot', () => {
        const context = contextFor({isSqlite: false});
        const state = stateWithAppInfo({
            activeBackend: 'realm',
            dbSize: 851968,
            observationCount: 12,
            pointCount: 4
        });

        const completed = SyncTelemetryActions.syncCompleted(state, {
            appInfo: {dbSize: 7680656, observationCount: null, pointCount: null}
        }, context);

        expect(JSON.parse(completed.syncTelemetry.appInfo)).to.deep.equal({
            activeBackend: 'realm',
            dbSize: 851968,
            observationCount: 12,
            pointCount: 4
        });
    });
});
