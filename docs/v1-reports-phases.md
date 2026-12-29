# V1 Reports remaining work

Active delivery reference for [Reports foundation #2790](https://github.com/ORNL-AMO/VERIFI/issues/2790) and its report migrations. [Report architecture](v1-reports-architecture.md) owns current contracts and extension patterns; the [scope-qualified catalog](../src/app/v1/reports/catalog/report-catalog.ts) owns implemented/pending capabilities. Issue bodies own detailed acceptance, not this document.

## Current foundation and decisions

The unified inventory and saved-report lifecycle are implemented. Account/facility hosts share Setup, applicable Data Checks, Report stages, typed editing, guarded navigation, status destinations, and runtime registration. Pending content is distinct from saved-configuration status; opening an existing report preserves settings/GUIDs and does not reconcile ownership on browse. Single-facility presentation retains account-backed reports through explicit hidden analysis pairs.

Better Plants has energy/water setup, explicit analysis review, in-app official-form content, direct PDF, and template-compatible Excel. Facility Analysis has typed setup, selected-year checks/review, continuous in-app content, PDF, and PowerPoint. Data Quality has selected meter/predictor content and PDF output; account and facility Modeling have in-app content, PDF, and PowerPoint. These reports support fullscreen presentation with a full-window fallback through an opt-in shared report capability. Outputs share snapshot/readiness and delivery infrastructure. Existing calculations, v0 behavior, persisted relationships, templates, and known compatibility quirks remain authoritative.

Facility and account Emission Factors have typed Setup, in-app Report, PDF output, and fullscreen presentation with the shared window fallback. They reuse neutral factor assembly, v1 tables, and PDF category composition; retain scope-specific history-based year choices; require start before end; and preserve legacy display conventions. Account results remain separate by facility.

Account Emissions has typed Setup, in-app Report, PDF, template-compatible Excel, and shared fullscreen presentation under the existing `betterClimate` saved type. It reuses canonical workspace calendarization and neutral legacy-compatible aggregation, with owned facility/group selection and no analysis-review stage. PowerPoint and browser printing remain deferred.

Build each remaining report as a feature-owned runtime using shared editing/check/result/output capabilities. Do not add report-type branches to the workbench. Output support is explicit per format. In-app completion does not establish output or release acceptance.

Account and facility Modeling have Setup, Report, Present mode, PDF, and PowerPoint output through shared modeling calculations, projections, presentation, and file composition. Both remain diagnostic without review acknowledgment and accept baseline/partial years. Account Modeling retains the saved `analysis` type; its legacy executive-summary Excel output uses the shared session export lifecycle.

Facility and Account Savings provide Setup, Data Checks, Report, Present, PDF, and PowerPoint. They share neutral savings period helpers, tables, charts, and document composition. Account Savings adds portfolio totals, facility breakdowns, and facility performance using the existing account and performance calculations.

Facility Cost Savings provides Setup, Data Checks, Report, Present, and PDF, preserving site-energy/water rates, blended-meter calculation, bill comparisons, and legacy calculation rules. Backup imports retain group-keyed rate relationships. PowerPoint, Excel, and browser printing remain outside this migration.

Account Performance has typed Setup, selected-year Data Checks, and complete in-app utility/facility/group content, including rankings and metric detail tables. Baseline-only reports remain supported. PDF and fullscreen/window presentation use the shared report output and presentation workflows. PowerPoint, dedicated browser printing and issue-owned release acceptance remain follow-up work.

## Remaining migrations and dependencies

| Owner | Work |
| --- | --- |
| Facility reports | Data Overview [#2792](https://github.com/ORNL-AMO/VERIFI/issues/2792). Reuse current lifecycle and report adapters. |
| Account reports | Data Overview [#2799](https://github.com/ORNL-AMO/VERIFI/issues/2799), Other Impacts [#2805](https://github.com/ORNL-AMO/VERIFI/issues/2805). |
| Implemented reports | Better Plants [#2804](https://github.com/ORNL-AMO/VERIFI/issues/2804), Facility Analysis [#2793](https://github.com/ORNL-AMO/VERIFI/issues/2793), Data Quality [#2797](https://github.com/ORNL-AMO/VERIFI/issues/2797), facility Emission Factors [#2798](https://github.com/ORNL-AMO/VERIFI/issues/2798), account Emission Factors [#2803](https://github.com/ORNL-AMO/VERIFI/issues/2803), facility Modeling [#2795](https://github.com/ORNL-AMO/VERIFI/issues/2795), account Savings [#2800](https://github.com/ORNL-AMO/VERIFI/issues/2800), account Modeling [#2801](https://github.com/ORNL-AMO/VERIFI/issues/2801), and facility Cost Savings [#2796](https://github.com/ORNL-AMO/VERIFI/issues/2796) retain issue-owned remaining acceptance; implementation is not automatic issue closure. |
| Shared output | [#2791](https://github.com/ORNL-AMO/VERIFI/issues/2791) supplies the implemented PDF/PPTX/XLSX foundation; later reports provide their own adapters. Final cross-report output verification belongs to [#2806](https://github.com/ORNL-AMO/VERIFI/issues/2806). |
| Performance follow-up | Account Performance [#2802](https://github.com/ORNL-AMO/VERIFI/issues/2802) retains PowerPoint, dedicated browser printing and issue-owned release acceptance. |

## Acceptance gaps

- Native Electron interaction and manual screen-reader verification remain unperformed for the Reports foundation. Chromium keyboard/layout checks do not satisfy these manual gaps.
- Browser printing, presentation adoption by other reports, remaining report content/formats, and final cross-report release verification remain separate work.
- Account Emissions PowerPoint and browser printing remain separate from its PDF/Excel output.
- Preserve explicit unavailable fixes for settings/content that have not migrated. Do not represent a saved configuration or working status link as implemented report content.

Apply [testing policy](testing.md) and the [validation workflow](../.agents/skills/validate-web-and-electron/SKILL.md) to each implementation. Report-specific checks protect authoritative values, lifecycle/cancellation, generated-file structure and layout, GUID/backup relationships, and scoped navigation; integrated output acceptance does not defer each report's focused checks.
