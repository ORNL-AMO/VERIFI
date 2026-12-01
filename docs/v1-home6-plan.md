# Home6 page delivery plan

Deliver [Home6 #2917](https://github.com/ORNL-AMO/VERIFI/issues/2917) one complete page at a time: **Home, Goal Progress, Energy Use, Costs, Emissions, then Water**. Blank remains available throughout. Finish implementation, validation, documentation and publication for one page, then review that page with the maintainer before starting the next. Review does not require merging the page's PR.

The first milestone is a populated default Home that a new/unconfigured owner can open immediately. It must not require creating a dashboard, adding widgets, constructing charts, saving visualizations or choosing a persona. Truthful setup and unavailable states are part of a complete composition.

This is an execution checklist, not a new behavior specification. The [Home specification](v1-home-dashboard-spec.md) owns exact compositions, identities, order, widths, bindings, periods and states; the [content map](v1-home-content-map.md) owns retained capabilities and deliberate differences. Current contracts belong to [Home persistence](v1-home-persistence.md), [Home workspace](v1-home-workspace.md) and their linked feature references. The [phase tracker](v1-home-dashboard-plan.md) and [parent plan](v1-visualizations-and-home-plan.md) retain cross-phase status. If these conflict, reconcile the owning contract before dependent implementation.

Checkboxes track remaining work and human acceptance. Keep completed validation and review evidence in PRs; as work lands, update current contract owners and remove completed planning detail after preserving unique invariants and open acceptance.

## Starting point and branch setup

At planning time on November 30, 2026, Home4 PRs [#2995](https://github.com/ORNL-AMO/VERIFI/pull/2995), [#2997](https://github.com/ORNL-AMO/VERIFI/pull/2997) and [#2999](https://github.com/ORNL-AMO/VERIFI/pull/2999), and Home5 PRs [#3003](https://github.com/ORNL-AMO/VERIFI/pull/3003), [#3006](https://github.com/ORNL-AMO/VERIFI/pull/3006), [#3008](https://github.com/ORNL-AMO/VERIFI/pull/3008), [#3009](https://github.com/ORNL-AMO/VERIFI/pull/3009) and [#3010](https://github.com/ORNL-AMO/VERIFI/pull/3010) were merged. Fetched `origin/unified-ux` at `446d27dcd` contained local `home5`; its CI/CD and CodeQL runs succeeded. No `home6` branch existed. Production exposed Blank but registered no complete recipes. Recheck these facts before implementation; historical branch tips are not the base authority.

- [ ] Read `package.json` first and use `docs/agents/context-index.md` to select affected references/workflows. Read the five accepted Home references completely before the first page; inspect affected visualization, status, analysis, utility, equipment, data-access, workspace and presentation contracts.
- [ ] Inspect the checkout, worktrees and local changes; fetch remote branches and inspect current PR states/CI. Preserve unrelated work.
- [ ] Preserve an existing local or remote `home6` and investigate divergence before changing its base. If missing and Home5 remains fully merged, create it from freshly fetched `origin/unified-ux`; otherwise use the verified Home5 integration tip and preserve prerequisite ancestry.
- [ ] Use `codex/home6-home`, `codex/home6-goal-progress`, `codex/home6-energy-use`, `codex/home6-costs`, `codex/home6-emissions` and `codex/home6-water` for focused page PRs. Keep page-specific integration fixes with their page; if a page needs multiple PRs, give them focused suffixes and retain their dependency order.
- [ ] Target the first PR at `unified-ux` when prerequisites are merged, or the verified supplying prerequisite branch otherwise. Target subsequent PRs at their preceding slice. Re-evaluate targets after parent merges without force-pushing.
- [ ] Fast-forward `home6` after each completed slice. The integration branch needs no PR.

## Page 1 Home

Home version 1 is implemented through the existing complete-recipe boundary. Its shipped composition and first-entry behavior are owned by [Home workspace](v1-home-workspace.md#navigation-and-available-templates), with the exact five-position table in the [specification](v1-home-dashboard-spec.md#home). The focused Home PR records actual validation, review and publication evidence. Goal Progress and later pages remain unregistered.

To inspect the first page, open a new/unconfigured account or facility and select Home. It resolves directly to `home/built-in/home/1`; no dashboard or visualization save is required. Account scope, valid single-facility presentation and conditional water follow the accepted ownership rules. Configured/imported/hidden/deleted and initialized-empty sets retain their deliberate choices; use explicit template creation or restore when reviewing those owners.

- [ ] Complete maintainer review of the Home page and resolve material findings before starting Goal Progress.
- [ ] Retain any unperformed human content, accessibility, theme, responsive and print-output acceptance as open. Automated checks do not establish human acceptance or complete Home6/Vis10 parity.
- [ ] Keep issue #2917 aligned with merged infrastructure, the focused Home PR, pending compositions and outstanding human QA. Its broad acceptance remains unchecked.

## Page 2 Goal Progress

Use the specification's complete Goal Progress table and stable `GP.*` identities. At account scope, place the Full facility-progress table first; then the Half energy goal/rolling pair, Full monthly actual/calculated lines, Half savings/loss bars and Half annual/total improvement lines. Repeat the detailed sequence for conditional water. Facility/single-facility presentation omits only the account facility-progress table.

- [ ] Register only the complete composition. Reuse Home's rolling recipes with independent layout/overrides, and add missing immutable reporting-analysis chart configurations through existing providers.
- [ ] Include every owned facility in progress rows, including missing/invalid rows, using each facility's own reporting selection and latest through-date. Account analysis charts retain the account analysis's selected child roster; rows do not redefine that roster.
- [ ] Preserve R monthly and A annual semantics, banking/exclusion behavior and distinct authoritative annual versus total improvement. Never average facility percentages or invent modeled dollar savings.
- [ ] Expose optional annual actual/calculated consumption in the protected editor, distinct from annual improvement. Reconcile H07–H10 dispositions and verify independent energy/water readiness.
- [ ] Test differing facility baselines/through-dates, unselected facilities, all-skipped account analyses and missing/foreign/deleted selections. Complete shared gates, publish and stop for page review.

## Page 3 Energy Use

Use the nine-position `EN.*` composition: Full measured summary; Half monthly source lines and source bars; Full annual history, detail and source comparisons; then Full equipment summary, Half equipment-type bars and Half equipment history.

- [ ] Supply immutable utility configurations for the exact accepted source groupings and periods. Account annual history groups by facility; facility annual history groups by utility source. Bind account membership to live All facilities and facility membership to the exact owner.
- [ ] Reuse measured summary/detail/comparison widgets. Keep recorded energy cost independently missing or partial; preserve D2 comparison periods and signs.
- [ ] Reuse annual equipment summary/type/history projections in a clearly separated estimate section with actual fiscal intervals, entered/carried provenance, incompatible subtotals and unavailable rows. Never add estimates to measured usage.
- [ ] Verify protected-editor access to retained optional facility/meter contributions, monthly stacks, account selected-period facility-by-source comparison and account energy map. Retain owner summary as optional content.
- [ ] Reconcile H11 and E01–E07, including the distinction between selected-period comparison and annual history. Test common U anchoring, lagging sources, partial costs, unit/calendar incompatibility and equipment provenance. Complete shared gates, publish and stop for page review.

## Page 4 Costs

Use the six-position `COST.*` composition: Full recorded spending summary; Half monthly source lines and source bars; Full annual history, detail and source comparisons.

- [ ] Include eligible energy, water and Other recorded costs exactly once. Missing/partial costs remain distinct from observed zero; signed corrections remain visible. Introduce no tariff, cost goal or monetized modeled savings.
- [ ] Keep annual history independent of U and source comparison secondary periods explicitly labeled.
- [ ] Verify retained optional contributions/stacks, account selected-period facility-by-source comparison and map. Preserve named bill-charge access through existing visualization flows with native bill meaning; do not force bill charges into monthly U semantics.
- [ ] Reconcile C01–C07 and test missing/partial/zero costs, source overlap and comparisons. Complete shared gates, publish and stop for page review.

## Page 5 Emissions

Use the six-position `EM.*` composition: Full total; Half monthly source lines and source bars; Full annual history, detail and source/category comparisons.

- [ ] Reuse authoritative emissions inclusion/calculation evidence. Default visibility follows the account preference while explicit custom dashboards remain reachable.
- [ ] Retain disjoint Scope 1 stationary/mobile/fugitive/process and Scope 2 electricity/other categories in the summary. Market/location remain alternative treatments, never added together; avoid recounting scope subtotals or biogenic fields.
- [ ] Verify retained optional contributions, category breakdown/monthly stack/annual history, account selected-period facility-by-category comparison and emissions map. A source-grouped chart does not replace category content.
- [ ] Reconcile M01–M07 and test preference changes, missing factors/inputs, alternative treatments and partial coverage. Complete shared gates, publish and stop for page review.

## Page 6 Water and complete catalog

Use the seven-position `WATER.*` composition: Full separate-direction consumption/cost summary; Half monthly consumption and water-cost lines; Full direction-qualified source bars, annual history, detail and source/subtype comparisons.

- [ ] Preserve intake/discharge direction and saved subtype identity. Account detail has separate intake/discharge columns; facility detail has source-qualified meter rows. Never invent net water or a combined gross-consumption headline.
- [ ] Retain recorded costs independently of usage, and label missing costs. Annual history preserves direction, actual fiscal intervals and incomplete-year evidence.
- [ ] Verify optional contribution/stack/subtype views, account selected-period facility-by-subtype comparison and water map, with complete accessible tables.
- [ ] Reconcile W01–W07 and test multiple same-named/different-identity subtypes, both directions, empty meters, incompatible units and missing/partial costs.
- [ ] Verify final shipped order Home, Goal Progress, Energy Use, Costs, Emissions, Water, plus Blank for creation. Give each a useful description; apply conditional availability without refilling previously configured/imported/hidden/deleted owner sets.
- [ ] Retain Blank's empty guidance and protected Add widget journey without chart creation. Complete shared gates, publish and stop for page review before final integrated acceptance.

## Shared implementation and validation gates

Apply these to every page, selecting meaningful page-specific cases rather than duplicating tests that already establish an unchanged contract. Use existing helpers/providers and narrow integration fixes. Broad Vis9 capture/gallery work, overview-report migration/creation, export/email migration and new goal/report-authoring systems remain outside Home6. Preserve v0 behavior and Electron security boundaries.

### Configuration and numerical contracts

- [ ] Persist configuration only. Use existing complete blueprints, versioned built-in references and typed widgets; retain unavailable versions without substitution. No new schema or migration is planned. If grammar must change, update validation, commands, draft comparison, duplication, reference inspection, backup/import/copy and unknown-version behavior together before activation.
- [ ] Reuse builders for corresponding quick-create recipes assigned to Home6; preserve explicit scope/period selection and explicit library save. Do not infer unsupported recipes from chart titles or shared renderers.
- [ ] Preserve zero, signed corrections, negative improvement, above-target results, exclusions, nonfinite/missing gaps and partial coverage. Keep raw change, normalized improvement and savings distinct; no new formulas or report-output changes.
- [ ] Resolve one shared latest-eligible U window across participating widgets, independent of legend visibility, with no current-date fallback when empty. Y/R/A/L/E/N keep their accepted independent meaning; label outside-U comparisons and actual periods. Keep full precision until presentation and D2 comparison-minus-latest signs.
- [ ] Reject incompatible units, calendars and overlapping contributions rather than manufacturing totals. Scope demand to active widgets, share canonical/result work, keep queues/caches bounded, cancel obsolete jobs and reject stale account/owner/dashboard/definition/reporting/source evidence.

### Customization and durable choices

- [ ] Exercise choosing a default, layout/widget changes, save/reopen, duplication and explicit restore. Duplicates have independent layout/overrides; saved links retain shared-edit identity. Removing widgets/dashboards preserves charts and sources.
- [ ] Exercise built-in customization cancel/save, explicit Save as visualization, linked-chart editing and protected open/return with browsing, scroll and focus restoration. New reusable visualizations require explicit successful saves.
- [ ] Verify pristine versus customized revisions, sticky protection, unavailable references, explicit repair acknowledgment and preservation of blocked intent during unrelated edits.
- [ ] Use native IndexedDB for rejection/rollback, revision conflict, stable retry and committed-publication recovery. Recovery republishes without persistence replay or navigating back to departed owners.
- [ ] Round-trip account/facility backups and selected-facility copies using existing preparation/commands. Check owner remapping, shared links, old backups, unknown/unavailable payloads, initialized-empty/deleted sets and source deletion. Viewing after transfer cannot seed or silently repair intent.

### Automated and practical checks

Use the declared Node/npm toolchain and [testing policy](testing.md). Run focused checks while iterating, then the scoped planner before final validation. Pass only this task's changed files in a dirty checkout.

- [ ] Run `npm run validate:agent -- --mode plan -- <this-slice-files>` and the focused fast/Chromium specs selected by the changed behavior.
- [ ] At each runtime PR checkpoint run `npm run test:all:ci`, `npx tsc -p tsconfig.app.json --noEmit`, `npm run build-prod`, `npm run docs:check` and whitespace checks against the reviewed comparison. Run `npm run build-prod-electron` and focused Electron checks only when the slice changes Electron behavior or its runtime boundary; web-only Home composition work does not require them.
- [ ] Exercise actual browser navigation/rendering/persistence, native Workers where affected, selection changes, deletion, guarded transitions and stale async rejection. Extend existing browser harnesses; a mocked renderer does not establish the assembled page journey.
- [ ] Inspect keyboard/focus, reading/DOM order, long labels, themes and narrow layouts. Use separated cards and the current appearance corner setting, with browsing controls and dashboard commands in Home Settings. Half widgets pair only when both retain at least 24rem content width.
- [ ] Inspect applicable browser print output; inspect practical Electron windows only when Electron work is included. Printing uses committed order/defaults, complete readable tables/alternatives, units, periods and coverage while retaining editor drafts and omitting controls. Inspect multipage actions/tables for clipping and missing rows.
- [ ] Record actual results and evidence in the PR. Classify failures from evidence and disclose unperformed browser/manual/desktop checks; do not claim human acceptance from test or screenshot generation alone.

### Documentation and publication checkpoint

- [ ] Update affected current contract owners and the content map with implemented behavior, unavailable content and deliberate differences. Keep pending page work here and acceptance in its owning tracker; avoid chronological inventories or test counts in feature references.
- [ ] Complete [context-aware self-review and fresh independent review](agents/pr-workflow.md) against exact current base/head commits. Start the independent subagent without conversation history; do not supply self-review findings. Resolve authorized findings and refresh both reviews after code, parent or target changes.
- [ ] Review the cumulative stack against current `unified-ux`, including prior-page regressions and documentation. Confirm clean task changes and current remote CI; refresh comparisons immediately before publication.
- [ ] Publish a normal PR through GitHub CLI using the repository template and review records, parent/child links, actual validation/gaps and `Connects #2917`. Verify URL, target, base/head, body, comparison and check state after publication. Do not merge, force-push, close issues, add reviewers/labels or enable auto-merge.
- [ ] Provide page-opening instructions, delivered content coverage, validation and unresolved gaps. Pause for the maintainer's page review; carry material findings into that page before starting the next.

## Final Home6 and Vis10 acceptance

- [ ] Compare every retained H/E/C/M/W/O content-map capability with assembled pages or its explicit optional editor destination and authoritative v0 calculation owner. Verify values and meaning, not only widget presence. Preserve deliberate exclusions and explain differences.
- [ ] Exercise complete/incomplete/dense portfolios, facility/single-facility owners, differing baselines/through-dates, reporting changes, missing/foreign/deleted sources, partial costs, incompatible calendars/units, water eligibility and emissions preferences across the assembled stack.
- [ ] Revisit cross-page defaults, progressive releases, protected editing/return, backup transfer, source deletion and recovery. Check final keyboard/theme/responsive/print journeys with the complete catalog, adding Electron checks only when Electron work is included.
- [ ] Coordinate the final gate with [Vis10 #2911](https://github.com/ORNL-AMO/VERIFI/issues/2911), leaving unfinished broad Vis9 work and unperformed Home6/Vis10 or human acceptance explicitly open.
- [ ] Reconcile issue/phase scope with delivered compositions, automated evidence and remaining human QA. Return the complete PR stack, instructions for opening populated Home, content coverage, validation and unresolved gaps. Human review/QA retains issue closure.
