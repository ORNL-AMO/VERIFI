# V1 workspace architecture

Current reference for shell context, navigation, shared inventories, and workspace interaction lifetimes. Read the relevant section for the affected behavior. Feature editing belongs to [Data editing](v1-data-editing-architecture.md), equipment workflows to [Energy Uses](v1-energy-uses-architecture.md), analysis ownership to [account analysis](v1-account-analysis-architecture.md), and findings to [validation rules](v1-data-validation-rules.md).

## Routes and accepted context

Root routing opens `/v1`; legacy public URLs remain under the v0 shell. V1 uses feature-owned NgModules and routes. Pure route types, parsers, explicit-ID builders, inventory recognition, and scope serialization live in [`workspace-route.ts`](../src/app/v1/routing/workspace-route.ts). They must not read workspace state or import runtime shell services.

[`WorkspaceContextService`](../src/app/v1/shell/workspace-context.service.ts) owns an atomic previous/current URL pair, accepted route identity and motion, and readonly committed ownership, resource, scope, and count projections. Only successful `NavigationEnd` advances that URL pair. Context does not navigate or write data. `WorkspaceNavigationService` owns guarded shell commands, destination policy, invalid-scope cleanup, and panel state; its instance builders delegate to pure route functions. Support-panel presentation is a pure projection, while status evaluation retains its own lifetime.

Portfolio inventory scope comes from validated `?facility=<guid>`; absence means All facilities. Scope is independent of durable selection hints and route ownership. Facility workbenches show their owner; account-owned workbenches show All facilities. Normalize an unavailable inventory scope only after account readiness, with explanatory feedback; never choose an arbitrary facility. Rejected or failed navigation preserves the accepted context and motion.

The portfolio chooser keeps a permanent All facilities choice, committed portfolio ordering, name/location search, keyboard access, and distinct no-facilities/no-matches states. The account-name action clears scope through guarded navigation; the VERIFI brand opens Home for account selection. Explicit Facilities navigation clears scope. The Data rail opens Facilities at All facilities and scoped Meters under a named facility. Account/facility breadcrumbs and sidebar tools use the same effective context. Named scope excludes account-owned Analysis and Reports even when those records reference that facility.

Path exits from Data inventory leaves and Analysis use registration-backed leave protection, including sibling/history navigation while parent drawers are active. Query-only transitions retain their scope policy and unavailable-scope normalization. Reports keeps its own leave protection. Shell account/scope actions and route guards resolve asynchronous editor preflights before another account can publish. Data editing policies remain feature-owned.

Async completions check captured ownership and component lifetime before navigation, output, error, or focus effects. Durable commits are not undone when their view disappears. Successful creation/copy releases blocking state, closes the parent drawer, then opens the committed record; failed navigation must not offer to create it again.

## Info pages

Info follows Upload in the primary rail. Its section navigation lists About, Feedback, Acknowledgments, and Privacy; Help remains outside this section. Welcome exposes the same four pages through its Info group.

Public `/v1/info/<page>` routes require no active workspace. Account and facility workspace routes append `/info/<page>` and render the same content within the workspace shell. Bare and unknown Info paths open About. Account Info is exempt from single-facility canonicalization and never initializes analysis pairs.

Workspace entry uses the effective account/facility context and captures the accepted source URL as `returnUrl`, retaining scope, query parameters, and fragment across Info pages and refreshes. Return destinations must be local, non-Info workspace routes owned by the committed account; invalid origins fall back to owner Home. Existing destination recovery handles removed resources. Changing facility scope retains the Info page and clears its previous origin. Entry and return retain normal editor leave protection.

## Application account management

The Account portfolio card on `/v1` opens `/v1/manage-accounts`. This application-level route requires persistence readiness, not a hydrated account workspace, and remains usable after workspace-loading failure. Its catalog shows account type, active ownership, and locally recorded backup initiation. Opening an account uses lifecycle activation through guarded navigation, preserving single-facility versus portfolio destinations and recovering readiness after a failed startup workspace.

Manage Accounts presents a responsive account-card grid with account names as guarded open actions and a single JSON backup action per account. It reuses the existing creation/import panels and manual download workflow. Routed panels and named deletion confirmations use the shell modal portal; creation/import submission blocks routed departure. Inactive-account downloads never select that account. Deletion-marked records expose only deletion status/recovery. Removing the active account clears ownership and selection hints without opening another account; the final deletion leaves the catalog's create/import empty state.

Users may leave the catalog while an account is opening. Its guarded load has a nonblocking presentation, so the global switching overlay does not cover departure controls or follow a canceled request onto Welcome. Ordinary account switches keep their blocking presentation. Navigation validates the latest opening request, accepted source URL, and caller lifetime through activation and workspace publication. Obsolete reads may finish, but cannot change ownership or saved selections, navigate, or surface a stale failure.

Backup and deletion outcomes use transient success and failure toasts. Backup success confirms download initiation. Deletion feedback survives departure from the catalog, announces success only after the cascade and catalog reconciliation complete, and retains inline retry controls for recoverable failures.

Account deletion markers are processed by the shared deletion service from the v1 shell, independently of legacy UI. Transaction failures retain marked records for explicit retry. If deletion committed but catalog publication failed, retry refreshes publication only. Account-facilities Excel export and database reset/recovery are separate workflows.

## Panel sizing

`WorkspaceLayoutService` owns device-local panel widths separately from navigation/open state and account data. Navigation defaults to 17rem (14–26rem), support to 22rem (18–36rem). Versioned `v1WorkspaceLayout` local-storage preferences use rem and survive routes, account changes, and restarts; unavailable storage leaves resizing usable in memory. Widths never enter IndexedDB or backups.

The workspace applies measured pixel widths through its existing grid variables. Docked navigation resizes above 820px and docked support above 1160px. Fit preferred widths proportionally above their minimums to reserve 24rem for content where possible, without rewriting preferences. Restore preferred widths when space returns. During manual resizing, hold the other panel's rendered width fixed and constrain the edited panel to available space.

Dragging below half the expanded minimum (7rem navigation, 9rem support) snaps the panel to zero width; dragging back across the threshold restores the expanded minimum. Closed navigation retains its edge separator for dragging or keyboard reopening, while closed support uses the existing header toggle. Collapsing retains the last expanded width preference and lasts for the current app session. Closed content is hidden and inert.

At 820 px and below, the primary navigation runs horizontally. A narrow spacer separates it from the row of Data inventories, available standard Home screens, or routine Settings pages. These route links scroll horizontally when they exceed the available width. Data tabs follow the current account or facility scope and indicate the owning inventory on record routes. **More** opens the scrollable menu for Data records and tools or Settings conversion and deletion. Home retains a menu when recovery is available. Other sections use their section menu. Opening a menu leaves the content area in place. Escape and backdrop dismissal return focus to the menu button. A completed navigation closes the overlay, and a canceled navigation leaves it available. The overlay remains accessible when the docked sidebar was collapsed. The header keeps the account and facility controls in one row, truncating long names and using an icon for the account at phone widths.

Focusable vertical separators support pointer dragging, Arrow keys (8px, Shift: 32px), Home to collapse, End for maximum width, and Enter/double-click reset. An inward Arrow at the expanded minimum collapses; an outward Arrow from zero restores the remembered width. Support collapse returns focus to its header toggle. Pointer previews are frame-coalesced and expanded widths persist once on release. Escape, cancellation/capture loss, blur, window/layout changes, panel closure, or teardown cancel the preview and restore browser selection/cursor state. Handles are absent from narrow layouts and print; resizing does not remount content/charts.

## Home navigation

The Home rail and owner switching open the owner's fixed `/home` route. The [Home workspace](v1-home-workspace.md#navigation-and-available-templates) owns its standard child routes and availability. Home uses the icon for the current account or facility context and the landing page uses that owner's name as its heading. Facility Home in a portfolio shows the shared account breadcrumb, which returns to the account's Home.

The Home section lists independent owner sets from committed workspace signals, preserving saved order, unavailable records and conditional Water/Emissions visibility. A valid flagged single-facility account exposes only the sole facility set; invalid configurations retain recovery. Entry never initializes Home records or hidden analysis pairs, including when an initialized owner is deliberately empty. New/unconfigured owners open shipped Home version 1 directly without saving dashboards, preferences or charts; configured/imported/deleted sets retain their durable choices. Other complete compositions follow the [Home delivery phases](v1-home-dashboard-plan.md). [Home workspace](v1-home-workspace.md) owns dashboard/widget editing, protected transitions, recovery and responsive/print behavior; [Home persistence](v1-home-persistence.md) owns storage.

## Browse restoration and Recents

[`BrowseStateService`](../src/app/v1/shared/navigation/browse-state/browse-state.service.ts) keys filters, page, detail, overrides, scroll, and focus by account, inventory kind, and optional facility GUID. Hydrate destination filters before restoring its page. Restore scroll and resource focus only after feature readiness and Angular rendering. In a scrollable table, also restore its horizontal offset and the focused control when available. Native browser anchoring handles ordinary card expansion; no card-grid measurements govern restoration.

Account breadcrumbs return to the matching unfiltered inventory; facility breadcrumbs return to its owner-filtered inventory. Meter Groups return to Meters. Browser history restores the exact source view; specialized report-to-analysis and inspection returns retain their explicit origins. Upload keeps initial `facilityGuid` separate from inventory `facility` and carries an independently validated `returnUrl`. Only Data inventories/workbenches qualify as captured returns; other origins use the existing fallback.

Browse state is memory-only. Existing local-storage detail preferences seed unseen scopes with nonblocking storage failures; browse state never enters IndexedDB or backups. Same-component headers and filters share a CSS sticky stack. Header-height observation is opt-in only where a routed child owns the toolbar.

At All facilities in portfolios, Analysis and Reports expose up to five recent facility-owned workbenches per account/resource. Record successful visits against committed GUID ownership, waiting for readiness on deep entry. Resolve current labels/routes when presenting history and filter deleted, foreign, or unavailable items. Recents never writes records or requests calculations.

## Inventory ownership and transactions

Features own committed projections, filtering, sorting, permissions, commands, and navigation. Shared tile/grid components own responsive presentation, accessible detail toggles, and typed actions/selection. Ownership links emit explicit facility scope requests; normal titles open workbenches. Do not mutate remembered facility selection to perform an inventory action.

Apply scope and local filtering before global sorting, pagination, counts, chart demand, comparison choices, and print. Clearing local filters preserves header scope. Grid placement retains sorted DOM reading order without dense backfilling or DOM measurement. Feature actions supply explicit account/facility GUIDs; shared cards do not inject mutation services.

Facilities, Meters, Predictors, Energy Uses, Analysis, and Reports offer a Table detail level. Each shares its filters, available actions, and paging with its cards and prints all matching rows without interactive controls. Sort presets and sortable headers order all matches before paging, and the same order applies to cards and print. Meter and Predictor tables show the earliest and latest valid saved readings from the card snapshot and sort missing dates last. Changing the item count or sort returns to the first page. Browse state restores sorting, page size, and page on return to the same scope. The Table preference is saved per account and resource.

The Facilities table shows one row per facility with location, resource counts, and data status. Facility names open scoped Meters. The Meters, Predictors, Energy Uses, Analysis, and Reports counts open their respective scoped inventories. Energy Uses counts the group rows shown by its portfolio, including empty saved groups and any unavailable-group row. Analysis and Reports count facility-owned records, and Reports follows the inventory's report-type availability. The Status column uses the Attention first severity order when ascending.

The Predictor table shows saved reading months and one row per predictor, including Weather predictors that share a station. Weather rows link to their existing station setup and show existing repair hints. Standard rows have an empty Station cell. The Latest reading preset uses the same validated saved month as the table column. Portfolio search includes saved units and units inferred from the Weather data type.

Meter/Predictor route owners construct `InventorySelectionController` and `InventoryChartController` from readonly context, entire-scope, matching, and filter signals. The scoped header registry receives selection availability/state and a toggle command, with identity-checked cleanup. `InventoryToolsComponent` owns portals and focus; controllers own selection, reviewed command orchestration, chart demand, and route-lifetime state. Root-lived chart-session memory preserves cloned per-context preferences across route recreation. Keep Meter workbench/grouping provider hosts and Predictor workbench providers scoped to their resource lifetime.

Selection spans pages and clears on filter/scope changes. Bulk deletion reviews complete owner-grouped snapshots and dependency consequences. Handlers revalidate ownership and reviewed data inside one native transaction, roll back every participant on failure, and publish once after commit. Preserve existing single-resource commands and committed-publication recovery. Energy Use grouping and annual commands retain their [feature contracts](v1-energy-uses-architecture.md).

## Inventory charts and capture

Use the shared [chart standards](agents/v1-visual-foundation.md#chart-standards) for chart lines, markers, labels, and keyboard interaction.

Resource-owned pure projections shape charts; the shared renderer owns canvas lifetime and resizing. Meter energy/water/cost projections reuse one canonical calendarization result with account settings at All facilities and facility settings under named scope. Group, facility, and individual series retain owner/GUID provenance, qualified labels, and Unassigned grouping. Never replace missing observations with zero or confuse genuine gaps with alignment padding. Meter totals must match their represented individual contributions without double counting.

Predictor charts use saved histories only, preserving units, duplicate observations, and gaps without weather retrieval or automatic aggregation/conversion. Default single-history selection uses radios; explicit multiple-predictor mode compares raw values on a shared scale labeled Units ignored. Keep original units in accessible labels.

Charts follow all matching items rather than the current page. Offer meter metrics with finite samples, including real zero; trace visibility does not determine availability. A sole available metric needs no toggle; an unavailable choice falls back to the first available metric. Chart demand remains lazy and ends with its route/controller lifetime.

Meter grouping controls appear in the order Individual meters, Meter groups, and Facility totals. Show Meter groups when a chart group combines at least two matching meters. A Meter groups preference falls back to Individual meters while grouping is unavailable and resumes when grouping is available again.

Scope-keyed chart memory retains grouping, metric, visibility, zoom, and Predictor mode. Charts stay open across scope changes while bulk selection clears. Facility-grouped trace metadata separates short names from full owner-qualified labels. Checkboxes control visibility; double-click/keyboard activation isolates a trace or facility, and repeating restores current traces. Collapse retains visibility. Hover/focus changes presentation without recalculation or zoom changes. Narrow trace panels become focus-managed drawers.

The chart sheet keeps the header chooser accessible while the shell dims and makes routed content inert below the actual header. Closing/replacing the portal clears blocking before restoring focus; print omits the backdrop. Comparison sessions keep two ordered choices and clear on context changes.

Inventory chart saving is paused. Users create and edit saved charts in Visualizations. The retained fidelity adapter is described in the [utility visualization reference](v1-utility-visualizations.md#monthly-meter-capture).

## Single-facility presentation and Settings

The [single-facility projection](../src/app/v1/shared/navigation/single-facility-presentation.ts) requires a ready committed account marked single-facility and exactly one owned facility. A one-facility portfolio remains a portfolio; zero/multiple owned facilities retain recovery. Never derive an owner from remembered selection.

Valid single-facility Meters, Predictors, and Analysis use implicit sole-facility scope without a query parameter. Hide redundant ownership controls while retaining explicit owner GUIDs in creation/commands and workbench return links. Reports combines account/facility records, qualifies overlapping format names, and preserves account-backed formats. Keep hidden analysis pairs out of inventories. Pair creation/synchronization and analysis-route repair follow [account-analysis rules](v1-account-analysis-architecture.md); report browsing uses existing saved pairs rather than initializing or reconciling them. Portfolio conversion restores scope choices without changing identities or relationships.

Single-facility Settings reuses facility editors and effective-value editing without entry-time reconciliation. Profile, units, goals, and financial mirroring validates explicit identities against current durable account/facility records, applies only the edited group in one native transaction, and publishes both once. A failed participant retains the draft and changes neither record. Preserve portfolio saves, facility-only fields, and the separate Data Validation command. Shared typed builders preserve optional and disabled-control values.

Complete Backup uses account backup; facility-only tools retain explicit ownership, and direct sole-facility Backup entry canonicalizes to account Backup. Manual downloads flush registered edits, capture coherent snapshots through the shared export coordinator, suppress duplicates, and report cancellation/failure. Account JSON/ZIP and facility JSON retain supported formats. Only an initiated full-account download updates the existing reminder timestamp; facility downloads do not count, and initiation does not certify disk delivery. Seven-/thirty-day reminders remain nonblocking.

## Support, modals, and focus

To-dos owns loading, evaluation progress, and unavailable-check detail. The sidebar lists destinations without validation counts. Analysis workflow stages still indicate completion and blocking errors. A header action appears after one second of continuous checking or immediately on failure and opens/focuses To-dos. Explicit requests reveal the support overlay below the side-by-side breakpoint. Opening a To-do destination closes the overlay after navigation succeeds or when the destination is already open. Focus in the closing overlay moves to the workspace content. Brief checks and completion remain quiet. These states do not alter persistence/evaluation timing; save feedback stays with the editor. See [validation/status rules](v1-data-validation-rules.md).

Workspace confirmations use `TemplatePortal`, `ModalPortalService`, and `ConfirmationDialogComponent` at the shell outlet because routed content creates an isolated stacking context. Features own pending actions, explanation, busy state, and commands; shared presentation owns backdrop, focus trap, Escape handling, responsive sizing, and theme tokens. Hide portals on confirmation, cancellation, and destruction. Do not add feature backdrop/dialog/z-index overrides.

Slideouts at the shell outlet inherit the live navigation and support widths, so their edges follow the workspace content during resizing and panel collapse. At narrow breakpoints, they follow the workspace's undocked panel layout.

CDK-backed focus containment keeps only the top modal active, retains a focusable container during busy states, and respects workflow close guards. Restore to a connected, visible, enabled opener or an explicit workflow fallback. Native Tab/Shift+Tab, nested modals, disabled/hidden controls, and teardown require browser checks; synthetic Tab events do not establish focus behavior.

### Additional chart and batch invariants

Predictor alignment padding must not introduce a break in another history: omit padding from its rendered series while preserving actual saved null/gap observations and duplicate positions. Scope memory retains the previous single-history selection even when that history is hidden in multiple mode; empty histories remain selectable with an explicit empty state.

Mixed Predictor batch deletion validates complete analysis snapshots and removes only selected Predictor GUID references within the same transaction, retaining unselected Weather predictors/readings. Meter bulk deletion validates the complete reviewed meter/reading set and stored identities before any deletion.
