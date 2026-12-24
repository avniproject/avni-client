// A phone may have missed comment threads, or comments, because the server ended the pull early. After the upgrade the
// next sync fetches both again (#2297).
import {open} from "@op-engineering/op-sqlite";
import {Comment, CommentThread, EntityMappingConfig} from "openchs-models";
import {SchemaGenerator} from "../../../../src/framework/db/SchemaGenerator";
import SqliteProxy from "../../../../src/framework/db/SqliteProxy";
import MigrationRunner from "../../../../src/framework/db/MigrationRunner";
import {journal, sqlFiles} from "../../../../src/framework/db/migrations/drizzleMigrations";

const LAST_BEFORE = 11;
const SYNCED = 1730000000000;
const NEVER = -2208988800000;
const upTo = (idx) => ({entries: journal.entries.filter(e => e.idx <= idx)});
const addSyncRow = (db, uuid, name, typeUuid) => db.executeSync(
    "INSERT INTO entity_sync_status (uuid, entity_name, loaded_since, entity_type_uuid) VALUES (?, ?, ?, ?)", [uuid, name, SYNCED, typeUuid]);
const loadedSince = (db) => Object.fromEntries(
    db.executeSync("SELECT uuid, loaded_since FROM entity_sync_status").rows.map(r => [r.uuid, r.loaded_since]));

let db;

beforeEach(() => {
    db = open({});
    new MigrationRunner(db).runMigrations(upTo(LAST_BEFORE), sqlFiles);
    addSyncRow(db, "threads-person", "CommentThread", "person");
    addSyncRow(db, "threads-household", "CommentThread", "household");
    addSyncRow(db, "comments-person", "Comment", "person");
    addSyncRow(db, "subjects-person", "Individual", "person");
});

afterEach(() => db && db.close());

it("makes the next sync fetch every comment and comment thread again, and nothing else", () => {
    new MigrationRunner(db).runMigrations(journal, sqlFiles);

    expect(loadedSince(db)).toEqual({
        "threads-person": NEVER,
        "threads-household": NEVER,
        "comments-person": NEVER,
        "subjects-person": SYNCED,
    });
});

it("does it only once", () => {
    new MigrationRunner(db).runMigrations(journal, sqlFiles);
    db.executeSync("UPDATE entity_sync_status SET loaded_since = ?", [SYNCED]);
    new MigrationRunner(db).runMigrations(journal, sqlFiles);

    expect(new Set(Object.values(loadedSince(db)))).toEqual(new Set([SYNCED]));
});

it("fills in the thread of a comment that was saved without it, when both are fetched again", async () => {
    new MigrationRunner(db).runMigrations(journal, sqlFiles);
    const config = EntityMappingConfig.getInstance();
    const proxy = new SqliteProxy(db, config, SchemaGenerator.generateAll(config), SchemaGenerator.buildRealmSchemaMap(config));
    const entityService = {
        findByKey: (key, value, schemaName) => proxy.objects(schemaName).filtered(`${key} = $0`, value)[0] || null,
    };
    const pullComment = () => proxy.bulkCreate(Comment.schema.name, [Comment.fromResource({
        uuid: "comment-1", text: "Visit again on Monday", createdBy: "asha", displayUsername: "Asha", voided: false,
        createdDateTime: "2026-12-01T10:00:00.000Z", lastModifiedDateTime: "2026-12-01T10:00:00.000Z",
        _links: {individualUUID: {href: "subject-1"}, commentThreadUUID: {href: "thread-1"}},
    }, entityService)]);
    const comments = () => proxy.objects(Comment.schema.name);
    const withOpenThread = () => comments().filtered("commentThread.status = $0", CommentThread.threadStatus.Open).length;

    await pullComment();
    expect(comments()[0].commentThread).toBeNull();
    expect(withOpenThread()).toBe(0);

    await proxy.bulkCreate(CommentThread.schema.name, [CommentThread.fromResource({
        uuid: "thread-1", status: CommentThread.threadStatus.Open, voided: false, openDateTime: "2026-12-01T10:00:00.000Z",
    })]);
    await pullComment();
    expect(comments().length).toBe(1);
    expect(comments()[0].commentThread.uuid).toBe("thread-1");
    expect(withOpenThread()).toBe(1);
});
