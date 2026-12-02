/// <reference lib="webworker" />
import { calculateAnalysisDataChecks } from '@domain/reports/analysis-data-checks';
import { calculateBetterPlantsReport } from '@domain/reports/better-plants-report-calculation';
import { assertAnalysisReportYears } from '@domain/reports/analysis-report-inputs';
import { AnalysisReportWorkerRequest, AnalysisReportWorkerResponse } from './analysis-report-worker.contract';
import { calculateModelingReport } from '@domain/reports/modeling-report-calculation';
import { calculatePerformanceReport } from '@domain/reports/performance-report-calculation';

addEventListener('message', ({ data }: MessageEvent<AnalysisReportWorkerRequest>) => {
  let response: AnalysisReportWorkerResponse;
  try {
    if (data.operation === 'performance') {
      postMessage({ ok: true, operation: 'performance', value: calculatePerformanceReport(data.inputs, data.reportYear) } satisfies AnalysisReportWorkerResponse);
      return;
    }
    assertAnalysisReportYears(data.inputs, data.years, data.operation === 'modeling' ? 'modeling' : data.operation === 'checks' ? data.purpose : 'review',
      data.operation === 'modeling' ? data.availableYears : undefined);
    response = data.operation === 'checks'
      ? { ok: true, operation: 'checks', value: data.years.map(year => calculateAnalysisDataChecks(data.inputs, year, data.purpose)) }
      : data.operation === 'modeling'
        ? { ok: true, operation: 'modeling', value: data.years.map(year => calculateModelingReport(data.inputs, year, data.chartMeters, data.includeModelDetails, data.availableYears)) }
        : { ok: true, operation: 'better-plants', value: calculateBetterPlantsReport(data.inputs, data.years) };
  } catch (error) {
    response = { ok: false, message: error instanceof Error ? error.message : 'The report calculation failed.' };
  }
  postMessage(response);
});
