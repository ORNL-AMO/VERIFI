import { computed } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { AccountReportWorkbenchContext } from '../../workbench/account-report-workbench-context.service';
import { PerformanceReportService } from '../performance-report.service';
import { PerformanceDataChecksComponent } from './performance-data-checks.component';

describe('Performance Data Checks adapter', () => {
  afterEach(() => TestBed.resetTestingModule());
  it('projects current workspace labels and its canonical Setup link without acknowledging checks', () => {
    const workspace = new AccountWorkspaceStore(); workspace.publish(analysisReportFixture());
    const confirmReview = vi.fn();
    TestBed.configureTestingModule({ providers: [
      { provide: AccountReportWorkbenchContext, useValue: { workspace, report: computed(() => workspace.accountReports()[0]),
        navigation: { accountReportWorkbenchRoute: (account: string, report: string) => [account, report, 'setup'] } } },
      { provide: PerformanceReportService, useValue: { confirmReview } }
    ] });
    const component = TestBed.runInInjectionContext(() => new PerformanceDataChecksComponent());
    expect(component.facilityNames()).toEqual({ facility: 'Plant A' });
    expect(component.setupRoute()).toEqual(['account', 'report', 'setup']);
    const facility = { ...workspace.facilities()[0], name: 'Current facility' }, group = { id: 70, guid: 'group', name: 'Steam' };
    workspace.publishCommittedPatch({ collections: [{ collection: 'facilities', upsert: [facility] }, { collection: 'meterGroups', upsert: [group] }] });
    expect(component.facilityNames()).toEqual({ facility: 'Current facility' });
    expect(component.groupNames()).toEqual({ group: 'Steam' });
    expect(confirmReview).not.toHaveBeenCalled();
    expect(workspace.accountAnalyses()[0].dataCheckReviews).toBeUndefined();
  });
});
