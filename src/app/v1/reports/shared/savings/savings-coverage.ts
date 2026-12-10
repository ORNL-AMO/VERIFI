import { IdbAccount } from '@data/models/idbModels/account';
import { IdbAccountAnalysisItem } from '@data/models/idbModels/accountAnalysisItem';
import { IdbAnalysisItem } from '@data/models/idbModels/analysisItem';
import { IdbFacility } from '@data/models/idbModels/facility';
import { getMonthlyStartAndEndDate } from '@domain/calculations/shared-calculations/calculationsHelpers';
import { SavingsSummary } from '@domain/calculations/savings-report-calculations/shared/savings-report';
import { SavingsSection } from './savings-document';

const monthAndYear = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' });
const monthlyCharts = new Set(['monthly-use', 'monthly-improvement', 'rollingConsumption', 'rollingSavings']);

/** Label annual and monthly coverage separately, using the same fiscal calendar as the calculated rows. */
export function savingsCoverage(summary: SavingsSummary, calendar: IdbFacility | IdbAccount,
  analysis: IdbAnalysisItem | IdbAccountAnalysisItem, sections: readonly SavingsSection[]): string[] {
  const entries = sections.flatMap(section => section.entries), labels: string[] = [];
  const fiscalLabel = (year: number) => calendar.fiscalYear === 'nonCalendarYear' ? ' (FY ' + year + ')' : '';
  const annual = summary.annual.at(-1);
  if (annual && entries.some(entry => entry.kind === 'table' && entry.period === 'annual'
    || entry.kind === 'chart' && entry.id.startsWith('annual-'))) {
    const { endDate } = getMonthlyStartAndEndDate(calendar, analysis, undefined, annual.year);
    const cutoff = new Date(endDate.getFullYear(), endDate.getMonth() - 1, 1);
    labels.push('Annual through ' + monthAndYear.format(cutoff) + fiscalLabel(annual.year));
  }
  const monthly = summary.monthly.at(-1);
  if (monthly && entries.some(entry => entry.kind === 'chart' && monthlyCharts.has(entry.id)
    || entry.kind === 'table' && (entry.period === 'monthly' || entry.view.rows.some(row => row.latestMonth)))) {
    labels.push('Monthly through ' + monthAndYear.format(new Date(monthly.date)) + fiscalLabel(monthly.fiscalYear));
  }
  return labels;
}
