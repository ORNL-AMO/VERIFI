import { Component, computed, input, signal } from '@angular/core';
import { performanceMetricLabel, PerformanceRanking } from '../performance-report.view';

type RankingSide = 'high' | 'low';
type RankingField = 'rank' | 'name' | 'value';
interface RankingSort { readonly field: RankingField; readonly descending: boolean; }
@Component({ selector: 'app-performance-ranking', standalone: false, templateUrl: './performance-ranking.component.html', styleUrls: ['./performance-ranking.component.css'] })
export class PerformanceRankingComponent {
  readonly ranking = input.required<PerformanceRanking>();
  readonly label = input.required<string>();
  readonly sort = signal<Record<RankingSide, RankingSort>>({
    high: { field: 'rank', descending: false }, low: { field: 'rank', descending: false }
  });
  readonly columns = computed<readonly { field: RankingField; label: string; sortLabel: string }[]>(() => {
    const metricLabel = performanceMetricLabel(this.ranking().metric);
    return [
      { field: 'rank', label: 'Rank', sortLabel: 'rank' }, { field: 'name', label: 'Name', sortLabel: 'name' },
      { field: 'value', label: metricLabel, sortLabel: metricLabel.toLowerCase() }
    ];
  });
  readonly panels = computed(() => (['high', 'low'] as const).map(side => {
    const sort = this.sort()[side], { field, descending } = sort;
    const rows = this.ranking().rows.map(row => ({ rank: row.rank,
      name: side === 'high' ? row.high : row.low, value: side === 'high' ? row.highValue : row.lowValue,
      numericValue: side === 'high' ? row.highNumber : row.lowNumber
    })).sort((a, b) => {
      const av = field === 'value' ? a.numericValue : a[field], bv = field === 'value' ? b.numericValue : b[field];
      const validA = typeof av === 'string' || Number.isFinite(av), validB = typeof bv === 'string' || Number.isFinite(bv);
      if (!validA || !validB) return Number(validB) - Number(validA);
      const order = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv));
      return (descending ? -order : order) || a.rank - b.rank;
    });
    return { side, title: side === 'high' ? 'Top performers' : 'Low performers',
      sortLabel: side === 'high' ? 'Sort top performers by ' : 'Sort low performers by ', sort, rows };
  }));
  setSort(side: RankingSide, field: RankingField): void {
    this.sort.update(current => ({ ...current, [side]: { field, descending: current[side].field === field ? !current[side].descending : false } }));
  }
}
