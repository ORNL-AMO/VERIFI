import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { AnnualAnalysisSummary } from '@data/models/analysis';
import { savingsCoverage } from './savings-coverage';
import { SavingsSection } from './savings-document';

describe('Savings coverage labels', () => {
  const annualSection: SavingsSection = { id: 'annual', title: 'Annual', entries: [{ kind: 'chart', id: 'annual-use', title: 'Annual use', type: 'bar', unit: 'MMBtu', labels: [], series: [] }] };
  it.each([false, true])('labels fiscal annual charts using the selected year convention (ending=%s)', ending => {
    const fixture = analysisReportFixture();
    const calendar = { ...fixture.account, fiscalYear: 'nonCalendarYear' as const, fiscalYearMonth: 6, fiscalYearCalendarEnd: ending };
    const summary = { annual: [{ year: 2023 } as AnnualAnalysisSummary], monthly: [] };
    expect(savingsCoverage(summary, calendar, fixture.accountAnalyses[0], [annualSection]))
      .toEqual(['Annual through June ' + (ending ? 2023 : 2024) + ' (FY 2023)']);
  });
  it('does not claim annual or monthly savings coverage for performance-only content', () => {
    const fixture = analysisReportFixture();
    expect(savingsCoverage({ annual: [{ year: 2023 } as AnnualAnalysisSummary], monthly: [] }, fixture.account, fixture.accountAnalyses[0],
      [{ id: 'performance', title: 'Performance', entries: [{ kind: 'data-table', id: 'performance-change', title: 'Changes', headers: [], rows: [] }] }])).toEqual([]);
  });
});
