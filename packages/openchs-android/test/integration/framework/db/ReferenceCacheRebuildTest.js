/**
 * Rebuilding the reference data cache after a sync must not leave the new entities
 * pointing back at the previous build's entities. A form's sections reach their
 * neighbours through `formElementGroup.form` (next()/previous()), so a stale back
 * reference makes every page change land on an older copy of the form, with the
 * rules it had at that sync.
 *
 *   npx jest --selectProjects integration --testPathPattern ReferenceCacheRebuildTest
 */

import {open} from '@op-engineering/op-sqlite';
import {EntityMappingConfig} from 'openchs-models';
import {SchemaGenerator} from '../../../../src/framework/db/SchemaGenerator';
import SqliteProxy from '../../../../src/framework/db/SqliteProxy';

const FORM_CACHE = [{schemaName: 'Form', depth: 3, skipLists: false}];
const FORM_UUID = 'rcr-form';
const HIDE_RULE = 'hide';
const SHOW_RULE = 'show';

let rawDb, proxy;

const save = (rows) => proxy.write(() => {
    for (const [schema, obj] of rows) {
        proxy.create(schema, obj, true, {skipHydration: true});
    }
});

const section = (uuid, displayOrder, rule) => ['FormElementGroup', {
    uuid, name: `Section ${displayOrder}`, displayOrder, rule, voided: false, form: {uuid: FORM_UUID},
}];

const cachedForm = () => proxy.getCachedEntity('Form', FORM_UUID);

describe('Reference cache rebuild', () => {
    beforeAll(() => {
        rawDb = open({name: `reference_cache_rebuild_${Date.now()}.db`});
        const entityMappingConfig = EntityMappingConfig.getInstance();
        const tableMetaMap = SchemaGenerator.generateAll(entityMappingConfig);
        const realmSchemaMap = SchemaGenerator.buildRealmSchemaMap(entityMappingConfig);
        rawDb.executeSync('PRAGMA foreign_keys = OFF');
        for (const sql of SchemaGenerator.generateCreateTableStatements(tableMetaMap)) rawDb.executeSync(sql);
        for (const sql of SchemaGenerator.generateIndexStatements(tableMetaMap)) rawDb.executeSync(sql);
        proxy = new SqliteProxy(rawDb, entityMappingConfig, tableMetaMap, realmSchemaMap);

        save([
            ['Form', {uuid: FORM_UUID, name: 'Registration', formType: 'IndividualProfile', voided: false}],
            section('rcr-feg-1', 1, null),
            section('rcr-feg-2', 2, HIDE_RULE),
            section('rcr-feg-3', 3, null),
        ]);
        proxy.buildReferenceCache(FORM_CACHE);
        save([section('rcr-feg-2', 2, SHOW_RULE)]);
        proxy.buildReferenceCache(FORM_CACHE);
    });

    it('serves the section rule as of the latest build', () => {
        const sectionTwo = cachedForm().getFormElementGroups()[1];
        expect(sectionTwo.rule).toBe(SHOW_RULE);
    });

    it('points each section back at the latest build of its form', () => {
        cachedForm().getFormElementGroups().forEach(formElementGroup =>
            expect(formElementGroup.form.getFormElementGroups()[1].rule).toBe(SHOW_RULE));
    });

    it('moves to the next section as of the latest build', () => {
        expect(cachedForm().firstFormElementGroup.next().rule).toBe(SHOW_RULE);
    });

    it('moves to the previous section as of the latest build', () => {
        expect(cachedForm().getLastFormElementElementGroup().previous().rule).toBe(SHOW_RULE);
    });

    // SyncService builds Form before ChecklistItemDetail, so a checklist item's form is the latest build.
    it("gives a checklist item the latest build of its form when forms are rebuilt first", () => {
        const configs = [...FORM_CACHE, {schemaName: 'ChecklistItemDetail', depth: 1, skipLists: false}];
        save([['ChecklistItemDetail', {uuid: 'rcr-cid', name: 'BCG', form: {uuid: FORM_UUID}, voided: false}]]);
        proxy.buildReferenceCache(configs);
        save([section('rcr-feg-2', 2, HIDE_RULE)]);
        proxy.buildReferenceCache(configs);
        const detailForm = proxy.getCachedEntity('ChecklistItemDetail', 'rcr-cid').form;
        expect(detailForm.getFormElementGroups()[1].rule).toBe(HIDE_RULE);
    });
});
