import type { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
import type { SustainabilityQuestions } from '@data/models/sustainabilityQuestions';
import type { AnalysisVisualizationResults } from '../visualizations/analysis/facility-analysis-source';
import { resolveReportingAnalysis } from '../visualizations/analysis/reporting-analysis';
import type { HomeAnalysisBinding, HomeOwner, HomeWidget } from './home-dashboard';

export function goalSettings(questions: SustainabilityQuestions | undefined, category: 'energy' | 'water' = 'energy') {
  const enabled = questions?.[`${category}ReductionGoal`];
  const target = questions?.[`${category}ReductionPercent`];
  const baseline = questions?.[`${category}ReductionBaselineYear`];
  const year = questions?.[`${category}ReductionTargetYear`];
  const absolute = questions?.[`${category}IsAbsolute`];
  const confirmedOff = enabled === false && questions?.[`${category}GoalOffConfirmed`] === true;
  const validYear = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 1000 && Number(value) <= 9999;
  const valid = enabled === true && target !== undefined && Number.isFinite(target) && target > 0 && target <= 100
    && validYear(baseline) && validYear(year) && year > baseline;
  const state = enabled !== true ? 'missing' : valid ? 'ready' : 'invalid';
  return { state, enabled, confirmedOff, target, baseline, year, absolute } as const;
}

export function homeFacilityProgressCategories(widget: Extract<HomeWidget, { kind: 'table' }>): readonly ('energy' | 'water')[] {
  const { categories, measure } = widget.settings;
  return categories ?? (measure === 'energy' || measure === 'water' ? [measure] : []);
}

export function homeGoalWidgetVisible(widget: HomeWidget, snapshot: AccountWorkspaceSnapshot): boolean {
  if (widget.kind === 'goal') return homeGoalContext(widget.binding, snapshot).goal.enabled !== false;
  if (widget.kind !== 'table' || widget.settings.view !== 'facility-progress') return true;
  const categories = homeFacilityProgressCategories(widget);
  return !categories.length || !snapshot.facilities.length || snapshot.facilities.some(facility =>
    facility.accountId === snapshot.account.guid
    && categories.some(category => goalSettings(facility.sustainabilityQuestions, category).enabled !== false)
  );
}

export function homeGoalContext(binding: HomeAnalysisBinding, snapshot: AccountWorkspaceSnapshot) {
  const exact = binding.kind === 'exact' ? [...snapshot.facilityAnalyses, ...snapshot.accountAnalyses]
    .find(item => item.guid === binding.analysisGuid && item.accountId === snapshot.account.guid) : undefined;
  const owner: HomeOwner | undefined = binding.kind === 'reporting' ? binding.owner : exact
    ? 'facilityId' in exact ? { kind: 'facility', guid: exact.facilityId } : { kind: 'account', guid: snapshot.account.guid } : undefined;
  const record = owner?.kind === 'account' ? snapshot.account.guid === owner.guid ? snapshot.account : undefined
    : snapshot.facilities.find(item => item.guid === owner?.guid && item.accountId === snapshot.account.guid);
  const category = binding.kind === 'reporting' ? binding.category : exact?.analysisCategory;
  const resolved = binding.kind === 'reporting' ? resolveReportingAnalysis(binding, snapshot)
    : exact ? { state: 'ready' as const, analysis: exact } : { state: 'missing-source' as const, message: 'The named analysis is unavailable.' };
  return { owner, ownerName: record?.name ?? 'Unavailable owner', category, resolved, fiscalYears: record?.fiscalYear === 'nonCalendarYear',
    goal: goalSettings(record?.sustainabilityQuestions, category),
    analysis: resolved.state === 'ready' ? resolved.analysis : undefined,
    message: !record ? 'This goal owner is unavailable in the current account.' : resolved.state !== 'ready' ? resolved.message : undefined };
}

/** The latest finite returned rolling result retains its own date and partial-input evidence. */
export function homeGoalResult(value: AnalysisVisualizationResults, target?: number, preferCompleteWindow = false) {
  const monthly = value.monthly.filter(row => Number.isFinite(new Date(row.date).getTime()))
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  const monthQuality = new Map<number, boolean>();
  const monthIndex = (date: Date) => date.getFullYear() * 12 + date.getMonth();
  for (const row of monthly) {
    const month = monthIndex(new Date(row.date));
    const complete = preferCompleteWindow
      ? row.meterDataComplete === true && row.predictorDataComplete === true
      : row.meterDataComplete !== false && row.predictorDataComplete !== false
        && !row.missingValueWarning && !row.missingPredictors?.length;
    monthQuality.set(month, monthQuality.get(month) !== false && complete);
  }
  const coverage = (through: Date) => {
    const lastMonth = monthIndex(through);
    let coveredMonths = 0, completeMonths = 0;
    for (let offset = 0; offset < 12; offset++) {
      const quality = monthQuality.get(lastMonth - offset);
      if (quality !== undefined) coveredMonths++;
      if (quality) completeMonths++;
    }
    return { coveredMonths, partial: completeMonths !== 12 };
  };
  // Aggregate analysis uses a zero placeholder before it computes a rolling denominator.
  const finite = monthly.filter(row => Number.isFinite(row.rolling12MonthImprovement)
    && (!preferCompleteWindow || Number.isFinite(row.rollingAdjusted) && row.rollingAdjusted !== 0));
  const complete = preferCompleteWindow ? finite.find(row => !coverage(new Date(row.date)).partial) : undefined;
  const latest = complete ?? finite[0];
  if (!latest) return { state: 'empty' as const, message: 'No eligible rolling improvement result is available.' };
  const through = new Date(latest.date);
  const { coveredMonths, partial } = coverage(through);
  const improvement = latest.rolling12MonthImprovement;
  return { state: 'ready' as const, improvement, through, partial, coveredMonths,
    horizon: monthly[0] ? new Date(monthly[0].date) : undefined,
    towardTarget: !partial && Number.isFinite(target) && target! > 0 && target! <= 100 ? improvement / target! * 100 : undefined,
    units: value.analysis.analysisCategory === 'water' ? value.analysis.waterUnit : value.analysis.energyUnit,
    basis: value.analysis.analysisCategory === 'water' ? 'Water' : value.analysis.energyIsSource ? 'Source energy' : 'Site energy' };
}
