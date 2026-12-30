# Home6 page delivery plan

Deliver [Home6 #2917](https://github.com/ORNL-AMO/VERIFI/issues/2917) as **Phase 1: standard Home screens**, in navigation and delivery order: **Home, Energy Consumption, Water Consumption, Energy Footprint, Cost Overview, Emissions Overview**. Keep the existing Home content and expose eligible sidebar placeholders up front. Publish each new screen's content when complete and reviewed; do not hold them for a bundle. Finish implementation, validation, documentation and publication for one page, then review it with the maintainer before starting the next. Review does not require merging the page's PR.

**Phase 2: customizable Home** preserves the original authoring scope as a later feature. Phase 1 is browse-only for Home layouts and configuration: users can explore supported temporary filters and chart interactions, but cannot create or edit Home dashboards or save changes from Home. There is no Blank or standalone Goal Progress screen in the standard catalog. Home keeps high-level goal progress; Energy Consumption and Water Consumption each include their own detailed Goal & Analysis section.

This is an execution checklist, not a new behavior specification. The [Home specification](v1-home-dashboard-spec.md) owns exact compositions, identities, order, widths, bindings, periods and states; the [content map](v1-home-content-map.md) owns retained capabilities and deliberate differences. Current contracts belong to [Home persistence](v1-home-persistence.md), [Home workspace](v1-home-workspace.md) and their linked feature references. The [phase tracker](v1-home-dashboard-plan.md) and [parent plan](v1-visualizations-and-home-plan.md) retain cross-phase status. If these conflict, reconcile the owning contract before dependent implementation.

Checkboxes track remaining work and human acceptance. Keep completed validation and review evidence in PRs; as work lands, update current contract owners and remove completed planning detail after preserving unique invariants and open acceptance.

## Starting point and branch setup

Home4 and Home5 supply the rendering, editor infrastructure and widget capabilities. The existing Home version 1 and Blank creation are implemented. Verify the current runtime and branch/PR state before implementation; the plan describes the intended rollout, not changes that have already landed.

- [ ] Read `package.json` first and use `docs/agents/context-index.md` to select affected references/workflows. Read the five accepted Home references completely before the first page; inspect affected visualization, status, analysis, utility, equipment, data-access, workspace and presentation contracts.
- [ ] Inspect the checkout, worktrees and local changes; fetch remote branches and inspect current PR states/CI. Preserve unrelated work.
- [ ] Preserve an existing local or remote `home6` and investigate divergence before changing its base. If missing and Home5 remains fully merged, create it from freshly fetched `origin/unified-ux`; otherwise use the verified Home5 integration tip and preserve prerequisite ancestry.
- [ ] Use focused page PRs in the listed delivery order. Keep page-specific integration fixes with their page; if a page needs multiple PRs, give them focused suffixes and retain their dependency order.
- [ ] Target the first PR at `unified-ux` when prerequisites are merged, or the verified supplying prerequisite branch otherwise. Target subsequent PRs at their preceding slice. Re-evaluate targets after parent merges without force-pushing.
- [ ] Fast-forward `home6` after each completed slice. The integration branch needs no PR.

## Page 1 Home

Keep Home version 1 and its composition: To-dos, Recent Activity, quick links and high-level energy and applicable water goal progress. See [Home workspace](v1-home-workspace.md#navigation-and-available-templates) for current behavior and the [specification](v1-home-dashboard-spec.md#home) for widgets. Scope the first slice to launching the standard navigation and gating authoring, not redesigning Home.

Open an account or facility and select Home. It opens the owner's `/home` directly, without setup or a dashboard/visualization save. Retain the current owner scope, valid single-facility presentation and conditional water behavior on Home.

- [ ] Verify that opening Home or another standard screen creates no dashboard, preference or visualization records; there is no Blank, dashboard authoring or save-from-Home path. Session exploration and independent workspace links still work.
- [ ] Complete maintainer review of the Home slice and resolve material findings before starting Energy Consumption.
- [ ] Retain any unperformed human content, accessibility, theme, responsive and print-output acceptance as open. Automated checks do not establish human acceptance or complete Home6/Vis10 parity.
- [ ] Keep issue #2917 aligned with merged infrastructure, the focused Home PR, pending compositions and outstanding human QA. Its broad acceptance remains unchecked.

## Page 2 Energy Consumption

Lead with the six measured `EN.*` widgets in the [Energy Consumption composition](v1-home-dashboard-spec.md#energy-consumption), then the energy [Goal & Analysis section](v1-home-dashboard-spec.md#goal--analysis-on-the-consumption-screens). Do not include equipment estimates here.

- [ ] Supply immutable utility configurations for the exact accepted source groupings and periods. Account annual history groups by facility; facility annual history groups by utility source. Bind account membership to live All facilities and facility membership to the exact owner.
- [ ] Reuse measured summary/detail/comparison widgets. Keep recorded energy cost independently missing or partial; preserve D2 comparison periods and signs.
- [ ] Verify shared Goal & Analysis gates, common U anchoring, lagging sources, partial costs and unit/calendar incompatibility. Reconcile Phase 1 H/E content-map dispositions; do not require editor-only views. Complete shared gates, publish and stop for page review.
- [ ] Review the first draft's visual hierarchy, coverage labels, drill-down and Home Settings. Add the remaining rolling trend, monthly savings/loss, and annual improvement charts after draft review.

## Page 3 Water Consumption

Lead with the seven measured `WATER.*` widgets in the [Water Consumption composition](v1-home-dashboard-spec.md#water-consumption), then the water Goal & Analysis section. Show the screen only when the owner has an intake or discharge meter; an empty meter qualifies.

- [ ] Preserve intake/discharge direction and saved subtype identity. Account detail has separate intake/discharge columns; facility detail has source-qualified meter rows. Never invent net water or a combined gross-consumption headline.
- [ ] Retain recorded costs independently of usage, and label missing costs. Annual history preserves direction, actual fiscal intervals and incomplete-year evidence.
- [ ] Verify shared Goal & Analysis gates, multiple same-named/different-identity subtypes, both directions, empty meters, incompatible units and missing/partial costs. Reconcile Phase 1 H/W content-map dispositions. Complete shared gates, publish and stop for page review.

## Page 4 Energy Footprint

Ship the [Energy Footprint composition](v1-home-dashboard-spec.md#energy-footprint) at account and facility scope, including a setup state with no equipment. Move the planned annual equipment summary, equipment-type bars and annual history here.

- [ ] Reuse annual equipment projections with actual fiscal intervals, entered/carried provenance, separate compatible subtotals and unavailable rows. Never add estimates to measured usage or calculate an accounted-for/metered balance on Home.
- [ ] Verify account facility contributions, facility-only data, no-equipment setup links, and incompatible units/calendars. Complete shared gates, publish and stop for page review.

## Page 5 Cost Overview

Use the six-position `COST.*` composition: Full recorded spending summary; Half monthly source lines and source bars; Full annual history, detail and source comparisons.

- [ ] Include eligible energy, water and Other recorded costs exactly once. Missing/partial costs remain distinct from observed zero; signed corrections remain visible. Introduce no tariff, cost goal or monetized modeled savings.
- [ ] Keep annual history independent of U and source comparison secondary periods explicitly labeled.
- [ ] Reconcile Phase 1 C content-map dispositions and test missing/partial/zero costs, source overlap and comparisons. Named bill charges stay in existing Visualization flows, with native bill periods. Complete shared gates, publish and stop for page review.

## Page 6 Emissions Overview

Use the six-position `EM.*` composition: Full total; Half monthly source lines and source bars; Full annual history, detail and source/category comparisons.

- [ ] Reuse authoritative emissions inclusion/calculation evidence. Standard navigation visibility follows the account emissions setting.
- [ ] Retain disjoint Scope 1 stationary/mobile/fugitive/process and Scope 2 electricity/other categories in the summary. Market/location remain alternative treatments, never added together; avoid recounting scope subtotals or biogenic fields.
- [ ] Reconcile Phase 1 M content-map dispositions and test preference changes, missing factors/inputs, alternative treatments and partial coverage. Complete shared gates, publish and stop for page review before final integrated acceptance.

## Shared implementation and validation gates

Apply these to every page, selecting meaningful page-specific cases rather than duplicating tests that already establish an unchanged contract. Use existing helpers/providers and narrow integration fixes. Broad Vis9 capture/gallery work, overview-report migration/creation, export/email migration and new goal/report-authoring systems remain outside Home6. Preserve v0 behavior and Electron security boundaries.

### Configuration and numerical contracts

- [ ] Use complete blueprints, stable internal versioned built-in references and typed widgets; keep public screen routes independent of recipe versions or saved identities. Account for the Energy Footprint recipe in catalog validation without enabling the old all-six initializer. No storage migration is planned; if reference grammar changes, check dependent persistence/backup validation against the existing contracts.
- [ ] Reuse compatible configuration builders and providers. New quick-create or capture surfaces are not part of this release; existing Visualizations saves remain independent of Home.
- [ ] Preserve zero, signed corrections, negative improvement, above-target results, exclusions, nonfinite/missing gaps and partial coverage. Keep raw change, normalized improvement and savings distinct; no new formulas or report-output changes.
- [ ] Resolve one shared latest-eligible U window across participating widgets, independent of legend visibility, with no current-date fallback when empty. Y/R/A/L/E/N keep their accepted independent meaning; label outside-U comparisons and actual periods. Keep full precision until presentation and D2 comparison-minus-latest signs.
- [ ] Reject incompatible units, calendars and overlapping contributions rather than manufacturing totals. Scope demand to active widgets, share canonical/result work, keep queues/caches bounded, cancel obsolete jobs and reject stale account/owner/dashboard/definition/reporting/source evidence.

### Goal & Analysis gates for both consumption screens

- [ ] Verify the goal, rolling improvement, monthly actual/calculated, monthly savings/loss and annual/total improvement against the owner's Active for reporting analysis. Preserve distinct R/A/L periods, banking/exclusions and separate goal/analysis baselines. Do not add modeled dollar savings or mistake annual improvement for annual actual/calculated use.
- [ ] Include all owned facilities in the account's category-specific progress rows, including unavailable rows with their own through-dates and reporting selections. Account charts use the account reporting analysis's own child roster. Facility and valid single-facility scope omit the facility table only.
- [ ] Test unselected facilities, differing baselines/through-dates, all-skipped account analyses, and missing/foreign/deleted reporting selections. A missing analysis must not suppress measured consumption; temporary utility filters do not change reporting selections or baselines.

### Automated and practical checks

Use the declared Node/npm toolchain and [testing policy](testing.md). Run focused checks while iterating, then the scoped planner before final validation. Pass only this task's changed files in a dirty checkout.

- [ ] Run `npm run validate:agent -- --mode plan -- <this-slice-files>` and the focused fast/Chromium specs selected by the changed behavior.
- [ ] At each runtime PR checkpoint run `npm run test:all:ci`, `npx tsc -p tsconfig.app.json --noEmit`, `npm run build-prod`, `npm run docs:check` and whitespace checks against the reviewed comparison. Run `npm run build-prod-electron` and focused Electron checks only when the slice changes Electron behavior or its runtime boundary; web-only Home composition work does not require them.
- [ ] Exercise actual browser navigation/rendering, native Workers where affected, owner/reporting changes, eligibility changes, source deletion and stale async rejection. Verify session filters reset on reload and that authoring is not reachable through Phase 1 Home routes or controls.
- [ ] Inspect keyboard/focus, reading/DOM order, long labels, themes and narrow layouts. Use separated cards and the current appearance corner setting. Where Home Settings provides browsing controls, expose only those controls. Half widgets pair only when both retain at least 24rem content width.
- [ ] Inspect applicable browser print output; inspect practical Electron windows only when Electron work is included. Printing uses shipped order/defaults and includes complete readable tables/alternatives, units, periods and coverage without controls. Inspect multipage actions/tables for clipping and missing rows.
- [ ] Record actual results and evidence in the PR. Classify failures from evidence and disclose unperformed browser/manual/desktop checks; do not claim human acceptance from test or screenshot generation alone.

### Documentation and publication checkpoint

- [ ] Update affected current contract owners and the content map with implemented behavior, unavailable content and deliberate differences. Keep pending page work here and acceptance in its owning tracker; avoid chronological inventories or test counts in feature references.
- [ ] Complete [context-aware self-review and fresh independent review](agents/pr-workflow.md) against exact current base/head commits. Start the independent subagent without conversation history; do not supply self-review findings. Resolve authorized findings and refresh both reviews after code, parent or target changes.
- [ ] Review the cumulative stack against current `unified-ux`, including prior-page regressions and documentation. Confirm clean task changes and current remote CI; refresh comparisons immediately before publication.
- [ ] Publish a normal PR through GitHub CLI using the repository template and review records, parent/child links, actual validation/gaps and `Connects #2917`. Verify URL, target, base/head, body, comparison and check state after publication. Do not merge, force-push, close issues, add reviewers/labels or enable auto-merge.
- [ ] Provide page-opening instructions, delivered content coverage, validation and unresolved gaps. Pause for the maintainer's page review; carry material findings into that page before starting the next.

## Final Phase 1 acceptance

- [ ] Verify eligible navigation in the agreed order, Home as the entry point, and progressive availability without saved graph creation. Blank and Goal Progress are not standard screens.
- [ ] Compare Phase 1 content-map capabilities with assembled pages and authoritative calculation owners. Verify values and meaning, not only widget presence. Document deferred editor content without calling it shipped parity.
- [ ] Exercise complete/incomplete/dense portfolios, facility/single-facility owners, differing baselines/through-dates, reporting changes, missing/foreign/deleted sources, partial costs, incompatible calendars/units, water eligibility and emissions preferences across the assembled stack.
- [ ] Revisit progressive releases, per-screen session exploration, source deletion and recovery. Check final keyboard/theme/responsive/print journeys with the complete catalog, adding Electron checks only when Electron work is included.
- [ ] Coordinate shared renderer/source acceptance with [Vis10 #2911](https://github.com/ORNL-AMO/VERIFI/issues/2911). Do not block standard screens on full Vis9/Vis10 or Phase 2 authoring parity; leave broader issue and human acceptance open where not performed.
- [ ] Reconcile issue/phase scope with delivered compositions, automated evidence and remaining human QA. Return the complete PR stack, instructions for opening populated Home, content coverage, validation and unresolved gaps. Human review/QA retains issue closure.

## Phase 2: customizable Home

Keep the implemented Home2–Home4 authoring and persistence groundwork. Phase 1 is greenfield for Home dashboard authoring: no migration, recovery UI, or access journey for previously authored dashboards is a launch requirement. Do not delete stored records or change existing transfer contracts to disable authoring.

- [ ] Release user-owned dashboards from Blank or a complete starter, with rename/duplicate/delete/restore, order/visibility and default selection. Add, remove, reorder and resize widgets; support notes, shortcuts, optional charts/tables/maps and same-account saved-visualization links. Goal detail stays on the consumption screens; no standalone Goal Progress template is planned.
- [ ] Release saved dashboard defaults, compatible widget/chart overrides and protected open/return. Preserve independent layout/overrides, saved-link identity and source data when removing a layout or widget. Home chart saving follows the [app-wide capture rollout](v1-visualizations-and-home-plan.md#delivery-dependencies).
- [ ] Verify protected drafts, version/restore behavior, unavailable references, stable retry, revision conflicts and publication-only recovery. Exercise backup/copy/remapping, source deletion and unknown versions using the existing persistence contracts before authoring is exposed.
- [ ] Verify deferred content-map destinations and integrated authoring/Vis10 journeys separately from standard-screen acceptance.
