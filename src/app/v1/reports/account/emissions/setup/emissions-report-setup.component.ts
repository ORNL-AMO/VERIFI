import { Component, computed, inject } from '@angular/core';
import { EMISSIONS_SECTION_OPTIONS, EMISSIONS_TABLE_OPTIONS } from '../emissions-report-options';
import { validEmissionsPeriod } from '@domain/reports/emissions/emissions-report-selection';
import { EmissionsReportService } from '../emissions-report.service';

@Component({ selector: 'app-emissions-report-setup', standalone: false,
  templateUrl: './emissions-report-setup.component.html', styleUrl: './emissions-report-setup.component.css' })
export class EmissionsReportSetupComponent {
  readonly report = inject(EmissionsReportService);
  readonly editor = this.report.editor;
  readonly fields = this.editor.form.controls;
  readonly options = this.fields.settings.controls;
  readonly sections = EMISSIONS_SECTION_OPTIONS;
  readonly tableOptions = EMISSIONS_TABLE_OPTIONS;
  readonly performerCounts = Array.from({ length: 11 }, (_, index) => index);
  readonly fiscalPrefix = computed(() => this.editor.context.workspace.account()?.fiscalYear === 'nonCalendarYear' ? 'FY - ' : '');
  readonly baselineUnavailable = computed(() => this.editor.draft().baselineYear !== null && !this.report.years().includes(this.editor.draft().baselineYear));
  readonly reportYearUnavailable = computed(() => this.editor.draft().reportYear !== null && !this.report.years().includes(this.editor.draft().reportYear));
  readonly periodError = computed(() => {
    const draft = this.editor.draft();
    if (draft.baselineYear === null || draft.reportYear === null) return 'Choose a baseline year and a report year.';
    return validEmissionsPeriod(draft.baselineYear, draft.reportYear) ? undefined : 'Baseline year must be on or before the report year.';
  });
  readonly facilities = computed(() => {
    const workspace = this.editor.context.workspace, settings = this.editor.draft().settings;
    return workspace.facilities().filter(facility => facility.accountId === workspace.account()?.guid).map(facility => {
      const selected = settings.includedFacilityGroups.find(item => item.facilityId === facility.guid);
      return { guid: facility.guid, name: facility.name, included: selected?.include === true,
        groups: workspace.meterGroups().filter(group => group.facilityId === facility.guid && group.accountId === facility.accountId)
          .map(group => ({ guid: group.guid, name: group.name, included: selected?.groups.some(item => item.groupId === group.guid && item.include) === true })) };
    });
  });
}
