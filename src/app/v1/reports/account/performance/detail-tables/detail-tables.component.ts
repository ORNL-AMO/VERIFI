import { Component, computed, input, signal } from '@angular/core';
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
  readonly panelId = computed(() => 'performance-' + this.scope() + '-usage-tables');
  readonly emptyMessage = computed(() => 'Choose table columns in Setup to display ' + this.scope() + ' performance details.');
  readonly usageTables = computed(() => this.tables().filter(table => table.id === 'actual' || table.id === 'adjusted'));
  readonly performanceTables = computed(() => this.tables().filter(table => table.id === 'savings' || table.id === 'contribution'));
  readonly usageExpanded = signal(false);
  readonly usageLabel = computed(() => this.usageTables().length === 2 ? 'Actual and adjusted usage tables'
    : this.usageTables()[0]?.id === 'actual' ? 'Actual usage table' : 'Adjusted baseline usage table');
  readonly usageActionLabel = computed(() => (this.usageExpanded() ? 'Hide ' : 'Show ') + this.scope() + ' ' + this.usageLabel().toLowerCase());
  toggleUsage(): void { this.usageExpanded.update(expanded => !expanded); }
}
