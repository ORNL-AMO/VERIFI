import { signal } from '@angular/core';
import { AnalysisGroupPredictorVariable, AnnualAnalysisSummary } from '@data/models/analysis';
import { DEFAULT_ANALYSIS_TABLE_COLUMNS } from '../display/analysis-results-display.service';
import { AnalysisResultsTableOrder } from './analysis-results-table-order';
import { analysisResultsTableView } from './analysis-results-table.view';

describe('Analysis result header ordering', () => {
  it('sorts on underlying predictor and metric values with unresolved values last in either direction', () => {
    const predictors = [{ id: 'production', name: 'Production' }] as AnalysisGroupPredictorVariable[];
    const rows = [
      { year: 2023, adjusted: 9.02, predictorUsage: [{ predictorId: 'production', usage: 30 }] },
      { year: 2024, adjusted: 1, isIntermediateBanked: true, predictorUsage: [] },
      { year: 2025, adjusted: 9.01, predictorUsage: [{ predictorId: 'production', usage: 2 }] }
    ].map(row => ({ row: row as AnnualAnalysisSummary, markers: [] }));
    const table = signal(analysisResultsTableView(rows, DEFAULT_ANALYSIS_TABLE_COLUMNS, predictors, 'annual', true));
    const order = new AnalysisResultsTableOrder(table);
    const years = () => order.view().rows.map(row => row.label);

    order.sortBy('adjusted');
    expect(years()).toEqual(['2025', '2023', '2024']);
    order.sortBy('adjusted');
    expect(years()).toEqual(['2023', '2025', '2024']);
    order.sortBy('predictor:production');
    expect(years()).toEqual(['2025', '2023', '2024']);

    table.set(analysisResultsTableView(rows, DEFAULT_ANALYSIS_TABLE_COLUMNS, [], 'annual', true));
    expect(order.sort()).toEqual({ id: 'period', direction: 'ascending' });
    expect(years()).toEqual(['2023', '2024', '2025']);
  });
});
