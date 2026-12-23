import {LandingViewActions, LandingViewActionsMap, LandingViewActionsNames} from '../../src/action/LandingViewActions';

describe('LandingViewActions app update state (avni-client#2279)', () => {
    it('starts with no update shown', () => {
        const state = LandingViewActions.getInitialState();
        expect(state.appUpdateState).toBe('none');
        expect(state.appUpdateProgress).toBeNull();
    });

    it('takes the update state and progress from the action, keeping the rest', () => {
        const reducer = LandingViewActionsMap.get(LandingViewActionsNames.ON_APP_UPDATE_STATE_CHANGE);
        const before = {...LandingViewActions.getInitialState(), home: true};
        const after = reducer(before, {appUpdateState: 'downloading', appUpdateProgress: 0.4});
        expect(after).toMatchObject({home: true, appUpdateState: 'downloading', appUpdateProgress: 0.4});
    });

    it('keeps the update state across tab changes', () => {
        const state = {...LandingViewActions.getInitialState(), appUpdateState: 'downloaded'};
        expect(LandingViewActions.onSearchClick(state).appUpdateState).toBe('downloaded');
        expect(LandingViewActions.onHomeClick(state).appUpdateState).toBe('downloaded');
    });
});
