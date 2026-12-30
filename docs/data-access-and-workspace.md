# Working with application data

This guide explains how feature code should read, select, edit, and persist data after the account-workspace migration. It is the practical companion to [Domain and persistence](../ARCHITECTURE.md#domain-and-persistence).

The central rule is:

> Read the active account through workspace signals. Persist through `WorkspaceCommandBoundary` for ordinary user writes, or through `IndexedDbTransactionService` for infrastructure-owned atomic workflows. Publish one coherent committed workspace change only after the logical write commits.

## The data layers

| Layer | Owns | Does not own |
| --- | --- | --- |
| `ApplicationLifecycleService` | Startup, persistence readiness, the complete account catalog, usable accounts, application metadata | Active facility or feature selections |
| `AccountWorkspaceStore` | One atomic, readonly snapshot for the active account; validated selections; facility-derived collections; committed revision | IndexedDB writes or account switching |
| `AccountWorkspaceService` | Account loading and switching, selection by GUID, selection hints, hydration and committed refreshes | Business-form editing or object-store implementation |
| `WorkspaceCommandBoundary` | Pending-state tracking, stale-workspace guards, one committed publication, and one committed-change event per successful user operation | Direct repository writes, account selection, or domain validation beyond the supplied handler |
| IndexedDB services | Queries and persistence for their object store | Active UI collections, selections, navigation, notifications, or local-storage hints |
| `IndexedDbTransactionService` | Atomic operations across one or more stores | Calls to ordinary repositories inside its transaction |

## Decide which API to use

| Need | Use |
| --- | --- |
| Render the active account or account-owned data | `AccountWorkspaceStore` signals |
| Render data for the selected facility | A facility-derived workspace signal |
| Find active data and receive an editable copy | `AccountWorkspaceQueryService`, or clone a workspace entity |
| Change an active selection | `AccountWorkspaceService` with a GUID |
| Switch accounts | `AccountWorkspaceService.selectAccount(accountGuid)` |
| List all accounts, including deletion-marked accounts | `ApplicationLifecycleService.accountCatalog` |
| List accounts available for normal navigation | `ApplicationLifecycleService.usableAccounts` |
| Persist one user-initiated workspace write | `WorkspaceCommandBoundary.execute(...)` with the matching command handler |
| Commit one logical operation across stores | `IndexedDbTransactionService` |
| Query an inactive account for an infrastructure workflow | An indexed repository method scoped by account GUID |
| Refresh active state after a successful user change | Let `WorkspaceCommandBoundary` perform the committed publication |
| Republish data during hydration or repair without signaling a user change | `reloadActiveWorkspace(false)` |

## Reading active data

Inject the workspace store and expose its signals directly or derive new signals with `computed`. Do not subscribe to a repository to maintain a second component-owned copy.

```ts
import { Component, computed, inject } from '@angular/core';
import { AccountWorkspaceStore } from 'src/app/data/account-workspace/account-workspace.store';

@Component({
  selector: 'app-meter-summary',
  standalone: false,
  templateUrl: './meter-summary.component.html'
})
export class MeterSummaryComponent {
  private readonly workspace = inject(AccountWorkspaceStore);

  readonly account = this.workspace.account;
  readonly facility = this.workspace.selectedFacility;
  readonly meters = this.workspace.facilityMeters;
  readonly hasMeters = computed(() => this.meters().length > 0);
  readonly canEdit = this.workspace.canWrite;
}
```

The workspace publishes the account and every account-scoped collection in one state update. A component will not see a new account paired with the previous account's meters or reports.

Available account-scoped signals include facilities, meters and meter data, meter groups, predictors and predictor data, facility and account analyses, reports, custom factors, energy-use groups, and energy-use equipment. Prefer the derived signals such as `facilityMeters`, `facilityPredictors`, and `selectedFacilityReports` when the screen is scoped to the selected facility.

### Account catalog versus active account

Application-level account management uses `AccountCatalogCommands` for GUID-scoped deletion markers and detached-account backup dates. This command entry point requires persistence readiness, rejects overlapping workspace writes, and merges the latest durable account inside a native transaction. Active backup-date updates retain the workspace command boundary and committed patch publication. Catalog actions do not select an inactive account merely to write its metadata.

`ApplicationLifecycleService.reconcileAccountRemoval` clears matching active ownership/selection hints and refreshes the catalog without loading a replacement. `AccountDeletionQueue` starts marked-account processing in the v1 shell once the marked account is no longer the active owner; existing Settings reconciliation can finish selecting its replacement first. Eligibility is rechecked against current ownership after waiting for a prior cascade. `DeleteDataService` retains whether its cascade transaction committed: a post-commit catalog failure retries reconciliation without replaying deletion. A committed marker whose publication failed similarly retains a refresh-only receipt in the catalog command service.

The account catalog intentionally includes deletion-marked records because deletion and recovery workflows may need them. Normal navigation uses the filtered catalog.

```ts
private readonly lifecycle = inject(ApplicationLifecycleService);

readonly allAccounts = this.lifecycle.accountCatalog;
readonly selectableAccounts = this.lifecycle.usableAccounts;
```

Refresh the catalog after an account add, update, or delete:

```ts
await this.lifecycle.refreshAccountCatalog();
```

Refreshing the catalog does not replace the active workspace. If the active account was also changed, refresh both at the appropriate orchestration boundary. Catalog opening passes caller validity through lifecycle activation and workspace selection: obsolete reads cannot publish ownership, selection hints, or lifecycle readiness. Canceling an owned load restores the retained workspace without a new browsing session or error; newer selections, reloads, and clears take precedence.

When an account has just been created or imported and should immediately become active, use the lifecycle operation that keeps the catalog, workspace, and startup state consistent:

```ts
const account = await firstValueFrom(this.accountDbService.addWithObservable(newAccount));
await this.lifecycle.activatePersistedAccount(account.guid);
```

Do not replace this with separate catalog-refresh and workspace-selection calls. In an application that started without accounts, separate calls can leave the lifecycle in its `empty` state even though the new workspace has loaded.

## Treat workspace entities as readonly

Debounced analysis forms own their draft and save acknowledgement by account/analysis/group GUID. Track pending work from the first edit, including the typing pause, and never hydrate over newer input when an older save publishes. Bind dialog responses to the current edit revision and check it again after an awaited write before discarding or restoring controls. Finish the active editor before selection changes; route guards and in-place banner/footer actions use the same leave decision, and footer actions serialize saving through the final ownership or route change.

For queued analysis edits, capture the target account/analysis/group GUIDs and the intended changes at the user action. Resolve and merge the latest record inside the command's persistence callback using the focused `AnalysisCommandHandler` update methods. Constructing an entire replacement record before entering the queue can overwrite an earlier queued edit even though writes run serially. Do not resolve the target from the current selection after waiting, or reselect the old target after a save completes.

Workspace arrays and entities are exposed as readonly. The boundary is enforced by types and immutable publication, not by production deep-freezing. Never mutate an entity obtained from a workspace signal.

Incorrect:

```ts
const meter = this.workspace.selectedMeter();
meter.name = this.form.controls.name.value;
```

Create an editable copy instead. Use `structuredClone` when the record contains nested arrays or objects.

```ts
const selected = this.workspace.selectedMeter();
if (!selected) {
  return;
}

const draft = structuredClone(selected);
draft.name = this.form.controls.name.value;
if (draft.charges?.length) {
  draft.charges[0].name = 'Updated charge';
}
```

`AccountWorkspaceQueryService` provides common lookups and copy-producing helpers. Check the helper's contract: some return a shallow copied entity, while methods named `getAccount...Copy` use `structuredClone`. Explicitly deep-clone when editing nested state.

```ts
const meter = this.workspaceQuery.getMeterByGuid(meterGuid);
const meterData = this.workspaceQuery.getMeterData(meterGuid);
```

Do not add a query helper that stores another collection. It should derive its result from `AccountWorkspaceStore` each time.

## Changing selections

Selections are changed by GUID through `AccountWorkspaceService`. This validates that the entity belongs to the active account and, for facility-owned entities, to the selected facility.

```ts
private readonly workspaceService = inject(AccountWorkspaceService);

openFacility(facilityGuid: string): void {
  this.workspaceService.selectFacility(facilityGuid);
}

openMeter(meterGuid: string): void {
  this.workspaceService.selectMeter(meterGuid);
}

clearMeter(): void {
  this.workspaceService.selectMeter(undefined);
}
```

Changing facilities clears facility-owned selections such as meter, predictor, facility analysis, facility report, and energy-use selection. Account analysis and account report selections remain when still valid.

Do not write selection hints to local storage from a component or repository. The workspace service persists valid hints only after selection validation.

### Switching accounts

```ts
const result = await this.workspaceService.selectAccount(accountGuid);
if (result === 'superseded') {
  return; // A newer account request won the race.
}
```

Account switching is latest-request-wins. A stale request must not navigate, persist a hint, or assume that its account became active. During switching, the previous ready snapshot remains available for rendering, but `workspace.canWrite()` is false and account-dependent actions should be disabled.

Entity-selection commands form a reactive boundary: they do not expose their internal signal reads as dependencies of a calling `effect()`, and selecting the same GUID is a no-op. Route-driven effects may therefore derive a GUID and call `selectMeter`, `selectPredictor`, or another selection command without creating a read/write feedback loop.

## Persisting a single-record change

The safe order is:

1. Read or copy the current entity.
2. Build the updated record without mutating workspace state.
3. Await the repository write.
4. After it succeeds, publish one committed workspace change.

```ts
import { firstValueFrom } from 'rxjs';

async renameMeter(meterGuid: string, name: string): Promise<void> {
  const current = this.workspaceQuery.getMeterByGuid(meterGuid);
  if (!current) {
    throw new Error('The meter is not part of the active workspace.');
  }

  const updated = {
    ...current,
    name
  };

  await firstValueFrom(this.meterRepository.updateWithObservable(updated));
  await this.workspaceService.reloadActiveWorkspace(true);
}
```

If persistence fails, do not publish the draft or increment the committed revision. Report the failure and leave the current coherent snapshot in place.

The command boundary reloads by default after persistence. Use explicit patch publication only when the caller can provide a complete affected-record patch for the logical command. Keep the committed reload path for account switching, imports, repair, cascade deletes, bulk commands, and multi-store changes whose affected workspace records are not all known to the caller. Use explicit patch publication for bulk or multi-record commands only when the caller knows the complete affected set.

For an add, use the model's factory so required GUID relationships and defaults are created consistently:

```ts
async addMeter(): Promise<void> {
  const account = this.workspace.account();
  const facility = this.workspace.selectedFacility();
  if (!account || !facility) {
    throw new Error('An account and facility are required.');
  }

  const meter = getNewIdbUtilityMeter(
    facility.guid,
    account.guid,
    true,
    facility.energyUnit
  );

  await firstValueFrom(this.meterRepository.addWithObservable(meter));
  await this.workspaceService.reloadActiveWorkspace(true);
}
```

Cross-record relationships use GUIDs: `accountId` contains the account GUID, `facilityId` contains the facility GUID, and `meterId` contains the meter GUID. The numeric `id` is the local IndexedDB primary key and must not be substituted for these relationships.

## Multi-record and bulk changes

Publish once after the complete logical operation, not after every row or store.

```ts
async updateReadings(readings: readonly IdbUtilityMeterData[]): Promise<void> {
  for (const reading of readings) {
    await firstValueFrom(
      this.meterDataRepository.updateWithObservable(structuredClone(reading))
    );
  }

  await this.workspaceService.reloadActiveWorkspace(true);
}
```

The example is suitable only when independent per-record commits are acceptable. If the operation must be all-or-nothing, use a native transaction.

```ts
await this.transactions.runTransaction(
  ['utilityMeter', 'utilityMeterData'],
  'readwrite',
  async transaction => {
    await transaction.put('utilityMeter', updatedMeter);
    for (const reading of updatedReadings) {
      await transaction.put('utilityMeterData', reading);
    }
  }
);

await this.workspaceService.reloadActiveWorkspace(true);
```

Every participating store must be declared in `runTransaction`. Inside its callback, use only the supplied transaction context. Calling `meterRepository.updateWithObservable(...)` there would open a separate IndexedDB transaction and break atomicity.

Account and facility cascade deletes already use `IndexedDbCascadeDeleteService`; extend those infrastructure-owned transactions rather than rebuilding cascades in a component.

## Committed refreshes and backups

`reloadActiveWorkspace(true)` means that a logical persistence operation committed and the active workspace should be rebuilt from IndexedDB. It atomically reloads all active-account collections, preserves only still-valid selections, increments the revision once, and publishes `committedRevision`.

`WorkspaceCommandBoundary` reloads committed workspace data after persistence by default. A committed patch updates the active snapshot in memory, preserves only still-valid selections, increments the revision once, and publishes `committedRevision` without reloading every account-scoped collection. Untouched collections retain their readonly references so consumers can avoid recomputing from unchanged inputs. Use `publication: { mode: 'patch', buildPatch: ... }` only when the command owns the full affected-record set. If patch validation fails, the boundary falls back to the committed reload path.

Automatic backups observe committed revisions. Therefore:

- Publish one committed workspace change after a successful logical change.
- Do not publish a committed workspace change after a failed or rolled-back operation.
- Do not publish a committed change for selection-only changes.
- Do not publish once per collection in a multi-collection workflow.

`reloadActiveWorkspace(false)` is for hydration or repair that must not represent a new user change, such as startup selection repair. It replaces the snapshot without incrementing the revision or scheduling a backup. New user-initiated write paths should normally use `true`.

## Backup workflows and services

Backup code is centered under [`src/app/data/backup/`](../src/app/data/backup). Use the coordinators there as workflow boundaries instead of assembling or restoring backup files from components.

The two main flows are:

```text
Workspace snapshot -> backup builder -> serializer -> browser download or Electron file gateway
Backup file -> parse -> validate -> migrate -> compare -> user decision -> transactional import -> workspace publication
```

| Need | Use |
| --- | --- |
| Download the active account backup | `BackupExportCoordinator.exportActiveAccount(...)` |
| Download an inactive account backup | `BackupExportCoordinator.exportAccountByGuid(...)` |
| Download one active-workspace facility backup | `BackupExportCoordinator.exportFacility(facilityGuid)` |
| Build a backup object without downloading it | `BackupExportCoordinator.buildActiveAccountBackup()`, `buildAccountBackupByGuid(...)`, or `buildFacilityBackup(...)` |
| Parse, migrate, validate, and normalize incoming JSON | `BackupImportCoordinator.prepareTextBackup(...)` or `prepareParsedBackup(...)` |
| Compare a prepared account backup with current data | `BackupImportCoordinator.comparePreparedAccountBackup(...)` |
| Import or replace an account or facility | `BackupImportCoordinator` |
| Write, read, or inspect Electron backup files | `ElectronBackupFileGateway` through `AutomaticBackupsService` or the Electron backup UI |

Manual exports should flow through `BackupExportCoordinator`. The coordinator reads one coherent workspace snapshot. Active-account and facility exports use `AccountWorkspaceStore.snapshot()`. Inactive-account exports use `AccountWorkspaceLoaderService.load(accountGuid)` so exporting an account from account management does not switch the active account. `WorkspaceBackupSnapshotBuilder` owns the JSON shape, data version, account/facility filtering, machine-local account-field removal, and trimmed derived fields. `JsonBackupSerializer` and `BrowserBackupDownloadService` own file names, JSON serialization, ZIP creation, and browser downloads.

Production v1 header and Settings actions share [`ManualBackupDownloadService`](../src/app/v1/shared/backup/manual-backup-download.service.ts). It flushes registered pending edits before snapshot capture, prevents duplicate requests, and cancels preparation when the account is superseded. `deliverToBrowser` accepts an optional `AbortSignal`, checked before delivery and after asynchronous ZIP generation. The header always downloads the entire account as JSON, even on facility routes; Settings also offers account ZIP and facility-only JSON.

Account and facility Settings forms register their saved baseline and save callback through `SettingsDetailBase.trackSettingsForm`. Backup flushing cancels the debounce, awaits in-flight saves, and requires a valid, fully saved draft before capture. Failed or invalid drafts remain editable and block export. Same-scope workspace refreshes preserve unresolved drafts, including edits made while a ZIP is preparing; changing account/facility scope hydrates the new entity. Only a successful form save advances its baseline, and destroying the editor unregisters it.

After account download initiation, the v1 workflow records the initiation time in the existing local `IdbAccount.lastBackup` through the command boundary, merging the latest account inside the queued operation and refreshing the catalog. Facility downloads do not reset it. Export failures leave the date unchanged; date-recording failures after initiation are reported separately. Browser delivery does not prove that the file was saved to disk. The date remains excluded from backup files and stripped on import. The header reminder uses local calendar days: neutral through six days, amber from seven days, and a stronger warning from thirty days; missing or invalid dates start amber. It refreshes at midnight and when returning to the application.

Account Settings → Backup offers **Export for production** during the v1 pilot. It saves pending edits and builds a separate account JSON file for VERIFI 0.16.4-beta (backup data version 1). The review describes omissions and report settings that need to be selected again in production. Broken reading or required record links stop the download. The production export leaves the full-backup reminder in place. Full v1 and automatic backups retain v1 content and continue to use the current backup data version.

In production, use whole-account restore to bring over account analyses and reports and preserve banked analysis links. Selective restore transfers facility records. Production keys replacement choices by name, so give same-name source facilities unique names before selective restore. Replace only a uniquely named destination facility, then review its account analysis and report selections. Use Create New if the destination name is shared. Home dashboards, saved visualizations, and v1-only settings stay in the full backup. Remove the pilot export once production supports restoring the full v1 backup.

Facility floor area is stored in square feet in `IdbFacility.size` for reports and exports. Facility reads, writes, and backup preparation normalize legacy numeric text to square feet at data version 2. Profile and reports treat unreadable historical values as unavailable. Those values are preserved in storage and backups until replaced. The optional `floorAreaUnit` is a facility Profile preference shared by company and facility v1 backups. The production export carries the square-foot value and omits the display preference.

Manual imports should flow through `BackupImportCoordinator`. First prepare the file with `prepareTextBackup` or `prepareParsedBackup`; preparation clones the file, verifies the VERIFI envelope, treats missing `dataVersion` as version `0`, rejects future versions, runs ordered data migrations, removes machine-local account backup fields, and validates core GUID relationships. After that, use the coordinator method for the requested workflow: `importNewAccount`, `replaceActiveAccount`, `importNewFacility`, `replaceFacility`, or `importSelectedFacilities`. These methods preserve the existing loading, analytics, delete-suspension, workspace refresh, account activation, and selection behavior.

`BackupImportCommandService` is the low-level persistence writer for prepared backup files. It remaps GUID relationships and writes the participating records in native IndexedDB transactions. Do not call it from UI code and do not bypass preparation. If a new backup restore path is needed, add a focused method to `BackupImportCoordinator` so validation, transaction usage, refresh behavior, and selection behavior stay in one place.

When a predictor reading has valid account and facility ownership but its predictor identifier is missing, malformed, or points to a predictor absent from the file, preparation omits that reading. Links to a known predictor in another facility and readings with invalid ownership still fail validation. V1 account and facility panels show how many readings will be skipped before confirmation. The shared coordinator also sends a legacy toast after successful restore, counting only the facilities restored.

Saved visualizations participate in snapshots, migration recovery, exports and transactional restores. Missing backup collections default to empty. Account backups include all owned definitions; facility backups/extraction include only definitions scoped to that facility. Typed source mappings never substitute names, and unmapped sources remain durably blocked through repeated transfers. Unsupported payloads remain isolated and retain ordered transfer context. The import coordinator exposes account-scoped visualization summaries for presentation after restore. Facility replacement removes the old facility's definitions even when the incoming backup has none. The global backup data version deliberately remains unchanged, so older releases can omit visualizations when importing new backups; see the [persistence specification](v1-visualization-persistence.md).

Energy Uses permits existing equipment whose energy-use or optional meter group is missing. Backups retain those nonempty GUID references and all equipment history; only references to included groups are remapped. Preparation rejects malformed links and known cross-owner references, and defaults absent/null optional meter links to `[]`. Import rejects an unresolved reference that collides with any stored group in the corresponding store; the native writer checks this inside the restore transaction before imported records are added. Snapshot export validates known ownership before facility filtering. No replacement group is synthesized and no unresolved relationship is silently removed.

`BackupDataService` still contains legacy compatibility paths from the pre-coordinator flow. Do not add new consumers of those legacy import or direct-download methods. New code should inject the coordinator, builder, serializer, or gateway that owns the needed responsibility directly.

Automatic Electron backups are coordinated by `AutomaticBackupsService`. `ApplicationLifecycleService` initializes Electron backup metadata and then starts observing after startup has published usable workspace state. The service only reacts to `committedRevision`, so hydration, startup repair, selection changes, failed writes, and account switches do not create backup writes. When a committed revision lands for an account with `dataBackupFilePath`, the service debounces briefly, builds an account backup through `BackupExportCoordinator`, writes through `ElectronBackupFileGateway`, and records the latest `dataBackupId` in the `electronBackups` store.

Electron backup file access must stay behind `ElectronBackupFileGateway`. Renderer code should not call Electron IPC backup channels directly. The gateway owns request/response error handling for choosing a path, checking existence, reading, and writing. `AutomaticBackupsService` uses account-session tokens so account switches cancel stale inspections and saves; it also queues one follow-up save when a newer committed revision arrives during an active write.

### Migration-failure recovery snapshots

If startup fails while running record migrations, `MigrationRecoveryService` reads `application` and every migration store in one readonly native transaction. It creates an ordinary JSON support snapshot of the current records. The snapshot is intentionally not a `BackupFile`; never route it through normal import or add a raw database restore path.

Electron writes the snapshot through `ElectronBackupFileGateway`, while browser delivery uses a Blob download. A successful export enables the session-only, two-step database reset action. Support should repair the snapshot outside the application and return one normal, prepared account backup per account for import into an empty database.

Conflict review compares the prepared file's `dataBackupId` with the account's `electronBackups` registry entry. A missing registry entry or mismatched ID means the selected file may not reflect the latest known saved state for that account. Missing files, invalid files, future-version files, and write failures should be surfaced through the automatic-backup service so each issue is warned once per account session.

## Querying repositories directly

Repository reads are appropriate when the data is not the active UI workspace or when infrastructure needs a targeted IndexedDB query. Prefer indexed, relationship-specific methods:

```ts
const meters = await this.meterRepository.getAllAccountMeters(accountGuid);
const facilityMeters = await this.meterRepository.getStoredFacilityMeters(facilityGuid);
const meter = await this.meterRepository.getStoredByGuid(meterGuid);
```

Avoid `getAll()` followed by in-memory filtering when an account, facility, GUID, meter, predictor, group, or energy-use index can answer the query. Never publish an inactive account's query result into the active workspace.

Object-store repositories must remain persistence-only. Do not add:

- `BehaviorSubject` or writable signal collections;
- selected-entity state;
- constructor initialization that queries data;
- navigation, modal, loading, toast, backup, or local-storage behavior;
- dependencies on another repository's selected entity.

Put reusable write orchestration in a focused feature service while the #2577 typed write boundary is being developed.

## Loading, errors, and write availability

Use `workspace.canWrite()` to disable active-account edits while the workspace is loading, switching, idle, or in an unrecoverable error state. Account-management operations that do not require an active workspace should instead depend on lifecycle persistence readiness.

Always await persistence and refresh operations. Use `try/finally` for feature loading state so failures cannot leave the interface permanently disabled.

```ts
async save(): Promise<void> {
  this.loadingService.setLoadingStatus(true);
  try {
    await this.persistChanges();
    await this.workspaceService.reloadActiveWorkspace(true);
  } catch (error) {
    this.notifications.showToast(
      'Save failed',
      'Your changes were not published. Please try again.',
      10000,
      false,
      'alert-danger'
    );
    throw error;
  } finally {
    this.loadingService.setLoadingStatus(false);
  }
}
```

If account switching fails, `AccountWorkspaceService` restores the previous ready snapshot and exposes a recoverable workspace error. Callers should not clear or reconstruct the workspace themselves.

## Common mistakes

Avoid these old or unsafe patterns:

```ts
// Do not read active UI data from a repository subject.
this.meterRepository.allMeters.getValue();

// Do not mutate an entity from a readonly signal.
this.workspace.selectedFacility().name = 'Changed';

// Do not maintain another facility-scoped copy via repository queries.
this.meters = await this.meterRepository.getStoredFacilityMeters(facilityGuid);

// Do not publish several revisions for one logical operation.
await this.workspaceService.reloadActiveWorkspace(true);
await this.workspaceService.reloadActiveWorkspace(true);

// Do not use a numeric local ID for a domain relationship.
newMeter.facilityId = facility.id;
```

Also avoid injecting a repository when the component only reads workspace data. This creates misleading dependencies and makes persistence-only services look like state owners.

## Testing data workflows

Use the lowest-cost test that protects the changed contract:

- Fast store tests for atomic publication, derived collections, readonly-copy behavior, and selection validation.
- Fast service tests for latest-request-wins switching, failed-switch recovery, preservation of valid selections, and one committed revision.
- Fast repository tests for mapping, defaults, and persistence calls that do not require a browser.
- Chromium `*.browser.spec.ts` tests for real IndexedDB indexes, transactions, migrations, reopening, cascade deletion, and account isolation.
- Backup tests for hydration suppression, one committed change, debounced bursts, failed operations, and switching accounts.

A write-workflow test should normally verify the ordering explicitly:

```ts
expect(repository.updateWithObservable).toHaveBeenCalledWith(expectedRecord);
expect(workspaceService.reloadActiveWorkspace).toHaveBeenCalledOnce();
expect(workspaceService.reloadActiveWorkspace).toHaveBeenCalledWith(true);
```

Also cover the failure path: a rejected repository write must not call the workspace refresh.

## Review checklist

Before submitting a data-related change, confirm:

- Active UI reads come from workspace or lifecycle signals.
- Editable records are copied before modification.
- GUID ownership is preserved across account, facility, and child records.
- Persistence completes before workspace publication.
- One logical commit produces one committed publication.
- Hydration and selection changes do not produce committed revisions.
- Multi-store atomic work uses only the transaction context.
- Repositories remain persistence-only.
- Account catalog and active workspace refreshes are both handled when required.
- Tests cover failure behavior and the appropriate browser persistence boundary.
- Persisted-shape changes consider migrations, imports, exports, and older backups.

## Legacy analysis editing and asynchronous work

V0 analysis forms keep local account/analysis/group drafts, silently hydrate, and coalesce typing for 300 ms with one save in flight. Valid pending edits flush on routed exits; invalid/failed drafts use the existing leave decision and browser close warns about pending work. Owner switches in analysis banners/footers and the evaluation header navigate before changing workspace ownership, preserving the old editor on cancellation. Account evaluation switches pass session-only `workspaceAccountGuid` navigation state to the readiness guard.

Capture owning GUIDs and field intentions before queueing edits. `AnalysisCommandHandler` reads the latest committed target inside persistence, merges only intended fields and predictor edits by GUID, and preserves unrelated groups/assignments. Acknowledgement reconciles valid selections without reselecting an analysis/group the user has left. Bind leave decisions to owner and edit revision and recheck after an awaited write; newer typing invalidates an old Save/Discard choice. Serialize footer actions through saving and the final ownership/navigation change. Explicit source/site edits reconcile banking against eligible local targets; incompatible stored banking remains recoverable without hydration writes.

A failed Setup save retains field intentions for the same live owner; retry reads current controls. Model generation has one owner/request, clears busy state when ownership changes, and rechecks current selection/configuration both on completion and inside the persistence queue. Accepted regeneration/inspection selection writes the model ID, model, year, constant, and predictor coefficients together. Do not let a late acknowledgement republish captured candidates over newer configuration.

Legacy calendarization compares full captured numerical inputs: analysis/report-only commits retain matching ready/running coverage while updating its snapshot association; meter/settings changes invalidate it. Validation still uses the latest committed analysis. Import/account switching cancels jobs and clears published results; late replies require the active account session, current request and compatible inputs. Other snapshot-bound jobs also validate their captured revision/snapshot. Pending/error checks do not unmount editable controls or navigation. Group annual/monthly views observe committed selected-group inputs while mounted, clear obsolete output and cancel stale requests. V0 account results likewise clear old result subjects on input/analysis changes. Retry rebuilds from current inputs without persistence; the shared Worker timeout/lifecycle remains defined by [architecture](../ARCHITECTURE.md#calculations-workers-and-reports).
