# V1 Home delivery phases

Delivery tracker for [Home1 #2912](https://github.com/ORNL-AMO/VERIFI/issues/2912) through Home6 in [epic #2564](https://github.com/ORNL-AMO/VERIFI/issues/2564), plus the later customizable Home release. Home1–Home6 label work slices; Phase 1 and Phase 2 label the two user-facing releases. The [parent phase plan](v1-visualizations-and-home-plan.md) owns dependency order across Visualizations and Home.

## Contract owners and status

- The [Home dashboard specification](v1-home-dashboard-spec.md) owns the accepted intended templates, layouts, bindings, filters, lifecycle, future interface requirements and acceptance scenarios.
- The [Home content map](v1-home-content-map.md) owns source-backed legacy dispositions and adapter gaps.
- Phase 1 makes complete, browse-only standard screens available progressively without creating saved records. Phase 2 uses the existing authoring groundwork for editable templates, Blank, owner-local preferences and explicit chart customization.
- Current runtime behavior remains owned by existing visualization, workspace, status, calculation and persistence references. Home1 has delivered a specification; [Home2 persistence](v1-home-persistence.md) implements storage and compatibility contracts. [Home3 workspace](v1-home-workspace.md) implements navigation/layout editing; Home4 compatibility, shared rendering and protected interactions are merged; Home5 widget capabilities and the complete Home composition are implemented. Remaining Home6 compositions and final human acceptance are pending. Human review/QA and issue closure are separate from implementation delivery.
- Implement the new overview experience before migrating overview reports. Overview reports have not been migrated; their formats and creation flow remain later Reports work. Home must not advertise an unavailable v1 overview-report action.

As phases land, move their implemented contracts into the appropriate current references and retire completed planning material after preserving unique invariants and open acceptance. Do not use this tracker as a competing behavior specification.

## Home1 specification handoff

| Slice | Delivered artifact | Boundary |
| --- | --- | --- |
| H1-A | Source-backed content inventory covering both Home pages, eight Overview pages, nested controls/charts/tables/actions and calculation owners | Retain/combine/exclude decisions; no runtime parity claim |
| H1-B | Initial template compositions, revised into standard screens and later starter templates, with ordered widgets, bindings, periods, data states and layout annotations | Account/facility/single-facility variants; no rendered UI claim |
| H1-C | Reporting-following/link/filter/lifecycle/return contracts, follow-on interface requirements and scenario/issue acceptance matrices | No executable schema, provider, persistence, calculation or report changes |

Home1 design walkthroughs are specified in the acceptance matrix. Browser, native storage/Worker, import/export, real-data and desktop evidence belongs to each implementing phase below; a later integrated gate does not defer focused tests.

## Remaining delivery

Each work slice remains pending until its implementation, focused validation and applicable human acceptance are complete. A complete standard screen does not wait for all capture locations, optional widgets or customizable Home. This sequencing does not mark unfinished issues complete.

### First usable Home milestone

1. Keep the existing Home composition, status actions and energy/water progress bars as the direct entry with truthful setup/empty states.
2. Use the shared provider/rendering pipeline and stable, owner-qualified built-in identities. Viewing and session exploration must not create dashboard, preference or saved-chart records; the legacy initializer remains inactive.
3. Gate authoring from Phase 1, without removing implemented persistence or editing infrastructure. Release each complete consumption, footprint, cost and emissions screen in the agreed order. Full Vis9 capture and Phase 2 authoring are not launch dependencies.

### Home2 storage and compatibility

[Issue #2913](https://github.com/ORNL-AMO/VERIFI/issues/2913). Depends on Home1 and Vis2.

Implemented contracts are owned by [Home persistence](v1-home-persistence.md), including record/default handling, serialized bindings, atomic lifecycle commands, workspace recovery, verified backup/copy/remapping, and owner/source deletion. Native acceptance covers restart, rollback, revision conflicts, repeated initialization, publication recovery, shared links, missing sources, unknown formats and older backups. Human review/QA remains required before phase acceptance and issue closure.

These implemented commands retain their saved-reference and legacy initialization contracts. Merged Home4 supports built-in chart references and versioned owner view preferences while preserving the existing graphs. Phase 1 does not enable the old initializer or rebuild persistence.

### Home3 navigation and layout

[Issue #2914](https://github.com/ORNL-AMO/VERIFI/issues/2914). Depends on Home1 and Home2.

Implemented contracts are owned by [Home workspace](v1-home-workspace.md): owner-local navigation/defaults/order and empty recovery, dashboard lifecycle, complete-recipe catalog boundary, protected typed drafts and publication-only recovery, note/shortcut/saved-chart widget structure, keyboard/pointer layout controls, and responsive/committed print order. Blank and saved-dashboard support are implemented groundwork for Phase 2, not standard-screen features. Human review/QA and issue acceptance remain separate.

### Home4 built-in rendering and linked visualization embedding

[Issue #2915](https://github.com/ORNL-AMO/VERIFI/issues/2915). Uses Home2/Home3 and the saved-definition/provider capabilities needed by each chart. Full Vis9 capture coverage is not a prerequisite; capturing an existing screen and rendering a supported configuration are separate entry paths.

- [x] Implement the built-in reference/preference/compatibility contracts; preserve existing GUID links and durable owner choices.
- [x] Render built-in configurations and linked saved charts through the shared pipeline with visible source context and explicit named-analysis versus reporting-following behavior. Default viewing must create no saved visualization records.
- [x] Resolve Active for reporting bindings against current committed owner settings; preserve exact named bindings and explain absent/invalid selections.
- [x] Extend embedding capabilities for supported display overrides, date precedence, session exploration, and Save as dashboard defaults.
- [x] Implement protected built-in customization drafts, explicit save/materialization and chart open/return, repair/replacement, retry and recovery without viewing-time writes or orphan records. Existing saved-chart edits retain explicit shared-link semantics.
- [x] Bound demand to active widgets and reject obsolete account/dashboard/definition/source requests; cover native Worker/browser journeys where affected.

Merged Home4 infrastructure does not establish Home6 composition/parity acceptance, paginated print-output QA or human issue acceptance.

### Home5 summaries and supporting widgets

[Issue #2916](https://github.com/ORNL-AMO/VERIFI/issues/2916). Depends on Home1–Home4 and Vis5.

Actions, reporting goals/progress and measured utility summary/detail/source-comparison capabilities are implemented in their owning workspace contract; water subtype/emissions category and selected-period facility adapters are implemented; annual equipment/owner summaries and optional account maps with complete accessible tables are implemented; final delivery review/QA retains the acceptance below. Complete compositions and human QA remain separate.

Prioritize the actions/goals needed by the complete first Home, then the summaries/tables needed by each next overview. Optional maps and broader adapters need not block templates that do not use them; required composition elements must not be omitted.

- [ ] Implement goal cards, reporting-following progress summaries, and latest-per-facility progress comparisons using existing authoritative calculations.
- [ ] Implement prioritized actions with existing v1 status preferences/destinations and applicable scope.
- [ ] Implement summary/detail/source tables, water subtype and emissions-category adapters, selected-period facility comparisons, and optional portfolio maps with accessible alternatives. These additions are explicit Home delivery work, not assumed existing saved-chart capabilities.
- [ ] Preserve unavailable rows, through-dates, goal/analysis baseline distinctions, missing costs, true zeros, incomplete coverage, and equipment estimate provenance.

### Home6 / Phase 1: standard Home screens

[Issue #2917](https://github.com/ORNL-AMO/VERIFI/issues/2917). Complete standard compositions reuse Home4/Home5 capabilities and compatibility contracts. Update the issue's original template acceptance before implementation; full authoring, optional-widget parity and broader Vis10 acceptance do not block these releases.

Follow the [Home6 page delivery plan](v1-home6-plan.md) one page at a time, beginning with the populated default Home. Each page includes implementation, validation, documentation and a focused PR, followed by maintainer page review before starting the next. The specification and content map remain the behavior and disposition owners.

Home version 1 is registered for direct read-only first entry, including conditional water progress and truthful setup states. The Energy Consumption first draft adds measured comparisons, facility drill-down, Settings, and reporting context. Its remaining analysis charts and acceptance are tracked in the [page delivery plan](v1-home6-plan.md#page-2-energy-consumption). Water Consumption, Energy Footprint, Cost Overview, and Emissions Overview remain pending.

- [ ] Ship complete, versioned standard screens in the [delivery order](v1-home6-plan.md), without persisting Home state or populating the visualization library. Verify fixed navigation and temporary browsing.
- [ ] Apply owner-scoped water eligibility, account emissions settings and live membership. Verify category-specific Goal & Analysis on each consumption screen and estimates only on Energy Footprint.
- [ ] Complete Phase 1 content acceptance against the content map and distinguish deferred authoring content from launch parity.
- [ ] Exercise dense portfolios, single-facility presentation, reporting-selection changes, incompatible settings/calendars, source deletion, themes, keyboard access, responsive layouts and printing. Check Electron where its runtime boundary changes.

### Phase 2: customizable Home

Follow the [customizable Home scope](v1-home6-plan.md#phase-2-customizable-home) after the standard-screen rollout. Release Blank, editable starters and saved user-owned dashboards with protected editing, saved links, durable choices and optional widgets. Reuse the existing Home2–Home4 contracts; track authoring and durability acceptance independently from Phase 1. No standalone Goal Progress template is planned.

## Validation

Use the [testing policy](testing.md), validation planner and [PR workflow](agents/pr-workflow.md). Documentation-only changes require source/link/command inspection, `npm run docs:check` and whitespace checks, without artificial app tests or unrelated builds. Runtime releases require focused tests and the matching scenarios in the specification. Human review and QA retain issue closure.
