import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EmissionsReportSummary } from '@domain/reports/emissions/emissions-report-summary';
import { getEmissionsReportSetup } from '@data/models/idbModels/accountReport';
import { ReportResultState } from '@app/v1/reports/shared/calculation/report-result-state';
import { ReportPresentationController } from '@app/v1/reports/shared/presentation/report-presentation-controller';
import { EmissionsReportModule } from '../emissions-report.module';
import { EmissionsReportService } from '../emissions-report.service';
import { EmissionsReportPreviewComponent } from './emissions-report-preview.component';

describe('Emissions preview readiness', () => {
  afterEach(() => TestBed.resetTestingModule());
  it('shows empty/readiness/recovery guidance and never presents unavailable content', async () => {
    const state = signal<ReportResultState<EmissionsReportSummary | null>>({ key: 'report', state: 'ready', value: null, message: 'No readings available' });
    const report = { state, editor: { draft: () => ({ name: 'Emissions', settings: getEmissionsReportSetup() }) }, retry: vi.fn() };
    await TestBed.configureTestingModule({ imports: [EmissionsReportModule], providers: [ReportPresentationController,
      { provide: EmissionsReportService, useValue: report }] }).compileComponents();
    const fixture = TestBed.createComponent(EmissionsReportPreviewComponent); fixture.detectChanges(); const root: HTMLElement = fixture.nativeElement;
    expect(root.textContent).toContain('No readings available'); expect(fixture.componentInstance.canPresent()).toBe(false);
    state.set({ key: 'report', state: 'waiting', message: 'Waiting for current settings' }); fixture.detectChanges();
    expect(root.querySelector('table')).toBeNull(); expect(root.querySelector('[role="status"]')?.textContent).toContain('Waiting');
    state.set({ key: 'report', state: 'error', message: 'Unavailable' }); fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('button')!.click(); expect(report.retry).toHaveBeenCalledOnce();
    expect(fixture.componentInstance.canPresent()).toBe(false);
  });
});
