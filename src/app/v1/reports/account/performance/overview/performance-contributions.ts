import type { PerformanceContributionStep, PerformanceOverviewView } from './performance-overview.view';

export type ContributionDirection = 'all' | 'positive' | 'negative';
export type ContributionSort = 'magnitude' | 'savings' | 'offsets';
export interface ContributionFilters {
  readonly search: string;
  readonly direction: ContributionDirection;
  readonly sort: ContributionSort;
}

export function filterContributions(rows: readonly PerformanceContributionStep[], filters: ContributionFilters): readonly PerformanceContributionStep[] {
  const query = filters.search.trim().toLocaleLowerCase();
  return rows.filter(row => !row.total && row.label.toLocaleLowerCase().includes(query)
    && (filters.direction === 'all' || (filters.direction === 'positive' ? row.value > 0 : row.value < 0)))
    .sort((a, b) => (filters.sort === 'savings' ? b.value - a.value : filters.sort === 'offsets' ? a.value - b.value : Math.abs(b.value) - Math.abs(a.value))
      || a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
}

/** Keep excluded contributions in the waterfall so its endpoint remains the corporate result. */
export function filteredWaterfall(view: PerformanceOverviewView, visible: readonly PerformanceContributionStep[]): PerformanceOverviewView {
  const total = view.steps.find(step => step.total);
  if (!total || !visible.length) return { ...view, steps: [] };
  const ids = new Set(visible.map(row => row.id));
  const hidden = view.steps.filter(row => !row.total && !ids.has(row.id));
  const rows = [...visible];
  if (hidden.length) rows.push({ id: 'other-facilities', label: `Other facilities (${hidden.length})`,
    members: hidden.flatMap(row => row.members), value: hidden.reduce((sum, row) => sum + row.value, 0), start: 0, end: 0, total: false });
  let running = 0;
  const steps = rows.map(row => { const start = running; running += row.value; return { ...row, start, end: running }; });
  return { ...view, steps: [...steps, total] };
}

export function contributionFilterLabel(filters: ContributionFilters): string {
  const direction = filters.direction === 'positive' ? 'Adds savings' : filters.direction === 'negative' ? 'Reduces savings' : 'All facilities';
  const sort = filters.sort === 'savings' ? 'Largest savings' : filters.sort === 'offsets' ? 'Largest offsets' : 'Largest impact';
  return [direction, sort, ...(filters.search.trim() ? [`Search: ${filters.search.trim()}`] : [])].join(' · ');
}
