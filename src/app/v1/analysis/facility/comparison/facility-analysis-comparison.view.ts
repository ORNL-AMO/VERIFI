import { AnalysisGroup, AnnualAnalysisSummary } from '@data/models/analysis';
import { IdbAnalysisItem } from '@data/models/idbModels/analysisItem';
import { IdbFacility } from '@data/models/idbModels/facility';
import { IdbUtilityMeterGroup } from '@data/models/idbModels/utilityMeterGroup';
import { MeterResultsChartMetric, MeterResultsChartRow } from '@app/v1/shared/charts/metric-results-chart.models';
import {
  AnalysisResultMarker,
  annualResultMarkers,
  orderedUniqueResultMarkers
} from '@app/v1/shared/analysis-results/result-markers/analysis-result-markers';
import { buildFacilityAnalysisGroupModelViews } from '../group-model-roster/facility-analysis-group-model.view';
import { FacilityAnalysisInventoryCard } from '../facility-analysis.models';

export interface FacilityAnalysisComparisonField {
  readonly id: string;
  readonly label: string;
  readonly firstValue: string;
  readonly secondValue: string;
  readonly different: boolean;
}

export interface FacilityAnalysisComparisonGroup {
  readonly id: string;
  readonly name: string;
  readonly fields: readonly FacilityAnalysisComparisonField[];
  readonly different: boolean;
}

export interface FacilityAnalysisComparisonAnnualCell {
  readonly actual: number | null;
  readonly adjusted: number | null;
  readonly savings: number | null;
  readonly annualImprovement: number | null;
  readonly totalImprovement: number | null;
  readonly markers: readonly AnalysisResultMarker[];
  readonly incomplete: boolean;
}

export interface FacilityAnalysisComparisonAnnualRow {
  readonly year: number;
  readonly yearLabel: string;
  readonly first?: FacilityAnalysisComparisonAnnualCell;
  readonly second?: FacilityAnalysisComparisonAnnualCell;
}

export interface FacilityAnalysisComparisonAnnualTable {
  readonly id: 'first' | 'second';
  readonly analysisName: string;
  readonly unit: string;
  readonly rows: readonly {
    readonly year: number;
    readonly yearLabel: string;
    readonly result?: FacilityAnalysisComparisonAnnualCell;
  }[];
}

export interface FacilityAnalysisComparisonView {
  readonly first: FacilityAnalysisInventoryCard;
  readonly second: FacilityAnalysisInventoryCard;
  readonly analysisFields: readonly FacilityAnalysisComparisonField[];
  readonly groups: readonly FacilityAnalysisComparisonGroup[];
  readonly annualRows: readonly FacilityAnalysisComparisonAnnualRow[];
  readonly annualTables: readonly FacilityAnalysisComparisonAnnualTable[];
  readonly annualMarkers: readonly AnalysisResultMarker[];
  readonly firstUnit: string;
  readonly secondUnit: string;
  readonly useChartCompatible: boolean;
  readonly useChartUnavailableMessage?: string;
  readonly useChartRows: readonly MeterResultsChartRow[];
  readonly useChartMetrics: readonly MeterResultsChartMetric[];
  readonly improvementChartRows: readonly MeterResultsChartRow[];
  readonly improvementChartMetrics: readonly MeterResultsChartMetric[];
  readonly firstResultMessage?: string;
  readonly secondResultMessage?: string;
  readonly bothResultsReady: boolean;
}

export function buildFacilityAnalysisComparisonView(
  first: FacilityAnalysisInventoryCard,
  second: FacilityAnalysisInventoryCard,
  facility: Pick<IdbFacility, 'fiscalYear'>,
  meterGroups: readonly IdbUtilityMeterGroup[],
  analyses: readonly IdbAnalysisItem[]
): FacilityAnalysisComparisonView {
  const firstAnnual = readyAnnualRows(first);
  const secondAnnual = readyAnnualRows(second);
  const annualRows = buildAnnualRows(firstAnnual, secondAnnual, facility);
  const firstUnit = comparisonUnit(first) || 'Not set';
  const secondUnit = comparisonUnit(second) || 'Not set';
  const useChartCompatible = first.category === second.category
    && comparisonUnit(first) === comparisonUnit(second)
    && (first.category === 'water' || first.analysis.energyIsSource === second.analysis.energyIsSource);
  return {
    first,
    second,
    analysisFields: buildAnalysisFields(first, second, analyses),
    groups: buildGroupComparisons(first.analysis, second.analysis, meterGroups, analyses),
    annualRows,
    annualTables: buildAnnualTables(annualRows, first.analysis.name, second.analysis.name, firstUnit, secondUnit),
    annualMarkers: orderedUniqueResultMarkers(annualRows.flatMap(row => [
      ...(row.first?.markers ?? []),
      ...(row.second?.markers ?? [])
    ])),
    firstUnit,
    secondUnit,
    useChartCompatible,
    useChartUnavailableMessage: useChartCompatible
      ? undefined
      : useChartCompatibilityMessage(first, second),
    useChartRows: buildChartRows(annualRows, 'use'),
    useChartMetrics: useChartMetrics(first, second),
    improvementChartRows: buildChartRows(annualRows, 'improvement'),
    improvementChartMetrics: improvementChartMetrics(first, second),
    firstResultMessage: resultMessage(first),
    secondResultMessage: resultMessage(second),
    bothResultsReady: first.outcome.state === 'ready' && second.outcome.state === 'ready'
  };
}

function buildAnalysisFields(
  first: FacilityAnalysisInventoryCard,
  second: FacilityAnalysisInventoryCard,
  analyses: readonly IdbAnalysisItem[]
): readonly FacilityAnalysisComparisonField[] {
  const fields = [
    comparisonField('status', 'Status', first.statusLabel, second.statusLabel),
    comparisonField('baseline', 'Baseline year', yearValue(first.analysis.baselineYear), yearValue(second.analysis.baselineYear)),
    comparisonField('category', 'Category', categoryLabel(first), categoryLabel(second)),
    comparisonField('unit', 'Unit', comparisonUnit(first) || 'Not set', comparisonUnit(second) || 'Not set'),
    comparisonField('basis', 'Basis', basisLabel(first), basisLabel(second))
  ];
  if (!first.analysis.hasBanking && !second.analysis.hasBanking) return fields;
  return [
    ...fields,
    comparisonField('banking-enabled', 'Banking enabled', bankingEnabledLabel(first.analysis), bankingEnabledLabel(second.analysis)),
    comparisonField(
      'banking-source',
      'Banking source',
      bankingSourceLabel(first.analysis, analyses),
      bankingSourceLabel(second.analysis, analyses),
      bankingSourceKey(first.analysis),
      bankingSourceKey(second.analysis)
    )
  ];
}

function buildGroupComparisons(
  first: IdbAnalysisItem,
  second: IdbAnalysisItem,
  meterGroups: readonly IdbUtilityMeterGroup[],
  analyses: readonly IdbAnalysisItem[]
): readonly FacilityAnalysisComparisonGroup[] {
  const firstGroups = new Map((first.groups ?? []).map(group => [group.idbGroupId, group]));
  const secondGroups = new Map((second.groups ?? []).map(group => [group.idbGroupId, group]));
  const firstModels = new Map(buildFacilityAnalysisGroupModelViews(first, meterGroups).map(group => [group.id, group]));
  const secondModels = new Map(buildFacilityAnalysisGroupModelViews(second, meterGroups).map(group => [group.id, group]));
  const names = new Map(meterGroups.map(group => [group.guid, group.name || 'Untitled group']));
  const configuredIds = new Set([...firstGroups.keys(), ...secondGroups.keys()]);
  const orderedIds = [
    ...meterGroups.map(group => group.guid).filter(guid => configuredIds.has(guid)),
    ...[...configuredIds]
      .filter(guid => !names.has(guid))
      .sort((left, right) => left.localeCompare(right))
  ];

  return orderedIds.map((id, index) => {
    const firstGroup = firstGroups.get(id);
    const secondGroup = secondGroups.get(id);
    const firstModel = firstModels.get(id);
    const secondModel = secondModels.get(id);
    const fields: FacilityAnalysisComparisonField[] = [
      comparisonField('inclusion', 'Participation', participationLabel(firstGroup), participationLabel(secondGroup)),
      comparisonField('method', 'Analysis method', firstModel?.methodLabel ?? 'Not configured', secondModel?.methodLabel ?? 'Not configured'),
      comparisonField(
        'predictors',
        'Selected predictors',
        predictorLabel(firstGroup),
        predictorLabel(secondGroup),
        predictorKey(firstGroup),
        predictorKey(secondGroup)
      ),
      comparisonField('model', 'Model context', modelContextLabel(firstGroup, firstModel?.modelLabel), modelContextLabel(secondGroup, secondModel?.modelLabel)),
      comparisonField('equation', 'Modeled equation', firstModel?.equationLabel ?? 'Not configured', secondModel?.equationLabel ?? 'Not configured'),
      comparisonField('baseload', 'Legacy baseload', baseloadLabel(firstGroup), baseloadLabel(secondGroup))
    ];
    if (first.hasBanking || second.hasBanking) {
      fields.push(comparisonField(
        'banking',
        'Banking setup',
        groupBankingLabel(first, firstGroup, analyses),
        groupBankingLabel(second, secondGroup, analyses),
        groupBankingKey(first, firstGroup),
        groupBankingKey(second, secondGroup)
      ));
    }
    return {
      id,
      name: names.get(id) || firstModel?.name || secondModel?.name || `Meter group ${index + 1}`,
      fields,
      different: fields.some(field => field.different)
    };
  });
}

function buildAnnualTables(
  rows: readonly FacilityAnalysisComparisonAnnualRow[],
  firstName: string,
  secondName: string,
  firstUnit: string,
  secondUnit: string
): readonly FacilityAnalysisComparisonAnnualTable[] {
  return [
    {
      id: 'first',
      analysisName: firstName,
      unit: firstUnit,
      rows: rows.map(row => ({ year: row.year, yearLabel: row.yearLabel, result: row.first }))
    },
    {
      id: 'second',
      analysisName: secondName,
      unit: secondUnit,
      rows: rows.map(row => ({ year: row.year, yearLabel: row.yearLabel, result: row.second }))
    }
  ];
}

function buildAnnualRows(
  firstRows: readonly AnnualAnalysisSummary[],
  secondRows: readonly AnnualAnalysisSummary[],
  facility: Pick<IdbFacility, 'fiscalYear'>
): readonly FacilityAnalysisComparisonAnnualRow[] {
  const firstByYear = new Map(firstRows.map(row => [row.year, row]));
  const secondByYear = new Map(secondRows.map(row => [row.year, row]));
  const years = [...new Set([...firstByYear.keys(), ...secondByYear.keys()])]
    .filter(Number.isFinite)
    .sort((left, right) => left - right);
  return years.map(year => ({
    year,
    yearLabel: facility.fiscalYear === 'calendarYear' ? String(year) : `FY ${year}`,
    first: annualCell(firstByYear.get(year)),
    second: annualCell(secondByYear.get(year))
  }));
}

function annualCell(row: AnnualAnalysisSummary | undefined): FacilityAnalysisComparisonAnnualCell | undefined {
  if (!row) return undefined;
  const transition = row.isIntermediateBanked === true;
  return {
    actual: finiteValue(row.energyUse),
    adjusted: transition ? null : finiteValue(row.adjusted),
    savings: transition ? null : finiteValue(row.savings),
    annualImprovement: transition ? null : finiteValue(row.annualSavingsPercentImprovement),
    totalImprovement: finiteValue(row.totalSavingsPercentImprovement),
    markers: annualResultMarkers(row),
    incomplete: row.missingPredictorValue === true
  };
}

function buildChartRows(
  rows: readonly FacilityAnalysisComparisonAnnualRow[],
  kind: 'use' | 'improvement'
): readonly MeterResultsChartRow[] {
  return rows.map(row => ({
    periodKey: String(row.year),
    periodLabel: row.yearLabel,
    sortValue: row.year,
    values: kind === 'use'
      ? {
          firstActual: row.first?.actual ?? null,
          firstAdjusted: row.first?.adjusted ?? null,
          secondActual: row.second?.actual ?? null,
          secondAdjusted: row.second?.adjusted ?? null
        }
      : {
          firstAnnualImprovement: row.first?.annualImprovement ?? null,
          firstTotalImprovement: row.first?.totalImprovement ?? null,
          secondAnnualImprovement: row.second?.annualImprovement ?? null,
          secondTotalImprovement: row.second?.totalImprovement ?? null
        }
  }));
}

function useChartMetrics(
  first: FacilityAnalysisInventoryCard,
  second: FacilityAnalysisInventoryCard
): readonly MeterResultsChartMetric[] {
  const unit = comparisonUnit(first);
  return [
    { id: 'firstActual', label: `${first.analysis.name} actual`, unit, color: 'var(--v1-chart-series-1)' },
    { id: 'firstAdjusted', label: `${first.analysis.name} · Adjusted baseline use`, unit, color: 'var(--v1-chart-series-2)' },
    { id: 'secondActual', label: `${second.analysis.name} actual`, unit, color: 'var(--v1-chart-series-3)' },
    { id: 'secondAdjusted', label: `${second.analysis.name} · Adjusted baseline use`, unit, color: 'var(--v1-chart-series-4)' }
  ];
}

function improvementChartMetrics(
  first: FacilityAnalysisInventoryCard,
  second: FacilityAnalysisInventoryCard
): readonly MeterResultsChartMetric[] {
  return [
    { id: 'firstAnnualImprovement', label: `${first.analysis.name} annual improvement`, unit: '%', color: 'var(--v1-chart-series-1)' },
    { id: 'firstTotalImprovement', label: `${first.analysis.name} total improvement`, unit: '%', color: 'var(--v1-chart-series-2)' },
    { id: 'secondAnnualImprovement', label: `${second.analysis.name} annual improvement`, unit: '%', color: 'var(--v1-chart-series-3)' },
    { id: 'secondTotalImprovement', label: `${second.analysis.name} total improvement`, unit: '%', color: 'var(--v1-chart-series-4)' }
  ];
}

function comparisonField(
  id: string,
  label: string,
  firstValue: string,
  secondValue: string,
  firstComparisonValue = firstValue,
  secondComparisonValue = secondValue
): FacilityAnalysisComparisonField {
  return {
    id,
    label,
    firstValue,
    secondValue,
    different: normalize(firstValue) !== normalize(secondValue)
      || normalize(firstComparisonValue) !== normalize(secondComparisonValue)
  };
}

function participationLabel(group: AnalysisGroup | undefined): string {
  if (!group) return 'Not configured';
  if (group.analysisType === 'skip') return 'Excluded';
  if (group.analysisType === 'skipAnalysis') return 'Tracked without savings';
  return 'Included';
}

function predictorLabel(group: AnalysisGroup | undefined): string {
  if (!group) return 'Not configured';
  const predictors = selectedPredictors(group)
    .map(variable => variable.name)
    .filter(Boolean)
    .sort((left, right) => left.localeCompare(right));
  return predictors.length ? predictors.join(', ') : 'None';
}

function predictorKey(group: AnalysisGroup | undefined): string {
  if (!group) return 'not-configured';
  const predictorIds = selectedPredictors(group)
    .map(variable => variable.id)
    .filter(Boolean)
    .sort((left, right) => left.localeCompare(right));
  return predictorIds.length ? predictorIds.join('|') : 'none';
}

function selectedPredictors(group: AnalysisGroup): readonly { id: string; name: string }[] {
  const model = group.isGeneratedModel
    ? group.models?.find(item => item.modelId === group.selectedModelId)
    : undefined;
  return (model?.predictorVariables ?? group.predictorVariables ?? [])
    .filter(variable => model ? true : variable.productionInAnalysis);
}

function baseloadLabel(group: AnalysisGroup | undefined): string {
  if (!group) return 'Not configured';
  if (group.analysisType !== 'modifiedEnergyIntensity') return 'Not applicable';
  if (group.specifiedMonthlyPercentBaseload) return 'Monthly percentages';
  return Number.isFinite(group.averagePercentBaseload)
    ? `${group.averagePercentBaseload}% average`
    : 'Average not configured';
}

function groupBankingLabel(
  analysis: IdbAnalysisItem,
  group: AnalysisGroup | undefined,
  analyses: readonly IdbAnalysisItem[]
): string {
  if (!group) return 'Not configured';
  if (!analysis.hasBanking || !group.applyBanking) return 'Not applied';
  const source = analyses.find(item => item.guid === analysis.bankedAnalysisItemId)?.name || 'Unknown source';
  const applied = yearValue(group.bankedAnalysisYear);
  const baseline = yearValue(group.newBaselineYear);
  return `${source} · Applied ${applied} · New baseline ${baseline}`;
}

function groupBankingKey(analysis: IdbAnalysisItem, group: AnalysisGroup | undefined): string {
  if (!group) return 'not-configured';
  if (!analysis.hasBanking || !group.applyBanking) return 'not-applied';
  return [
    analysis.bankedAnalysisItemId || 'source-not-set',
    yearValue(group.bankedAnalysisYear),
    yearValue(group.newBaselineYear)
  ].join('|');
}

function bankingSourceLabel(analysis: IdbAnalysisItem, analyses: readonly IdbAnalysisItem[]): string {
  if (!analysis.hasBanking) return 'Not applicable';
  const source = analyses.find(item => item.guid === analysis.bankedAnalysisItemId)?.name;
  return source || 'Source not set';
}

function bankingSourceKey(analysis: IdbAnalysisItem): string {
  if (!analysis.hasBanking) return 'not-applicable';
  return analysis.bankedAnalysisItemId || 'source-not-set';
}

function bankingEnabledLabel(analysis: IdbAnalysisItem): string {
  return analysis.hasBanking ? 'Enabled' : 'Disabled';
}

function modelContextLabel(group: AnalysisGroup | undefined, modelLabel: string | undefined): string {
  if (!group || !modelLabel) return 'Not configured';
  if (group.analysisType === 'regression' && group.isGeneratedModel) return `Generated model · ${modelLabel}`;
  return modelLabel;
}

function categoryLabel(card: FacilityAnalysisInventoryCard): string {
  return card.category === 'water' ? 'Water' : 'Energy';
}

function comparisonUnit(card: FacilityAnalysisInventoryCard): string {
  return card.category === 'water' ? card.analysis.waterUnit : card.analysis.energyUnit;
}

function basisLabel(card: FacilityAnalysisInventoryCard): string {
  if (card.category === 'water') return 'Water';
  return card.analysis.energyIsSource ? 'Source energy' : 'Site energy';
}

function useChartCompatibilityMessage(
  first: FacilityAnalysisInventoryCard,
  second: FacilityAnalysisInventoryCard
): string {
  const reasons: string[] = [];
  if (first.category !== second.category) reasons.push('different categories');
  if (comparisonUnit(first) !== comparisonUnit(second)) reasons.push('different units');
  if (first.category === 'energy' && first.analysis.energyIsSource !== second.analysis.energyIsSource) {
    reasons.push('different site/source bases');
  }
  return `Actual and adjusted baseline use cannot share one chart because these analyses use ${reasons.join(' and ')}. Their percentage-improvement results remain comparable.`;
}

function readyAnnualRows(card: FacilityAnalysisInventoryCard): readonly AnnualAnalysisSummary[] {
  return card.outcome.state === 'ready' ? card.outcome.annualAnalysisSummaries : [];
}

function resultMessage(card: FacilityAnalysisInventoryCard): string | undefined {
  if (card.outcome.state !== 'ready') return card.outcome.message;
  return card.outcome.annualAnalysisSummaries.length ? undefined : 'No complete annual results';
}

function finiteValue(value: number): number | null {
  return Number.isFinite(value) ? value : null;
}

function yearValue(value: number): string {
  return Number.isFinite(value) ? String(value) : 'Not set';
}

function normalize(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}
