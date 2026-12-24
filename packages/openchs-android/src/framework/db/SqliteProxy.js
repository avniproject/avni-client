/**
 * SqliteProxy - Drop-in replacement for RealmProxy.
 *
 * Implements the same contract:
 *   - objects(schemaName) → SqliteResultsProxy
 *   - create(schemaName, object, updateMode) → entity
 *   - write(callback) → transaction wrapper
 *   - delete(objectOrObjects)
 *   - objectForPrimaryKey(type, key) → entity
 *   - isInTransaction, close(), schemaVersion, path, schema
 */

import _ from "lodash";
import SqliteResultsProxy from "./SqliteResultsProxy";
import EntityHydrator from "./EntityHydrator";
import {schemaNameToTableName, camelToSnake, encryptionKeyToHex} from "./SqliteUtils";
import {EMBEDDED_SCHEMA_NAMES} from "./SchemaGenerator";
import General from "../../utility/General";

const SHORT_TRANSACTION_ROWS = 200;

class SqliteProxy {
    /**
     * @param {Object} db - op-sqlite database instance
     * @param {Object} entityMappingConfig - EntityMappingConfig instance
     * @param {Map<string, TableMeta>} tableMetaMap - from SchemaGenerator.generateAll()
     * @param {Map<string, Object>} realmSchemaMap - original Realm schema map
     */
    constructor(db, entityMappingConfig, tableMetaMap, realmSchemaMap) {
        this.db = db;
        this.entityMappingConfig = entityMappingConfig;
        this.tableMetaMap = tableMetaMap;
        this.realmSchemaMap = realmSchemaMap;
        this.isSqlite = true;
        this._inTransaction = false;
        this.logQueries = false;
        this.slowQueryThreshold = 100; // ms

        // Bind executeQuery for passing to child objects
        this._executeQuery = this._executeQuery.bind(this);

        // Create hydrator
        this.hydrator = new EntityHydrator(
            tableMetaMap,
            realmSchemaMap,
            this._executeQuery,
            {} // referenceDataCache — populated after sync
        );

        // Query result cache — when active, caches hydrated entity arrays across
        // identical queries within a dashboard refresh cycle. Keyed by SQL+params+opts.
        this._queryCache = null;
    }

    /**
     * Enable query result caching. Identical queries (same SQL, params, hydration
     * options) within the same cache session return the same hydrated entities.
     * Call before a batch of rule evaluations (e.g., dashboard card loop).
     */
    beginQueryCache() {
        this._queryCache = new Map();
    }

    /**
     * Disable query result caching and release cached entities.
     */
    endQueryCache() {
        this._queryCache = null;
    }

    setLogQueries(value) {
        this.logQueries = value;
    }

    // ──── Core database operations ────

    _executeQuery(sql, params = []) {
        try {
            const start = Date.now();
            const result = this.db.executeSync(sql, params);
            const elapsed = Date.now() - start;
            const rows = result?.rows || [];
            if (elapsed > this.slowQueryThreshold) {
                General.logWarn("SqliteProxy", `Slow query (${elapsed}ms, ${rows.length} rows): ${sql.substring(0, 120)}`);
            }
            if (this.logQueries) {
                console.log(`SqliteProxy._executeQuery (${elapsed}ms): ${sql.substring(0, 80)}... → ${rows.length} rows`);
            }
            return rows;
        } catch (e) {
            // Without the values: they are people's details, and Bugsnag attaches console lines to its reports.
            console.error("SqliteProxy._executeQuery error:", sql, e);
            throw e;
        }
    }

    _executeRaw(sql, params = []) {
        try {
            return this.db.executeSync(sql, params);
        } catch (e) {
            console.error("SqliteProxy._executeRaw error:", sql, e);
            throw e;
        }
    }

    /**
     * Returns the most-recent applied drizzle migration as { idx, tag } —
     * or null if the schema_version table is empty / missing. Used by the
     * About screen to surface "what migration is this DB on?".
     */
    getCurrentMigration() {
        try {
            const rows = this._executeQuery(
                "SELECT version, tag FROM schema_version ORDER BY version DESC LIMIT 1"
            );
            if (rows.length === 0) return null;
            return {idx: rows[0].version, tag: rows[0].tag};
        } catch (e) {
            return null;
        }
    }

    // ──── RealmProxy contract ────

    static DEFAULT_REFERENCE_CACHE_CONFIGS = [
        {schemaName: 'Gender', depth: 1, skipLists: true},
        {schemaName: 'SubjectType', depth: 1, skipLists: true},
        {schemaName: 'Program', depth: 1, skipLists: true},
        {schemaName: 'EncounterType', depth: 1, skipLists: true},
        {schemaName: 'AddressLevel', depth: 1, skipLists: true},
    ];

    ensureReferenceCacheBuilt() {
        if (this._referenceCacheBuilt) return;
        const cache = this.hydrator.referenceDataCache || {};
        const missing = SqliteProxy.DEFAULT_REFERENCE_CACHE_CONFIGS.filter(c => !cache[c.schemaName]);
        try {
            if (missing.length > 0) this.buildReferenceCache(missing);
        } catch (e) {
            // Tables may not exist yet (before first sync)
            if (!e.message || !e.message.includes('no such table')) {
                General.logWarn("SqliteProxy", `Reference cache build failed: ${e.message}`);
            }
        }
        this._referenceCacheBuilt = true;
    }

    objects(schemaName) {
        this.ensureReferenceCacheBuilt();
        const entityClass = this.entityMappingConfig.getEntityClass(schemaName);
        const tableMeta = this.tableMetaMap.get(schemaName);

        if (!tableMeta) {
            if (EMBEDDED_SCHEMA_NAMES.has(schemaName)) {
                // Embedded schemas (Observation, Point, etc.) are stored as JSON on parent tables,
                // not as separate tables. Return an empty results proxy.
                return SqliteResultsProxy.create({
                    schemaName,
                    tableName: schemaNameToTableName(schemaName),
                    entityClass,
                    executeQuery: () => [],
                    hydrator: this.hydrator,
                    realmSchemaMap: this.realmSchemaMap,
                });
            }
            throw new Error(`SqliteProxy.objects: No table metadata found for schema "${schemaName}"`);
        }

        const resultsProxy = SqliteResultsProxy.create({
            schemaName,
            tableName: tableMeta.tableName,
            entityClass,
            executeQuery: this._executeQuery,
            hydrator: this.hydrator,
            realmSchemaMap: this.realmSchemaMap,
            queryCache: this._queryCache,
        });
        resultsProxy.setLogQueries(this.logQueries);
        return resultsProxy;
    }

    // ──── SQL-native query API (available to all rules via params.db) ────
    // All methods prefixed with "exec" to distinguish from the Realm-compatible API.
    // Usage in rules: if (params.db.isSqlite) { params.db.execQuery(...) }

    /**
     * Execute a raw SQL SELECT query and return plain row objects.
     * No entity hydration — returns flat objects with snake_case column names.
     * Only SELECT statements are allowed (prevents mutations from eval'd rules).
     *
     * @param {string} sql - SQL SELECT statement with ? placeholders
     * @param {Array} params - parameter values for ? placeholders
     * @returns {Array<Object>} - array of plain row objects
     */
    execQuery(sql, params = []) {
        const trimmed = sql.trim();
        if (!/^SELECT\b/i.test(trimmed)) {
            throw new Error('SqliteProxy.execQuery: Only SELECT statements are allowed');
        }
        return this._executeQuery(sql, params);
    }

    /**
     * Execute a SQL COUNT query and return the count as a number.
     * Convenience wrapper around execQuery for the common count pattern.
     *
     * @param {string} sql - SQL SELECT COUNT(*) statement
     * @param {Array} params - parameter values
     * @returns {number}
     */
    execCount(sql, params = []) {
        const rows = this.execQuery(sql, params);
        if (!rows || rows.length === 0) return 0;
        const firstRow = rows[0];
        const keys = Object.keys(firstRow);
        return Number(firstRow[keys[0]]) || 0;
    }

    /**
     * Count entities in a schema with an optional SQL WHERE clause.
     * Translates schema name to table name automatically.
     *
     * @param {string} schemaName - Realm schema name (e.g., "Individual")
     * @param {string} whereSql - SQL WHERE clause fragment (without "WHERE"), or empty
     * @param {Array} params - parameter values for ? placeholders
     * @returns {number}
     */
    execCountEntities(schemaName, whereSql = '', params = []) {
        const tableMeta = this.tableMetaMap.get(schemaName);
        if (!tableMeta) {
            throw new Error(`SqliteProxy.execCountEntities: No table metadata for "${schemaName}"`);
        }
        const where = whereSql.trim() ? ` WHERE ${whereSql}` : '';
        const sql = `SELECT COUNT(*) AS cnt FROM ${tableMeta.tableName}${where}`;
        const rows = this._executeQuery(sql, params);
        return (rows && rows.length > 0) ? Number(rows[0].cnt) || 0 : 0;
    }

    // Reads every record, so it must run on a separate connection: even async, it would hold this connection's lock for the whole scan.
    // existingColumns (table name -> Set of column names) leaves out what the database lacks; null when it has none of them.
    countObservationsAndPointsSql(existingColumns) {
        const valid = (col, expr) => `CASE WHEN json_valid(${col}) THEN ${expr} ELSE 0 END`;
        const objectsIn = (col) => valid(col, `CASE json_type(${col}) WHEN 'array' THEN json_array_length(${col}) WHEN 'object' THEN 1 ELSE 0 END`);
        const pointIn = (col, path) => valid(col, `CASE WHEN json_type(${col}, '${path}') = 'object' THEN 1 ELSE 0 END`);
        const tableReads = [];
        this.tableMetaMap.forEach(tableMeta => {
            const observationTerms = [], pointTerms = [];
            const columns = existingColumns && existingColumns.get(tableMeta.tableName.toLowerCase());
            _.forEach(tableMeta.embeddedProperties, (type, propName) => {
                const col = camelToSnake(propName);
                if (existingColumns && !(columns && columns.has(col.toLowerCase()))) return;
                if (type === "Observation") observationTerms.push(objectsIn(col));
                else if (type === "Point") pointTerms.push(objectsIn(col));
                else if (type === "SubjectLocation") pointTerms.push(pointIn(col, "$.coordinates"));
            });
            if (observationTerms.length === 0 && pointTerms.length === 0) return;
            const sum = (terms) => terms.length ? `COALESCE(SUM(${terms.join(" + ")}), 0)` : "0";
            tableReads.push(`SELECT ${sum(observationTerms)} AS observations, ${sum(pointTerms)} AS points FROM ${tableMeta.tableName}`);
        });
        if (tableReads.length === 0) return existingColumns ? null : "SELECT 0 AS observations, 0 AS points";
        return `SELECT COALESCE(SUM(observations), 0) AS observations, COALESCE(SUM(points), 0) AS points FROM (${tableReads.join(" UNION ALL ")})`;
    }

    /**
     * Look up an observation value from a JSON observations column.
     * Uses json_each() to search by concept UUID or name without hydration.
     *
     * @param {string} schemaName - Schema with observations column (e.g., "ProgramEnrolment")
     * @param {string} entityUuid - UUID of the entity row
     * @param {string} conceptNameOrUuid - concept name or UUID to find
     * @returns {*} parsed observation answer value, or null if not found
     */
    execFindObservationValue(schemaName, entityUuid, conceptNameOrUuid) {
        const tableMeta = this.tableMetaMap.get(schemaName);
        if (!tableMeta) {
            throw new Error(`SqliteProxy.execFindObservationValue: No table for "${schemaName}"`);
        }
        // Try as UUID first, then resolve name via concept table
        let conceptUuid = conceptNameOrUuid;
        const conceptRows = this._executeQuery(
            'SELECT "uuid" FROM concept WHERE "uuid" = ? OR "name" = ? LIMIT 1',
            [conceptNameOrUuid, conceptNameOrUuid]
        );
        if (conceptRows && conceptRows.length > 0) {
            conceptUuid = conceptRows[0].uuid;
        }
        const sql = `
            SELECT json_extract(obs.value, '$.valueJSON') AS value_json
            FROM ${tableMeta.tableName} AS t0,
                 json_each(t0."observations") AS obs
            WHERE t0."uuid" = ?
              AND json_extract(obs.value, '$.concept.uuid') = ?
            LIMIT 1
        `;
        const rows = this._executeQuery(sql, [entityUuid, conceptUuid]);
        if (!rows || rows.length === 0) return null;
        try {
            const parsed = JSON.parse(rows[0].value_json);
            return parsed.answer !== undefined ? parsed.answer : parsed;
        } catch (e) {
            return rows[0].value_json;
        }
    }

    /**
     * Execute a report card query: returns {primaryValue, lineListFunction}.
     * Count executes immediately via SQL. Line list is deferred — only hydrates
     * when the user taps the card.
     *
     * @param {string} countSql - SQL that returns a COUNT (e.g., "SELECT COUNT(*) FROM ...")
     * @param {Array} countParams - params for countSql
     * @param {string} listSql - SQL that returns uuid column (e.g., "SELECT i.uuid FROM ...")
     * @param {Array} listParams - params for listSql
     * @param {string} schemaName - Realm schema name for hydration (e.g., "Individual")
     * @returns {{primaryValue: number, lineListFunction: Function}}
     */
    execReport(countSql, countParams, listSql, listParams, schemaName) {
        const count = this.execCount(countSql, countParams);
        const self = this;
        return {
            primaryValue: count,
            lineListFunction: () => {
                const uuids = self.execQuery(listSql, listParams).map(r => {
                    const keys = Object.keys(r);
                    return r.uuid || r[keys[0]];
                });
                if (uuids.length === 0) return [];
                const CHUNK = 500;
                if (uuids.length <= CHUNK) {
                    const inClause = uuids.map(u => `"${u}"`).join(',');
                    return self.objects(schemaName)
                        .filtered(`uuid IN {${inClause}}`)
                        .withHydration({skipLists: true, depth: 1});
                }
                // For large result sets, chunk the IN clause to avoid SQLite limits
                let results = [];
                for (let i = 0; i < uuids.length; i += CHUNK) {
                    const chunk = uuids.slice(i, i + CHUNK);
                    const inClause = chunk.map(u => `"${u}"`).join(',');
                    const batch = self.objects(schemaName)
                        .filtered(`uuid IN {${inClause}}`)
                        .withHydration({skipLists: true, depth: 1});
                    results.push(...batch);
                }
                return results;
            }
        };
    }

    // ──── Entity CRUD operations ────

    /**
     * Create or update an entity in the database.
     *
     * @param {string} schemaName
     * @param {Object} object - entity or plain object
     * @param {string|boolean} updateMode - "never", "modified", "all", true, false, or Realm.UpdateMode enum
     * @param {Object} [options] - additional options
     * @param {boolean} [options.skipHydration=false] - skip post-INSERT re-read and hydration (use during bulk sync when return value is discarded)
     * @returns entity wrapped in entityClass
     */
    create(schemaName, object, updateMode = "never", options = {}) {
        const entityClass = this.entityMappingConfig.getEntityClass(schemaName);
        const tableMeta = this.tableMetaMap.get(schemaName);

        if (!tableMeta) {
            throw new Error(`SqliteProxy.create: No table metadata found for schema "${schemaName}"`);
        }

        // Unwrap entity if it's a PersistedObject
        const rawObject = (object && object.that) ? object.that : object;

        // Validate mandatory properties (same as RealmProxy)
        const mandatoryProps = this.entityMappingConfig.getMandatoryObjectSchemaProperties(schemaName);
        const saveKeys = Object.keys(rawObject);
        const shouldValidate = updateMode === "never" || updateMode === false ||
            _.intersection(mandatoryProps, saveKeys).length > 0;

        if (shouldValidate) {
            // Mandatory check first: reading a property fires any lazy list getter behind
            // it (EntityHydrator._defineLazyList), and doing that for every saved key would
            // put a query per unresolved list inside the caller's write transaction.
            const emptyMandatory = saveKeys.filter(key =>
                mandatoryProps.includes(key) && _.isNil(rawObject[key])
            );
            if (emptyMandatory.length > 0) {
                throw new Error(
                    `${emptyMandatory.join(",")} are mandatory for ${schemaName}, ` +
                    `Keys being saved - ${saveKeys.join(",")}. UUID: ${rawObject.uuid}`
                );
            }
        }

        // Flatten the entity for SQL storage
        const flatRow = this.hydrator.flatten(schemaName, {that: rawObject});

        // Determine SQL operation based on updateMode
        const shouldUpsert = updateMode === true || updateMode === "modified" || updateMode === "all";

        // Only columns present on the object AND backed by a real table column (absent
        // columns are omitted so a partial upsert leaves their existing DB values untouched).
        const columnsToInsert = this._presentColumns(tableMeta, flatRow);
        const valuesToInsert = columnsToInsert.map(c => flatRow[c]);

        if (columnsToInsert.length === 0) {
            throw new Error(`SqliteProxy.create: No valid columns to insert for ${schemaName}`);
        }

        const placeholders = columnsToInsert.map(() => "?").join(", ");
        const colList = columnsToInsert.map(c => `"${c}"`).join(", ");

        // No primary key, so nothing stops a second row for the same entity. For
        // EntityQueue, delete the existing row by entity_uuid first, keeping one row per
        // entity. Realm never did this: with no primary key it appends on every create,
        // and EntityQueueService dedups by entityUUID when it reads the queue. Only this
        // DELETE gives the guarantee. bulkCreate has no equivalent, and a no-PK table
        // without entity_uuid (BeneficiaryModePin) appends, so its callers keep it to one row.
        if (!tableMeta.primaryKey && flatRow.entity_uuid) {
            this._executeRaw(
                `DELETE FROM ${tableMeta.tableName} WHERE "entity_uuid" = ?`,
                [flatRow.entity_uuid]
            );
        }

        // Upsert SQL (present columns written incl. intentional nulls; ON CONFLICT vs
        // INSERT OR IGNORE) is identical to the batch path, so reuse _buildUpsertTemplate.
        // Strict create stays a plain INSERT so a duplicate PK still errors.
        const sql = shouldUpsert
            ? this._buildUpsertTemplate(schemaName, columnsToInsert).sql
            : `INSERT INTO ${tableMeta.tableName} (${colList}) VALUES (${placeholders})`;

        try {
            this._executeRaw(sql, valuesToInsert);
        } catch (e) {
            if (e.message && e.message.includes("FOREIGN KEY constraint failed")) {
                // Diagnose which FK is missing
                const fkColumns = tableMeta.getForeignKeyColumns();
                const missingFKs = [];
                fkColumns.forEach(col => {
                    const idx = columnsToInsert.indexOf(col.name);
                    const fkValue = idx >= 0 ? valuesToInsert[idx] : null;
                    if (fkValue != null) {
                        const refRows = this._executeQuery(
                            `SELECT "uuid" FROM ${col.fkTable} WHERE "uuid" = ?`, [fkValue]
                        );
                        if (!refRows || refRows.length === 0) {
                            missingFKs.push(`${col.name}=${fkValue} → ${col.fkTable} (NOT FOUND)`);
                        }
                    }
                });
                console.error(
                    `SqliteProxy.create FK error for ${schemaName} (uuid=${rawObject.uuid}):`,
                    missingFKs.length > 0 ? missingFKs.join("; ") : "all FKs exist — may be INSERT OR REPLACE cascade issue",
                    `\nAll FK values: ${fkColumns.map(col => {
                        const idx = columnsToInsert.indexOf(col.name);
                        return `${col.name}=${idx >= 0 ? valuesToInsert[idx] : 'N/A'} → ${col.fkTable}`;
                    }).join("; ")}`
                );
            }
            throw e;
        }

        // Return entity wrapped in entity class
        if (options.skipHydration) {
            return new entityClass(rawObject);
        }

        // Re-read from DB to get the canonical stored form
        if (tableMeta.primaryKey && rawObject.uuid) {
            const rows = this._executeQuery(
                `SELECT * FROM ${tableMeta.tableName} WHERE "${tableMeta.primaryKey}" = ?`,
                [rawObject.uuid]
            );
            if (rows.length > 0) {
                const hydrated = this.hydrator.eagerReferenceMode
                    ? this.hydrator.hydrate(schemaName, rows[0], {skipLists: true, depth: 1})
                    : this.hydrator.createLazyGroup(schemaName, rows).buildAt(0);
                return new entityClass(hydrated);
            }
        }

        return new entityClass(rawObject);
    }

    delete(objectOrObjects) {
        if (_.isNil(objectOrObjects)) return;

        const deleteOne = (obj) => {
            // Determine what we're deleting
            const data = obj.that || obj;

            // Find the schema name from the entity class or constructor
            const schemaName = this._findSchemaName(obj);
            if (!schemaName) {
                console.warn("SqliteProxy.delete: Could not determine schema for object", data);
                return;
            }

            const tableMeta = this.tableMetaMap.get(schemaName);
            if (!tableMeta) return;

            if (tableMeta.primaryKey && data[tableMeta.primaryKey]) {
                // Table has a primary key (e.g., uuid) — delete by PK
                this._executeRaw(
                    `DELETE FROM ${tableMeta.tableName} WHERE "${tableMeta.primaryKey}" = ?`,
                    [data[tableMeta.primaryKey]]
                );
            } else if (data.uuid) {
                // Fallback: try uuid even if not declared as PK
                this._executeRaw(
                    `DELETE FROM ${tableMeta.tableName} WHERE "uuid" = ?`,
                    [data.uuid]
                );
            } else {
                // No PK (e.g., EntityQueue) — delete by matching all column values
                const realmSchema = this.realmSchemaMap.get(schemaName);
                if (!realmSchema || !realmSchema.properties) {
                    console.warn(`SqliteProxy.delete: No schema properties for ${schemaName}`, data);
                    return;
                }
                const whereParts = [];
                const params = [];
                Object.keys(realmSchema.properties).forEach(propName => {
                    const value = data[propName];
                    if (value !== undefined && value !== null) {
                        const colName = camelToSnake(propName);
                        whereParts.push(`"${colName}" = ?`);
                        params.push(value instanceof Date ? value.getTime() : value);
                    }
                });
                if (whereParts.length === 0) {
                    console.warn(`SqliteProxy.delete: No column values to match for ${schemaName}`, data);
                    return;
                }
                this._executeRaw(
                    `DELETE FROM ${tableMeta.tableName} WHERE ${whereParts.join(" AND ")}`,
                    params
                );
            }
        };

        if (Array.isArray(objectOrObjects)) {
            objectOrObjects.forEach(obj => deleteOne(obj));
        } else if (objectOrObjects && typeof objectOrObjects[Symbol.iterator] === "function") {
            // Iterable (like Realm Results)
            for (const obj of objectOrObjects) {
                deleteOne(obj);
            }
        } else {
            deleteOne(objectOrObjects);
        }
    }

    deleteAllInSchema(schemaName) {
        const tableMeta = this.tableMetaMap.get(schemaName);
        if (!tableMeta) return; // embedded schemas have no table
        this._executeRaw(`DELETE FROM ${tableMeta.tableName}`);
    }

    objectForPrimaryKey(type, key) {
        const entityClass = this.entityMappingConfig.getEntityClass(type);
        const tableMeta = this.tableMetaMap.get(type);

        if (!tableMeta) {
            throw new Error(`SqliteProxy.objectForPrimaryKey: No table for "${type}"`);
        }

        const rows = this._executeQuery(
            `SELECT * FROM ${tableMeta.tableName} WHERE "${tableMeta.primaryKey}" = ?`,
            [key]
        );

        if (!rows || rows.length === 0) return null;

        if (this.hydrator.eagerReferenceMode) {
            // Eager path kept only as the parity tests' reference; remove once lazy hydration has proven out in the field.
            this.hydrator.beginHydrationSession();
            try {
                return new entityClass(this.hydrator.hydrate(type, rows[0], this.hydrator.getDefaultHydrationOptions()));
            } finally {
                this.hydrator.endHydrationSession();
            }
        }
        return new entityClass(this.hydrator.createLazyGroup(type, rows).buildAt(0));
    }

    // A batch's transaction stays open across op-sqlite's await, and any write() in that time rolls it back; work
    // that runs while the user keeps saving writes its batches in short synchronous transactions instead.
    async inShortTransactions(work) {
        this._shortTransactions = (this._shortTransactions || 0) + 1;
        try {
            return await work();
        } finally {
            this._shortTransactions -= 1;
        }
    }

    write(callback) {
        if (this._inTransaction) {
            // Already in a transaction — just run the callback
            return callback();
        }

        this._inTransaction = true;
        try {
            this._executeRaw("BEGIN TRANSACTION");
            const result = callback();
            this._executeRaw("COMMIT");
            return result;
        } catch (e) {
            try {
                this._executeRaw("ROLLBACK");
            } catch (rollbackError) {
                console.error("SqliteProxy.write: ROLLBACK failed", rollbackError);
            }
            throw e;
        } finally {
            this._inTransaction = false;
        }
    }

    /**
     * Write a copy of this database to config.path, encrypted with
     * config.encryptionKey if given, plaintext otherwise (KEY '' disables
     * SQLCipher on the attached database). Mirrors Realm's writeCopyTo contract.
     */
    writeCopyTo(config) {
        const targetPath = config && config.path;
        if (!targetPath) {
            throw new Error("SqliteProxy.writeCopyTo: config.path is required");
        }
        const keyHex = _.isNil(config.encryptionKey) ? "" : encryptionKeyToHex(config.encryptionKey);
        this._executeRaw("PRAGMA wal_checkpoint(TRUNCATE)");
        // sqlcipher_export inserts rows in sqlite_master order, which may put child
        // tables before their parents — FK enforcement must be off for the copy
        const fkRows = this._executeQuery("PRAGMA foreign_keys");
        const fkWasOn = fkRows.length > 0 && Number(Object.values(fkRows[0])[0]) === 1;
        this._executeRaw("PRAGMA foreign_keys = OFF");
        this._executeRaw("ATTACH DATABASE ? AS copy_target KEY ?", [targetPath, keyHex]);
        try {
            this._executeRaw("SELECT sqlcipher_export('copy_target')");
        } finally {
            this._executeRaw("DETACH DATABASE copy_target");
            if (fkWasOn) this._executeRaw("PRAGMA foreign_keys = ON");
        }
    }

    // ──── Properties ────

    get isInTransaction() {
        return this._inTransaction;
    }

    get path() {
        return this.db.getDbPath ? this.db.getDbPath() : "sqlite-db";
    }

    get schema() {
        return this.entityMappingConfig.getRealmConfig().schema;
    }

    get schemaVersion() {
        return this.entityMappingConfig.getSchemaVersion();
    }

    close() {
        if (this.db.close) {
            this.db.close();
        }
    }

    // Without statistics the planner searches child tables by `voided`, which nearly every row matches.
    optimize() {
        try {
            this.db.executeSync("PRAGMA optimize=0x10002");
        } catch (e) {
            General.logWarn("SqliteProxy", `PRAGMA optimize failed: ${e.message}`);
        }
    }

    // ──── Bulk operations for sync optimization ────

    /**
     * Build an UPSERT SQL template for a schema and a specific set of PRESENT columns.
     * Only present columns are written, so absent properties keep their existing DB
     * values (partial-update safety) while present columns — including intentional
     * nulls — are written verbatim. Templates are cached per present-column signature
     * so a homogeneous sync batch still shares one prepared statement.
     * @returns {{ sql: string, columnNames: string[] }}
     */
    _buildUpsertTemplate(schemaName, presentColumns) {
        const tableMeta = this.tableMetaMap.get(schemaName);
        if (!tableMeta) throw new Error(`No table metadata for schema "${schemaName}"`);

        const columnNames = presentColumns;
        const colList = columnNames.map(c => `"${c}"`).join(", ");
        const placeholders = columnNames.map(() => "?").join(", ");

        // No primary key means no conflict target. ON CONFLICT("uuid") named a column the
        // table does not have and SQLite rejected the whole statement (#2138). A plain
        // INSERT appends, so this template keeps no one-row-per-key rule; the DELETE in
        // create() is the only thing that does. Not INSERT OR IGNORE: that would also
        // swallow NOT NULL and foreign-key failures this path still wants to hear about.
        if (!tableMeta.primaryKey) {
            return {
                sql: `INSERT INTO ${tableMeta.tableName} (${colList}) VALUES (${placeholders})`,
                columnNames
            };
        }

        const pk = tableMeta.primaryKey;
        const updateCols = columnNames
            .filter(c => c !== pk)
            .map(c => `"${c}" = excluded."${c}"`)
            .join(", ");

        const sql = updateCols.length === 0
            ? `INSERT OR IGNORE INTO ${tableMeta.tableName} (${colList}) VALUES (${placeholders})`
            : `INSERT INTO ${tableMeta.tableName} (${colList}) VALUES (${placeholders})` +
                ` ON CONFLICT("${pk}") DO UPDATE SET ${updateCols}`;

        return {sql, columnNames};
    }

    /**
     * Columns to write for an entity: present on the flattened row AND backed by a real
     * table column, in table-column order. Absent columns are omitted so a partial upsert
     * leaves their existing DB values untouched. Shared by create() and bulkCreate() so
     * single-entity and batch writes select columns identically.
     */
    _presentColumns(tableMeta, flatRow) {
        return tableMeta.getColumnNames().filter(col => Object.prototype.hasOwnProperty.call(flatRow, col));
    }

    /**
     * Batch create/upsert entities using op-sqlite's executeBatch — ONE native call
     * for all entities instead of one per entity.
     *
     * @param {string} schemaName
     * @param {Array} entities - plain entity objects
     * @returns {Promise}
     */
    async bulkCreate(schemaName, entities) {
        if (!entities || entities.length === 0) return;

        const tableMeta = this.tableMetaMap.get(schemaName);
        if (!tableMeta) throw new Error(`No table metadata for schema "${schemaName}"`);

        // Cache one template per distinct set of present columns. Homogeneous batches
        // (the common case for sync) share a single template; only present columns are
        // written so absent properties never clobber existing values.
        const templateCache = new Map();

        const commands = entities.map(entity => {
            const rawObject = (entity && entity.that) ? entity.that : entity;
            const flatRow = this.hydrator.flatten(schemaName, {that: rawObject});
            const columns = this._presentColumns(tableMeta, flatRow);
            const signature = columns.join(",");
            let template = templateCache.get(signature);
            if (!template) {
                template = this._buildUpsertTemplate(schemaName, columns);
                templateCache.set(signature, template);
            }
            return [template.sql, template.columnNames.map(col => flatRow[col])];
        });

        const start = Date.now();
        if (this._shortTransactions > 0) {
            for (const chunk of _.chunk(commands, SHORT_TRANSACTION_ROWS)) {
                this.write(() => chunk.forEach(([sql, params]) => this._executeRaw(sql, params)));
                await new Promise((resolve) => setTimeout(resolve, 0));
            }
        } else {
            await this.db.executeBatch(commands);
        }
        const elapsed = Date.now() - start;

        if (elapsed > this.slowQueryThreshold) {
            General.logWarn("SqliteProxy", `bulkCreate ${schemaName}: ${entities.length} entities in ${elapsed}ms (${Math.round(elapsed / entities.length * 10) / 10}ms/entity)`);
        }
    }

    /**
     * Derive latest_entity_approval_status_uuid for the given parents from their
     * entity_approval_status rows. The Realm sync path refreshes this link by
     * re-saving parents via associateChild; the batch path skips parent re-saves
     * (FK-on-child lists need none), so the link is recomputed here in SQL.
     * Mirrors the model's maxBy(approvalStatuses, 'statusDateTime').
     */
    recomputeLatestEntityApprovalStatus(parentSchemaName, parentUuids) {
        if (_.isEmpty(parentUuids)) return;
        const tableMeta = this.tableMetaMap.get(parentSchemaName);
        if (!tableMeta) throw new Error(`SqliteProxy.recomputeLatestEntityApprovalStatus: No table metadata for "${parentSchemaName}"`);
        if (!tableMeta.getColumn("latest_entity_approval_status_uuid")) return;
        this.write(() => {
            _.chunk(parentUuids, 500).forEach(chunk => {
                const placeholders = chunk.map(() => "?").join(", ");
                this._executeRaw(
                    `UPDATE ${tableMeta.tableName} SET latest_entity_approval_status_uuid = (
                        SELECT uuid FROM entity_approval_status
                        WHERE entity_uuid = ${tableMeta.tableName}.uuid
                        ORDER BY status_date_time DESC LIMIT 1
                    ) WHERE uuid IN (${placeholders})`,
                    chunk);
            });
        });
    }

    // Straight UPDATE: create() would refuse a null in a mandatory link such as SubjectProgramEligibility.subject
    clearLinks(schemaName, columnName, uuids) {
        if (_.isEmpty(uuids)) return;
        const tableMeta = this.tableMetaMap.get(schemaName);
        if (!tableMeta || !tableMeta.getColumn(columnName)) throw new Error(`SqliteProxy.clearLinks: No column "${columnName}" on "${schemaName}"`);
        this.write(() => {
            _.chunk(uuids, 500).forEach(chunk => {
                const placeholders = chunk.map(() => "?").join(", ");
                this._executeRaw(`UPDATE ${tableMeta.tableName} SET "${columnName}" = NULL WHERE "${columnName}" IN (${placeholders})`, chunk);
            });
        });
    }

    // ──── Reference data cache ────

    /**
     * Populate reference data cache for fast FK resolution.
     * Call this after sync completes.
     *
     * @param {Array} cacheConfigs - array of {schemaName, depth, skipLists} objects.
     *   Order matters: cache dependencies first (e.g., Concept before Form).
     */
    buildReferenceCache(cacheConfigs) {
        this.hydrator.buildReferenceCache(cacheConfigs);
    }

    /**
     * Clear all reference data caches.
     */
    clearReferenceCache() {
        this.hydrator.referenceDataCache = {};
    }

    /**
     * Toggle shallow hydration for all queries on this connection. Used by
     * SyncService to bypass the deep batchPreload that would otherwise fire on
     * every findByKey("uuid", parentUuid) call from openchs-models'
     * fromResource. See EntityHydrator.setShallowMode for details.
     */
    setShallowMode(enabled) {
        this.hydrator.setShallowMode(enabled);
    }

    takeLazyStats() {
        return this.hydrator.takeLazyStats();
    }

    beginLazyScope() {
        this.hydrator.beginLazyScope();
    }

    endLazyScope() {
        this.hydrator.endLazyScope();
    }

    /**
     * Look up an entity by uuid from the in-memory reference data cache.
     * Returns the cached hydrated entity, or undefined if the schema has no
     * cache or the uuid isn't cached. Used by BaseService.findByKey to avoid
     * DB round-trips for reference entities (Concept, EncounterType, etc.)
     * during sync's fromResource calls (~15K concept lookups per 1000-entity page).
     */
    getCachedEntity(schemaName, uuid) {
        const cache = this.hydrator.referenceDataCache[schemaName];
        if (!cache) return undefined;
        const hydrated = cache.get(uuid);
        if (hydrated === undefined) return undefined;
        // Wrap in entity class — the cache stores plain hydrated objects from
        // buildReferenceCache, but callers expect class instances with methods
        // (e.g., Concept.isQuestionGroup used by assignObsFields in fromResource).
        const entityClass = this.entityMappingConfig.getEntityClass(schemaName);
        return entityClass ? new entityClass(hydrated) : hydrated;
    }

    // ──── Internal helpers ────

    _findSchemaName(obj) {
        // Try to get schema name from entity class
        if (obj.constructor && obj.constructor.schema && obj.constructor.schema.name) {
            return obj.constructor.schema.name;
        }

        // Try to find by iterating known schemas
        const data = obj.that || obj;
        if (data._schemaName) return data._schemaName;

        // If we have the entity class map, try to find a match
        for (const [schemaName, entityClass] of this.entityMappingConfig.schemaEntityMap) {
            if (obj instanceof entityClass) {
                return schemaName;
            }
        }

        return null;
    }
}

export default SqliteProxy;
