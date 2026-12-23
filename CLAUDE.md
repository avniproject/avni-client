# Avni Client

React Native Android app for the [Avni](https://avni.readme.io/) field data collection platform.

## Prerequisites

- **Node 20** (see `.nvmrc`). The shell default may be older — always ensure Node 20 is active before running commands:
  ```
  source ~/.nvm/nvm.sh && nvm use 20
  ```
- **Java 17**
- **Android SDK** with build-tools 35.0.0, NDK 27.1.12297006

## Project Structure

- Monorepo root: `./`
- Main app package: `packages/openchs-android/`
- Android native code: `packages/openchs-android/android/`
- Patches (patch-package): `packages/openchs-android/patches/`
- Makefile at root includes makefiles from `makefiles/` dir

## Common Make Commands

All commands run from the repo root.

### Development Workflow

| Command | Description |
|---|---|
| `make deps` | Install npm dependencies, apply patches, run prebuild |
| `make run_packager` | Start the Metro bundler |
| `make run-app` | Build debug APK, install on device, and launch (dev environment) |
| `make run-app-prerelease-dev` | Build and install against the prerelease backend |
| `make run-app-staging-dev` | Build and install against the staging backend |
| `make run-app-prod-dev` | Build and install against the production backend |
| `make uninstall-apk` | Uninstall the app from the connected device |
| `make clear_app_data` | Clear app data without uninstalling |
| `make restart-app` | Force-stop and relaunch the app |

### Build

| Command | Description |
|---|---|
| `make build_app` | Run `./gradlew assembleDebug` |
| `make clean_app` | Run `./gradlew clean` |
| `make build` | Full build: install deps + assemble debug APK |
| `make create_apk flavor=X` | Build release APK for a flavor |
| `make create_bundle flavor=X` | Build release AAB for a flavor |

Flavors: `generic`, `lfe`, `sakhi`, `gramin`, `lfeTeachNagaland`, `lfeTeachNagalandSecurity`

### Testing

| Command | Description |
|---|---|
| `make test` | Run Jest unit tests (runs `setup_hosts` + `as_dev` first) |

### Logging

| Command | Description |
|---|---|
| `make log` | Stream React Native logs from device |
| `make log_error_only` | Stream only error-level logs |
| `make log_info` | Stream info-level and above logs |
| `make log_all` | Stream all adb logs |
| `make clear-log` | Clear adb log buffer |

### Database

| Command              | Description |
|----------------------|---|
| `make get_db_force`  | Pull Realm DB from device to `../db/` |
| `make put_db`        | Push Realm DB from `../db/default.realm` to device |
| `make rm_db`         | Remove local copy of the DB |
| `make get_sqlite_db` | Pull SQLite DB (+ WAL/SHM) from device to `../db/avni_sqlite.db` |

#### Compare Realm Databases

Compare two Realm database files for schema and data differences (schema version, object types, row counts including embedded objects, and property differences):

```
source ~/.nvm/nvm.sh && nvm use 20
node packages/openchs-android/src/utility/compareRealmDatabases.js <realmFileA> <realmFileB>
```

Must be run from the repo root so that the `realm` module resolves correctly.

#### Compare Realm and SQLite Databases

Compare a Realm database with a SQLite database for row count differences, sync status, and missing data:

```
source ~/.nvm/nvm.sh && nvm use 20
node packages/openchs-android/src/utility/compareRealmAndSqlite.js <realmFile> <sqliteFile>
```

Example:
```
node packages/openchs-android/src/utility/compareRealmAndSqlite.js ../db/default.realm ../db/avni_sqlite.db
```

To pull both databases from device:
```
make get_db_force              # Realm → ../db/default.realm
make get_sqlite_db             # SQLite → ../db/avni_sqlite.db
```

### Diagnosing Native Crashes

The app closing mid-use with no JS error in the adhoc-dump log (the next line is `BeanRegistry ... Initialisation completed`) points to a native crash. Bugsnag reports native crashes, ANRs and Java crashes only from 18.4 (#2259); for earlier releases, Play Console → Android vitals has the backtrace for Play installs.

Name the frames of a Play/tombstone backtrace:
```
scripts/symbolicate_native_crash.py crash.txt --symbols native-debug-symbols.zip     # releases from 18.4: zip is a CI artifact of the live/prerelease job
scripts/symbolicate_native_crash.py crash.txt --local-realm --reference <CI librealm.so>   # older releases, librealm frames only
```
Releases before 18.4 shipped `librealm.so` stripped of symbols (Realm's own POST_BUILD strip, now removed by `patches/realm+12.14.2.patch`). `--local-realm` builds Realm's release lib locally: realm-core is prebuilt in npm, so the code layout matches CI even though the BuildId differs. `--reference` checks bytes around each pc against the CI copy. CircleCI API v2 lists job artifacts for avni-client without a token.

Check crash reporting on a device with `make bugsnag-device-check` (an emulator running; `SKIP_BUILD=1` reuses the installed debug build). It builds the generic debug APK with the staging release stage and its JS inside (Metro not needed), points Bugsnag at a local receiver, sets off a native crash, a Java crash (with Android's crash dialog forced on for that case, then the setting put back), a freeze, a JS crash, a logged error and an unhandled promise rejection, and prints the expected and received reports with PASS or FAIL. Run it after changing Bugsnag, React Native, `BugsnagInitializer`, `bugsnag.js` or `ErrorHandler`; CI runs only the JS tests, so nothing else notices when crash reporting breaks. The triggers exist only in debug builds (`android/app/src/debug`, and `src/utility/debug/CrashCheck.js` behind `__DEV__`), so release builds still need the checks on prerelease.

### SQLite Migrations

| Command | Description |
|---|---|
| `make migration_generate name=X` | Generate a new migration after schema changes |
| `make migration_bundle` | Re-bundle drizzle migrations into JS module |
| `make migration_export_schema` | Verify DrizzleSchemaExport table count |
| `make get_sqlite_db` | Pull SQLite DB from device to `../db/` |

### Cleanup

| Command | Description |
|---|---|
| `make clean_env` | Remove node_modules and clean build artifacts |
| `make clean_all` | Full clean: node_modules, packager cache, and bundle |
| `make clean_packager_cache` | Clear Metro/watchman caches |
| `make renew_env` | Full clean + fresh dependency install |

## Workflow

- **Do not commit eagerly.** Wait for the user to test changes on-device and confirm correctness before creating commits. Only commit when explicitly asked.

## GitHub Board

Board: https://github.com/orgs/avniproject/projects/2 (Avni Product, project #2)

Move cards with `scripts/board.sh <action> <issue> [issue2 ...]`. When the user says things like "pickup 1866" or "mark 1861 as done", use this script.

| Action | Transition |
|---|---|
| `pickup` | Ready → In Progress |
| `submit` | In Progress → Code Review Ready |
| `review` | Code Review Ready → In Code Review |
| `cr-comments` | In Code Review → Code Review with Comments |
| `qa-ready` | In Code Review → QA Ready |
| `done` | → Done |

Any status slug works directly too (e.g. `qa-failed`, `hold`, `in-qa`).

Multiple issues: `./scripts/board.sh pickup 1861 1862 1863`

Requires `project` scope on the gh token — if the mutation fails with a scope error, ask the user to run `gh auth refresh -s project`.

## Workflow

- **Do not commit eagerly.** Wait for the user to test changes on-device and confirm correctness before creating commits. Only commit when explicitly asked.
- **Commit message format:** `#<card-number> | One-line summary`, followed by optional details. Always ask for the card number if not clear from context.
- **Keep commit messages terse.** One-line summary + a short body (a few bullets at most) explaining *why*, not *what*. The diff already shows what changed. No phase-by-phase narration, no restatement of the spec, no roadmap of future work.
- **Always ask before pushing.** Never push to remote without explicit confirmation.

## Code Style

- **No verbose method docstrings or block comments.** Don't preface a method with a paragraph explaining what it does — well-named identifiers do that already. Only add a comment when the *why* is non-obvious (a hidden constraint, a workaround for a specific bug, behavior that would surprise a reader). One short line; never a multi-line block.
- Don't reference the current task, ticket, or phase in comments ("added for #1933 Phase 7", "see review #4") — that belongs in the PR description and rots as the code evolves.

## Key Technical Details

- React Native 0.77.3, React 18.3.1
- Realm 12.14.2 (exact version — do NOT use ^)
- Hermes JS engine enabled
- AGP 8.7.2, Gradle 8.10.2, Kotlin 2.0.21
- compileSdk/targetSdk 35, minSdk 24
- `postinstall` runs `patch-package && npx jetify`
