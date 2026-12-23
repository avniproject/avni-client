import {expect} from "chai";
import moment from "moment";

const stubDraftService = (uuids, deleteMethodName) => {
    const filtered = jest.fn().mockReturnValue(uuids.map(uuid => ({uuid})));
    return {
        findAll: jest.fn().mockReturnValue({filtered}),
        filtered,
        [deleteMethodName]: jest.fn()
    };
};

const createDeleteDrafts = (drafts = {}) => {
    jest.resetModules();

    const services = {
        draftSubjectService: stubDraftService(drafts.subjects || [], 'deleteDraftSubjectByUUID'),
        draftEncounterService: stubDraftService(drafts.encounters || [], 'deleteDraftByUUID'),
        draftEnrolmentService: stubDraftService(drafts.enrolments || [], 'deleteDraftByUUID'),
        draftProgramEncounterService: stubDraftService(drafts.programEncounters || [], 'deleteDraftByUUID'),
        consentService: {discardDraftEvidence: jest.fn().mockResolvedValue([])}
    };
    const storedConsents = drafts.storedConsents || {};
    services.draftSubjectService.findByUUID = jest.fn().mockImplementation(uuid => ({uuid, consentDraft: storedConsents[uuid]}));
    // The Realm handle: on a SQLite user it holds none of the drafts, so the job must not read it.
    const realm = {objects: jest.fn(), write: jest.fn()};
    const mockPostScheduledJobError = jest.fn();

    jest.doMock('../../src/GlobalContext', () => ({
        __esModule: true,
        default: {
            getInstance: jest.fn().mockReturnValue({
                isInitialised: jest.fn().mockReturnValue(true),
                db: realm,
                beanRegistry: {getService: jest.fn().mockImplementation(name => services[name])}
            })
        }
    }));
    jest.doMock('../../src/utility/ErrorHandler', () => ({
        __esModule: true,
        default: {postScheduledJobError: mockPostScheduledJobError}
    }));
    jest.doMock('../../src/utility/General', () => ({
        __esModule: true,
        default: {logInfo: jest.fn(), logDebug: jest.fn(), logError: jest.fn(), logWarn: jest.fn()}
    }));

    jest.doMock('../../src/store/AppStore', () => ({__esModule: true, default: {}}));
    jest.doMock('../../src/framework/db/RealmFactory', () => ({__esModule: true, default: {}}));

    const DeleteDrafts = require('../../src/task/DeleteDrafts').default;
    return {DeleteDrafts, services, realm, mockPostScheduledJobError};
};

describe('DeleteDrafts', () => {
    it('deletes old drafts of every type through the active backend services', async () => {
        const {DeleteDrafts, services, realm, mockPostScheduledJobError} = createDeleteDrafts({
            subjects: ['s1'],
            encounters: ['e1', 'e2'],
            enrolments: ['en1'],
            programEncounters: ['pe1']
        });

        await DeleteDrafts.execute();

        expect(mockPostScheduledJobError.mock.calls).to.deep.equal([]);
        expect(realm.objects.mock.calls.length).to.equal(0);
        expect(services.draftSubjectService.deleteDraftSubjectByUUID.mock.calls).to.deep.equal([['s1']]);
        expect(services.draftEncounterService.deleteDraftByUUID.mock.calls).to.deep.equal([['e1'], ['e2']]);
        expect(services.draftEnrolmentService.deleteDraftByUUID.mock.calls).to.deep.equal([['en1']]);
        expect(services.draftProgramEncounterService.deleteDraftByUUID.mock.calls).to.deep.equal([['pe1']]);
    });

    it('selects drafts last updated on or before the end of the day 30 days ago', async () => {
        const {DeleteDrafts, services} = createDeleteDrafts();

        await DeleteDrafts.execute();

        const expectedCutoff = moment().subtract(30, 'days').endOf('day').toDate();
        Object.values(services).filter(service => service.filtered).forEach(service => {
            const [query, cutoff] = service.filtered.mock.calls[0];
            expect(query).to.equal('updatedOn <= $0');
            expect(cutoff.getTime()).to.equal(expectedCutoff.getTime());
        });
    });

    it('keeps deleting the remaining drafts when one delete fails', async () => {
        const {DeleteDrafts, services, mockPostScheduledJobError} = createDeleteDrafts({
            encounters: ['e1', 'e2'],
            programEncounters: ['pe1']
        });
        services.draftEncounterService.deleteDraftByUUID.mockImplementationOnce(() => {
            throw new Error('boom');
        });

        await DeleteDrafts.execute();

        expect(services.draftEncounterService.deleteDraftByUUID.mock.calls).to.deep.equal([['e1'], ['e2']]);
        expect(services.draftProgramEncounterService.deleteDraftByUUID.mock.calls).to.deep.equal([['pe1']]);
        expect(mockPostScheduledJobError.mock.calls.length).to.equal(1);
    });

    it("deletes an old draft registration's consent photos and recordings once the draft is gone, and asks nothing of a draft with no consent", async () => {
        const stored = {publishedNoticeUuid: 'n1', observations: [{concept: {uuid: 'photo'}, valueJSON: '{"answer":"a.jpg"}'}]};
        const {DeleteDrafts, services} = createDeleteDrafts({subjects: ['s1', 's2'], storedConsents: {s1: JSON.stringify(stored)}});
        const order = [];
        services.draftSubjectService.deleteDraftSubjectByUUID.mockImplementation(uuid => order.push(`delete ${uuid}`));
        services.consentService.discardDraftEvidence.mockImplementation(held => {
            order.push(`files ${held.uuid}`);
            return Promise.resolve([]);
        });

        await DeleteDrafts.execute();

        expect(order).to.deep.equal(['delete s1', 'files s1', 'delete s2']);
        const [[held]] = services.consentService.discardDraftEvidence.mock.calls;
        expect(held.uuid).to.equal('s1');
        expect(held.getConsentDraft()).to.deep.equal(stored);
    });

    it('keeps the consent files of a draft registration it could not delete', async () => {
        const {DeleteDrafts, services, mockPostScheduledJobError} = createDeleteDrafts({subjects: ['s1'], storedConsents: {s1: '{"observations":[]}'}});
        services.draftSubjectService.deleteDraftSubjectByUUID.mockImplementation(() => {
            throw new Error('locked');
        });

        await DeleteDrafts.execute();

        expect(services.consentService.discardDraftEvidence.mock.calls.length).to.equal(0);
        expect(mockPostScheduledJobError.mock.calls.length).to.equal(1);
    });
});
