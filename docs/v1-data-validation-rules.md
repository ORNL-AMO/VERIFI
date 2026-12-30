# V1 Data Validation and Status Rules

This document is the human-readable contract for validation in the production v1 workspace. It is intended for product, design, engineering, QA, and support. Source code and tests remain executable truth; any intentional rule change must update this document, the rule catalog, presentation copy, and tests together.

## Status language

| Severity | Meaning |
| --- | --- |
| Error | Data or configuration is invalid, incomplete, or prevents a dependent result from being trusted. |
| Warning | Work can continue, but the user should review or correct the condition. |
| Information | Context the user should understand but does not need to resolve. |
| Valid | No findings apply. Valid is a summary state, not a finding. |

Findings use one of five categories: **configuration**, **completeness**, **currency**, **quality**, or **readiness**. A scope summary uses its most severe finding: error, warning, information, then valid. Pending or failed evaluation is never presented as valid.

## Data presentation scope

Data inventories and their support panel show data findings only: account/facility setup, meters, and predictors. Facility tiles exclude analysis, analysis-group, and report findings from status, attention filters/ordering, counts, and inline descriptions. Data support Todos and discarded warnings use the same scope. Analysis and Reports retain their existing findings in their own sections. This presentation boundary does not suppress rule evaluation or change severity, dismissal, or pending/unavailable states.

## Todo behavior

- Todos include errors subject to the facility closure exception below.
- Warnings that require user remediation are included, even when their v1 fix workflow is not available yet.
- Informational findings and statistical-outlier warnings are not global Todos.
- To-do rows open the narrowest useful v1 screen. Rows without a destination expand to show the finding and why the fix is unavailable. Sidebar and Home labels use record names. In a single-facility workspace, the facility name is implicit. Analysis-group labels include the analysis and meter group, with a numbered fallback for an unnamed or missing group.
- Closed facilities omit prompts to add meters, meter groups, or predictors, set facility goals, or create an energy analysis from Todos. Account prompts and setup requirements for existing historical work still apply. Historical data gaps and quality findings remain available.
- Errors and informational findings cannot be discarded. Any warning can be discarded for its current evidence occurrence; it is removed from active status summaries, Todos, cards, inline findings, and workbench indicators until its evidence changes or the user restores it from the Todos panel.
- Warning dismissal is an account-owned presentation preference. It does not change validation inputs, rule evaluation, stored source data, or domain exceptions. Full account backups preserve it; facility-only backups do not transfer it.
- Sidebar discard takes effect when the preference saves. Undo restores the most recent sidebar discard while that warning is still in scope. Earlier discarded warnings are available under **Discarded warnings**. Discard and restore recheck the active account, warning state, and matching evidence before writing.
- In Facility Settings > Data Validation, **Use Company Setting** applies current and future company values to one alert group. The **Company Setting** and **Facility Setting** chips identify the source. **Modify this facility** starts an override from the effective company values. A legacy facility staleness setting without an inheritance flag remains an override.
- **Unusual readings** controls expected-range status warnings for meter consumption, meter cost, and predictor values together. The alerts default to enabled and follow company settings unless the facility overrides them. Their inheritance is independent of data staleness.
- Disabling expected-range warnings suppresses the three statistical-outlier findings, including locally generated report alerts while status is unavailable. Quality Report statistics, expected ranges, chart markers, and accessible outlier information remain unchanged. Other warnings and errors still apply. Re-enabling resumes existing evidence-based dismissal behavior without clearing saved dismissals.
- Workspace status uses shared outlier statistics and finding evidence without constructing Quality Report charts or date labels. It skips outlier calculations when the effective expected-range setting is disabled.
- Settings > Data Validation controls weather station gap warnings independently of staleness and expected-range warnings. The default is on at 12 hours. Facilities inherit the account unless they override it. An edited cutoff saves when you leave the field or press Enter. Turning warnings off retains the last valid submitted cutoff. A warning applies only when an elapsed interval exceeds the cutoff, including at the start and end of the month.
- Turning off gap warnings removes time-gap alerts and highlights, not missing source data, revised weather readings, or missing predictor months. Missing values are identified from the original hourly readings, before numeric conversion. Older readings store one combined warning: it is displayed as saved while warnings are on and hidden while they are off. Use the existing source refresh to apply the configured cutoff to those readings. Newly calculated and refreshed readings retain separate source evidence so settings changes take effect without rewriting readings, reloading hourly data, or clearing dismissals.
- Todos are grouped and sorted by severity, affected record, and stable rule code.

## Account and facility rules

| Rule code | Finding | Severity / category | Trigger and behavior | Todo and remediation |
| --- | --- | --- | --- | --- |
| `account.configuration.default-name` | Finish account setup | Warning / configuration | The account still uses the default `New Account` name. | Yes; Account Settings > Profile. |
| `account.facilities.missing` | Add a facility | Error / readiness | The account has no facilities. | Yes; Account Settings > Portfolio. |
| `facility.meters.missing` | Add utility meters | Error / readiness | The facility has no meters. | Yes; Facility Data > Meters. |
| `facility.meter-groups.missing` | Add meter groups | Warning / readiness | The facility has meters but no meter groups. | Yes; Facility Data > Meter Grouping. |
| `facility.predictors.missing` | Add predictors | Error / readiness | The facility has no predictors. This remains a facility-wide readiness finding. | Yes; Facility Data > Predictors. |
| `goal.energy.setup` / `goal.water.setup` | Set your energy goal / Set your water goal | Warning / readiness | The account or facility has usable calendarized data for the utility and lacks a valid goal or a saved decision to keep it off. Single-facility workspaces use the facility goal. | Yes; the owning account or facility Goals settings. |
| `facility.analysis.energy.create` | Create an energy analysis | Warning / readiness | The facility has a valid energy goal and usable readings for a common complete reporting year across its active meters assigned to Energy groups. It has no saved energy analysis. The draft uses the goal baseline if complete or the latest complete energy year. | Yes; open the facility-scoped Energy creation panel. |

Account summaries include account findings and all descendant facility, data, analysis, and report findings. Facility summaries include their descendant meter, predictor, analysis, and report findings. Aggregation does not create duplicate parent findings.

Status can reuse facility, data, and facility-analysis findings when their workspace inputs, canonical calendarization coverage, and evaluation date are unchanged. Account analysis and report readiness are still evaluated on the current revision using those findings.

## Meter rules

| Rule code | Finding | Severity / category | Trigger and exceptions | Todo and remediation |
| --- | --- | --- | --- | --- |
| `meter.configuration.invalid` | Complete meter setup | Error / configuration | One or more applicable required fields are missing or invalid. Evidence names the fields. | Yes; meter Settings. |
| `meter.data.missing` | Add meter readings | Error / completeness | The meter has no readings. Derived gap, currency, and outlier findings are suppressed. | Yes; meter Readings. |
| `meter.data.duplicate-date` | Resolve duplicate readings | Error / quality | Multiple readings use the same complete reading date. | Yes; meter Readings. |
| `meter.data.negative` | Review negative readings | Error / quality | Energy use or volume is negative and negative values are not allowed. | Yes; meter Readings or Settings. |
| `meter.data.gap` | Fill missing meter data | Error / completeness | Monthly data has a missing month, or annual data has a missing year, between the first and last entry. | Yes; meter Readings. |
| `meter.calendarization.missing` | Select a calendarization method | Warning / configuration | No meter-reading data application/calendarization method is selected. | Yes; meter Settings. |
| `meter.currency.stale` | Update stale meter data | Warning / currency | The latest entry is older than the configured threshold. When facility lag also applies, it is included as evidence instead of a second currency finding. | Yes; meter Readings. |
| `meter.currency.behind-facility` | Bring meter data current | Warning / currency | The meter ends before the facility's latest meter month and is not already stale. | Yes; meter Readings. |
| `meter.quality.consumption-outlier` | Review consumption outliers | Warning / quality | The meter-quality calculation finds one or more consumption outliers. | Context only; Quality Report. |
| `meter.quality.cost-outlier` | Review cost outliers | Warning / quality | The meter-quality calculation finds one or more cost outliers. | Context only; Quality Report. |

Required meter configuration includes applicable name, source, starting and energy units, fuel, phase, heat capacity, site-to-source value, water type, vehicle settings, GWP option, green-purchase fraction, and charge name/type. A missing stored heat capacity is considered configured when the value shown in Meter Settings can be deterministically derived from the selected standard or custom fuel and units; validation does not write that derived value back to the meter. An explicitly invalid heat capacity remains an error. Independent findings may coexist.

## Predictor rules

| Rule code | Finding | Severity / category | Trigger and exceptions | Todo and remediation |
| --- | --- | --- | --- | --- |
| `predictor.data.missing` | Add predictor data | Error / completeness | The predictor has no entries. Derived gap, currency, weather, and outlier findings are suppressed. | Yes; Predictor Readings. |
| `predictor.data.duplicate-month` | Resolve duplicate predictor data | Error / quality | Multiple entries use the same month and year. | Yes; Predictor Readings. |
| `predictor.data.gap` | Fill missing predictor data | Error / completeness | A month is missing between the first and last entry. | Yes; Predictor Readings can preview and fill internal gaps with zero. |
| `predictor.data.negative` | Review negative predictor data | Error / quality | A value is negative and negative values are not allowed. | Yes; Predictor Readings, with Predictor Settings available to allow valid negative values. |
| `predictor.currency.stale` | Update stale predictor data | Warning / currency | The latest entry is older than the configured threshold. Facility lag is included as evidence when both apply. | Yes; Predictor Readings. |
| `predictor.currency.behind-facility` | Bring predictor data current | Warning / currency | Predictor data ends before the facility's latest meter month and is not already stale. | Yes; Predictor Readings. |
| `predictor.weather.warning` | Review weather data | Warning / quality | A weather predictor has a source gap above the effective cutoff, missing source data, a legacy combined warning while gap warnings are on, or revised source data that has not been reconciled or ignored. | Yes; Predictor Readings supports manual overrides, reviewed source refresh, range maintenance, and restoration of calculated values. |
| `predictor.quality.outlier` | Review predictor outliers | Warning / quality | One or more finite values fall outside Median +/- 5 MAD. When MAD is zero, no values are classified as outliers. Evidence includes the count and affected periods. | Context only; Predictor Quality Report. |

Independent predictor problems are all reported; one warning cannot hide an error. Predictor warnings can be discarded from Readings or Quality Report and restored from the Todos panel.

## Date and exception rules

- Staleness uses the effective account/facility setting of 2, 3, 6, or 12 months; the default is 3 months.
- A date exactly on the threshold is current. It becomes stale only when older than the threshold.
- Evaluation receives an explicit date. It does not read the clock inside individual rules.
- Status evaluates dates, completeness, and scale-invariant quality evidence from the current account's canonical calendarization result. Display units and Site/Source preferences do not change validation findings; workbenches convert only the selected display slice on demand.
- **Ignore date status checks** suppresses both stale and behind-facility findings.
- Records marked **no longer in use** are compared with their configured stop month/year and are not wall-clock stale.
- In the closing month, wall-clock staleness stops. A scheduled closure leaves the current Todo rules in effect until that month begins. Data is expected through the closing month or an earlier record stop month, subject to the record's date exceptions. For calendar-year meters, the final expected period is the corresponding year. A late bill can satisfy coverage for the service months it covers. Later saved readings can reveal historical gaps, and automatic repair offers only gaps through the reporting cutoff.
- **Allow negative values** suppresses negative-value findings.
- **Ignore weather warnings** suppresses only the weather finding.
- Validation never mutates, rounds, repairs, or otherwise rewrites stored data.
- A discarded warning becomes active again when its structured evidence changes. Changing an underlying domain exception can still clear the raw finding entirely.

## Facility and account analysis rules

| Rule code family | Severity / category | Rules |
| --- | --- | --- |
| `analysis.configuration.*` | Error / configuration | A facility analysis requires a name, at least one group, a valid baseline year within available complete data years, and a linked banking analysis when banking is enabled. |
| `analysis-group.setup.*` | Error / configuration or completeness | Applicable groups require meters, production variables, complete model inputs, valid dates spanning at least 12 months, required readings, valid baseload settings, and valid banking years. Skipped groups produce no setup findings. |
| `analysis-group.model.invalid` | Warning / quality | A selected generated regression model has critical, moderate, or minor warnings. The finding links to Regression and retains the selected model and its warning evidence. |
| `analysis-group.inputs.invalid` | Warning / quality | An included meter or predictor has data/setup errors, unless a specific analysis requirement is also invalid and already produces an error. |
| `account-analysis.configuration.*` | Error / configuration | Account analyses require a name, baseline year, facility selections, and valid linked facility analyses. |
| `account-analysis.children.warning` | Warning / quality | One or more included facility analyses has warnings. |

Regression-only group setup findings link to the Regression tab; meter assignment, intensity, baseload, and banking findings continue to link to Group Setup.

Generated regression groups require a selected model, model year, constant, and required coefficients. User-defined regression groups require start/end months and years, constant, coefficients, and complete meter/predictor data for the selected period. V1 checks coverage using the analysis facility's readings, without running the legacy group status pass.

## Report rules

| Rule code family | Severity / category | Rules |
| --- | --- | --- |
| `report.configuration.*` | Error / configuration | Reports require a name, valid type, and the fields required by that type. Required years and dates must be numeric. |
| `report.dates.invalid` | Error / configuration | Start dates must precede end dates. Report year cannot precede baseline year where that comparison applies. |
| `report.analysis.invalid` | Error / readiness | Reports that require an analysis must reference an existing analysis without setup errors. |
| `report.data.incomplete` | Error / completeness | Facility cost-savings reports require complete source data; facility data-quality reports and account Emissions reports require a selection resolving to available owned sources. |
| `report.analysis.warning` | Warning / quality | A structurally valid report inherits a warning from its linked analysis. |

Report findings contribute to their facility or account summary. Account and facility Emission Factors share period validation: both years must be integers from 1800 through 9999, and start must precede end. Account factors require years only, without month fields; their missing-year and invalid-period findings open account report Setup. Incomplete drafts remain saveable.

Facility Data Quality selection completeness is derived from current owned records rather than trusting the saved `missingSelection` flag. Analysis mode requires an available facility analysis and available referenced production predictors; manual mode requires at least one selected meter or predictor with no unavailable selections. Statistical/model quality findings do not prevent inspecting data quality. Reading a report does not repair its settings; explicit setup saves maintain the existing compatibility flag. Missing selections can save as drafts while Continue remains disabled. No Data Checks or acknowledgment stage is added.

Facility Analysis report years may equal the linked analysis baseline; years before baseline and unavailable full-year selections block generation. Data Checks and acknowledgment cover only the selected report year, independently of historical annual rows or visible report sections. Account report period rules remain unchanged.

### Explicit report analysis review

Migrated Better Plants and facility Analysis reports validate the selected report year before displaying report content. Clean checks complete without acknowledgment; issues require explicit review. Visiting Data Checks never confirms review. Existing blocking findings and critical model issues prevent confirmation; warnings remain visible and can be acknowledged. A Report route that still requires review remains reachable but shows a review action instead of values.

Confirmation is shared by reports using the same canonical analysis, reporting year, checks version, and dependency fingerprint. Better Plants validates and acknowledges only the selected report year, even when **Include all years** adds historical report pages. Calculation/validation input changes or selecting a different report year require fresh checks; name, contact, note, and display-option edits do not. This gate is separate from configuration status and warning dismissal: dismissing a warning does not confirm review or bypass critical model checks. Legacy visited flags do not establish freshness. See [V1 report architecture](v1-reports-architecture.md#explicit-shared-analysis-review).

## Maintenance requirement

Every validation change must update this document, the stable rule catalog, presentation copy, and automated tests in the same change. New rules must define severity, category, evidence, scope, Todo behavior, exceptions, and remediation availability before implementation.

## Intentional differences from v0

- v1 emits every independent applicable finding instead of selecting one status action by priority. This prevents a currency warning from hiding a missing-data or duplicate-data error.
- Staleness uses the evaluation date supplied to the engine; it does not read the wall clock inside individual record checks.
- Findings contain stable codes and evidence only. URLs, user-facing copy, Todo inclusion, and workflow availability live in the v1 presentation catalog.
- Meter configuration findings identify all affected fields instead of exposing only one invalid flag.
- Statistical outliers appear as resource status warnings when enabled and are intentionally excluded from global Todos. Quality Reports retain their statistical outlier information even when these warnings are disabled.
- v1 may therefore show more findings than v0 for the same account. This is expected; no v0 status behavior is changed.
