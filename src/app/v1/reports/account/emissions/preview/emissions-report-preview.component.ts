import { Component, computed, inject } from '@angular/core';
import { EmissionsReportService } from '../emissions-report.service';
import { buildEmissionsReportView } from '../emissions-report.view';

@Component({ selector: 'app-emissions-report-preview', standalone: false,
  templateUrl: './emissions-report-preview.component.html', styleUrl: './emissions-report-preview.component.css' })
export class EmissionsReportPreviewComponent {
  readonly report = inject(EmissionsReportService);
  readonly sections = computed(() => {
    const state = this.report.state();
    if (state.state !== 'ready' || !state.value) return [];
    const draft = this.report.editor.draft();
    return buildEmissionsReportView(state.value, draft.settings, this.report.context.workspace.account()?.fiscalYear)
      .map(section => ({ ...section, charts: section.charts.map(chart => ({ ...chart,
        downloadName: [draft.name || 'Emissions Report', section.title, ...(chart.title === section.title ? [] : [chart.title])].join(' - ')
      })) }));
  });
  readonly canPresent = computed(() => this.report.state().state === 'ready' && !!this.sections().length);
}
