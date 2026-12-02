import { Component, computed, input, signal } from '@angular/core';
import { PerformanceRanking } from '../performance-report.view';

type RankingField = 'rank' | 'high' | 'low' | 'highValue' | 'lowValue';
@Component({ selector: 'app-performance-ranking', standalone: false, templateUrl: './performance-ranking.component.html', styleUrls: ['./performance-ranking.component.css'] })
export class PerformanceRankingComponent {
  readonly ranking = input.required<PerformanceRanking>();
  readonly label = input.required<string>();
  readonly sort = signal<{ field: RankingField; descending: boolean }>({ field: 'rank', descending: false });
  readonly columns: readonly { field: RankingField; label: string }[] = [
    { field: 'rank', label: 'Rank' }, { field: 'high', label: 'Top' }, { field: 'highValue', label: 'Value' },
    { field: 'low', label: 'Low' }, { field: 'lowValue', label: 'Value' }
  ];
  readonly rows = computed(() => {
    const { field, descending } = this.sort();
    return [...this.ranking().rows].sort((a, b) => {
      const av = field === 'highValue' ? a.highNumber : field === 'lowValue' ? a.lowNumber : a[field];
      const bv = field === 'highValue' ? b.highNumber : field === 'lowValue' ? b.lowNumber : b[field];
      if (av === undefined || bv === undefined) return Number(bv !== undefined) - Number(av !== undefined);
      const order = typeof av === 'number' && typeof bv === 'number' ? av - bv
        : String(av).localeCompare(String(bv));
      return descending ? -order : order;
    });
  });
  setSort(field: RankingField): void { this.sort.update(current => ({ field, descending: current.field === field ? !current.descending : false })); }
}
