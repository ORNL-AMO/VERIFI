import type { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
import type { IdbFacility } from '@data/models/idbModels/facility';
import type { IdbPredictor } from '@data/models/idbModels/predictor';
import { predictorCapabilities, predictorChartSupport, predictorSeriesId, resolvePredictor } from '@domain/visualizations/predictor/predictor-source';
import { civilDate, fiscalYear, parseCivil } from '@domain/visualizations/utility/utility-periods';
import { utilityYearToDate, utilityYearToDateRange } from '@domain/visualizations/utility/utility-year-to-date';
import { createVisualizationDefinition, type PredictorVisualizationSource, type VisualizationChart, type VisualizationDefinition } from '@domain/visualizations/visualization-definition';
import type { VisualizationObservation, VisualizationSourceRequest } from '@domain/visualizations/visualization-source-provider';
import type { MeterResultsChartRow } from '@app/v1/shared/charts/metric-results-chart.models';
import { prepareMonthlyPatterns } from '@app/v1/visualizations/monthly-patterns/monthly-patterns.presenter';

interface PredictorMonth {
  readonly start: string;
  readonly end: string;
  readonly observation: VisualizationObservation;
}

const MONTH_LABEL = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric' });

export function predictorWorkbenchHistory(
  snapshot: AccountWorkspaceSnapshot,
  facility: IdbFacility,
  predictor: IdbPredictor
) {
  const source: PredictorVisualizationSource = {
    id: 'predictor-history', kind: 'predictor', measure: 'value', aggregation: 'none',
    selection: { kind: 'fixed', resource: 'predictor', guids: [predictor.guid] }
  };
  const chart: VisualizationChart = { kind: 'monthly-patterns' };
  const facilitySelection = { kind: 'fixed' as const, facilityGuids: [facility.guid] };
  const definition: VisualizationDefinition = {
    ...createVisualizationDefinition(
      `${predictor.name || 'Predictor'} monthly comparison by year`, snapshot.account.guid, facilitySelection, 'predictor'
    ),
    sources: [source], chart,
    series: [{ id: 'value', sourceId: source.id, metric: 'value', axis: 'left' }]
  };
  const request: VisualizationSourceRequest = {
    identity: {
      accountGuid: snapshot.account.guid,
      scope: { kind: 'facility', facilityGuid: facility.guid, facilityGuids: [facility.guid] },
      definitionGuid: 'predictor-workbench', definitionRevision: 0, workspaceRevision: 0,
      requestId: predictor.guid, sourceId: source.id
    },
    source, chart, period: definition.period, comparison: definition.comparison, series: definition.series,
    dateContext: { calendarDate: civilDate(new Date()) }
  };
  const resolution = resolvePredictor(snapshot, request);
  if (resolution.state === 'empty') return { state: 'empty' as const, message: resolution.message };
  if (resolution.state !== 'ready') return { state: 'error' as const, message: resolution.message };
  const data = resolution.resolved.data;
  if (data.kind !== 'time-series') return { state: 'error' as const, message: 'Monthly predictor observations are unavailable.' };
  const seriesId = predictorSeriesId(source.id, predictor.guid);
  const months = data.rows.map(row => ({ start: row.start, end: row.end, observation: row.values[seriesId] }));

  return {
    state: 'ready' as const, months,
    monthlyRows: months.map(({ start, observation }): MeterResultsChartRow => ({
      periodKey: start.slice(0, 7), periodLabel: MONTH_LABEL.format(parseCivil(start)), sortValue: parseCivil(start).getTime(),
      values: { value: observation.value },
      annotations: { value: observation.state === 'observed' ? observation.notes?.join(' · ') ?? '' : observation.reason }
    })),
    comparison: prepareMonthlyPatterns(definition, [{
      request, resolution, capabilities: predictorCapabilities(), chartSupport: predictorChartSupport(source, chart)
    }])
  };
}

export interface PredictorYearRow extends MeterResultsChartRow {
  readonly observedMonths: number;
  readonly expectedMonths: number;
}

export function yearlyPredictorData(
  months: readonly PredictorMonth[], facility: IdbFacility, predictor: IdbPredictor, yearToDate: boolean
) {
  const anchor = yearToDate ? months.reduce<string | undefined>((latest, month) =>
    month.observation.state === 'observed' ? month.end : latest, undefined) : undefined;
  const context = anchor ? utilityYearToDate(anchor, facility) : undefined;
  const expectedMonths = context?.monthCount ?? 12;
  const average = predictor.predictorType === 'Weather' && (
    predictor.weatherDataType === 'relativeHumidity' || predictor.weatherDataType === 'dryBulbTemp'
    || predictor.weatherDataType === 'wetBulbTemp' || predictor.weatherDataType === 'dewPointTemp'
  );
  const years = new Map<number, { sum: number; count: number; cutoff?: string }>();
  if (!yearToDate || context) {
    for (const month of months) {
      if (context && month.end > context.anchor) break;
      const year = fiscalYear(month.start, facility);
      let total = years.get(year);
      if (!total) {
        total = { sum: 0, count: 0, cutoff: context ? utilityYearToDateRange(year, facility, context).end : undefined };
        years.set(year, total);
      }
      if (total.cutoff && month.end > total.cutoff) continue;
      if (month.observation.state === 'observed') {
        total.sum += month.observation.value;
        total.count++;
      }
    }
  }
  const rows = [...years].map(([year, { sum, count }]): PredictorYearRow => ({
    periodKey: String(year), sortValue: year,
    periodLabel: `${facility.fiscalYear === 'nonCalendarYear' ? 'FY ' : ''}${year}${yearToDate ? ' YTD' : ''}`,
    values: { value: count && Number.isFinite(sum) ? average ? sum / count : sum : null },
    observedMonths: count, expectedMonths,
    annotations: { value: count && !Number.isFinite(sum) ? 'Annual value is out of range.' : `${count} of ${expectedMonths} months with usable readings${count < expectedMonths ? ' (partial coverage)' : ''}` }
  }));
  return { rows, context, method: average ? 'Mean of saved monthly values' : 'Sum of saved monthly values' };
}
