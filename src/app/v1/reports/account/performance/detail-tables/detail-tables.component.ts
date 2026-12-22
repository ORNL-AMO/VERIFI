import { Component, computed, input } from '@angular/core';
import type { PerformanceMetricTable } from '../performance-metric-tables';
import type { PerformanceSection } from '../performance-report.view';

const SECTION_LABELS: Record<PerformanceSection['id'], string> = { utility: 'Utility', facility: 'Facility', group: 'Group' };

@Component({ selector: 'app-performance-detail-tables', standalone: false,
  templateUrl: './detail-tables.component.html', styleUrls: ['./detail-tables.component.css'] })
export class DetailTablesComponent {
  readonly scope = input.required<PerformanceSection['id']>();
  readonly tables = input.required<readonly PerformanceMetricTable[]>();
  readonly heading = computed(() => SECTION_LABELS[this.scope()] + ' Performance Details');
  readonly labelPrefix = computed(() => this.scope() === 'utility' ? '' : SECTION_LABELS[this.scope()] + ' ');
  readonly nameHeader = computed(() => this.scope() === 'facility' ? 'Facility' : 'Name');
  readonly emptyMessage = computed(() => this.scope() === 'facility' ? 'No facility usage data is available.'
    : 'Choose table columns in Setup to display ' + this.scope() + ' performance details.');
}
