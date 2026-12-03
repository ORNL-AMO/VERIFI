import { Router } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { getNewIdbSavedVisualization } from '@data/models/idbModels/savedVisualization';
import { createVisualizationDefinition } from '@domain/visualizations/visualization-definition';
import { LibraryComponent } from './library.component';
import { LibraryModule } from './library.module';
import { configureLibraryTest, libraryRecord } from './testing/library-testing';
import { getNewIdbHomeDashboard } from '@data/models/idbModels/homeDashboard';
import { chartWidget, homeDefinition } from '@domain/home/testing/home-fixtures';
import { Component, inject } from '@angular/core';
import { PortalModule } from '@angular/cdk/portal';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { WorkspaceWriteError } from '@data/account-workspace/workspace-commands.models';

@Component({ imports: [PortalModule], template: '<ng-template [cdkPortalOutlet]="modal.activePortal()" />' })
class ModalHost { readonly modal = inject(ModalPortalService); }

async function setup() {
  const context = configureLibraryTest([LibraryModule, ModalHost]);
  context.workspace.publish({ ...context.workspace.snapshot()!, savedVisualizations: [libraryRecord('Portfolio trend'),
    getNewIdbSavedVisualization(createVisualizationDefinition('Facility weather', 'account-a', { kind: 'fixed', facilityGuids: ['facility-a'] }, 'predictor'))] });
  await TestBed.compileComponents();
  const fixture = TestBed.createComponent(LibraryComponent); fixture.detectChanges();
  return { ...context, fixture, component: fixture.componentInstance, root: fixture.nativeElement as HTMLElement };
}
describe('visualization library dashboard', () => {
  it('retains checked cards across pages and selects only matches in the current facility scope', async () => {
    const { component, fixture, root, workspace, facility } = await setup();
    workspace.publish({ ...workspace.snapshot()!, facilities: [...workspace.facilities(), { ...workspace.facilities()[0], guid: 'facility-b', name: 'Facility B' }],
      savedVisualizations: [...workspace.savedVisualizations(), ...Array.from({ length: 30 }, (_, i) =>
        libraryRecord(`Trend ${String(i).padStart(2, '0')}`, `trend-${i}`))] });
    fixture.detectChanges();
    const click = (name: string) => {
      const button = Array.from(root.querySelectorAll('button')).find(item => item.textContent?.trim() === name);
      expect(button).toBeDefined(); button!.click(); fixture.detectChanges();
    };
    const count = () => root.querySelector('#visualization-selection-actions [role="status"]')?.textContent?.trim();
    click('Select visualizations');
    root.querySelector<HTMLInputElement>('input[type=checkbox]')!.click(); fixture.detectChanges();
    click('Next');
    expect(count()).toBe('1 selected');
    click('Select all');
    expect(count()).toBe('32 selected');
    click('Previous');
    expect(root.querySelector<HTMLInputElement>('input[type=checkbox]')?.checked).toBe(true);

    component.filtersForm.controls.search.setValue('Trend 0'); fixture.detectChanges();
    expect(count()).toBeUndefined();
    click('Select visualizations'); click('Select all');
    expect(count()).toBe('10 selected');
    facility.set('facility-a'); fixture.detectChanges();
    expect(count()).toBeUndefined();
    click('Select visualizations'); click('Select all');
    expect(count()).toBe('1 selected');
    expect(root.querySelector<HTMLInputElement>('input[type=checkbox]')?.getAttribute('aria-label')).toContain('Facility weather');
    click('Cancel selection');
    expect(root.querySelector('input[type=checkbox]')).toBeNull();
  });

  it('shows the reviewed widgets and retries a committed deletion by refreshing only', async () => {
    const { component, fixture, root, workspace, commands } = await setup();
    const modal = TestBed.createComponent(ModalHost); modal.detectChanges();
    const entry = component.entries()[0];
    const dashboard = getNewIdbHomeDashboard('account-a', { kind: 'facility', guid: 'facility-a' },
      { ...homeDefinition([{ ...chartWidget(entry.record.guid), title: 'Linked trend' }]), name: 'My overview' });
    workspace.publish({ ...workspace.snapshot()!, homeDashboards: [dashboard] });
    fixture.detectChanges();
    commands.deleteSelected.mockRejectedValueOnce(new WorkspaceWriteError('persistence-failed', 'Publication unavailable', undefined, true));

    component.toggleSelection(); component.selectAll(); component.requestBulkDelete();
    fixture.detectChanges(); await fixture.whenStable(); modal.detectChanges();
    const dialog = (modal.nativeElement as HTMLElement).querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain('2 selected visualizations');
    expect(dialog?.textContent).toContain('Facility A / My overview: Linked trend');
    expect(await component.resolveLeave()).toBe(false);
    await component.confirmBulkDelete(); fixture.detectChanges(); modal.detectChanges();
    expect((modal.nativeElement as HTMLElement).querySelector('[role="dialog"]')).toBeNull();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('The visualizations were deleted');
    expect(component.canAct()).toBe(false);
    expect(await component.resolveLeave()).toBe(true);
    expect(commands.deleteSelected).toHaveBeenCalledWith('account-a', expect.arrayContaining([
      expect.objectContaining({ guid: entry.record.guid, homeUsage: [expect.objectContaining({ dashboardGuid: dashboard.guid, widgetIds: ['widget-a'] })] })
    ]));
    await component.retryDeletionRefresh(); fixture.detectChanges();
    expect(commands.refreshDeletion).toHaveBeenCalledExactlyOnceWith('account-a');
    expect(commands.deleteSelected).toHaveBeenCalledOnce();
    expect(root.querySelector('[role="alert"]')).toBeNull();
  });

  it('explains linked Home appearances and unreadable uncertainty before deleting a chart', async () => {
    const { component, fixture, workspace, commands } = await setup();
    const modal = TestBed.createComponent(ModalHost); modal.detectChanges();
    const entry = component.entries()[0];
    const dashboard = getNewIdbHomeDashboard('account-a', { kind: 'facility', guid: 'facility-a' },
      { ...homeDefinition([{ ...chartWidget(entry.record.guid), title: 'Energy trend' }]), name: 'My overview' });
    const unknown = { ...getNewIdbHomeDashboard('account-a', { kind: 'account', guid: 'account-a' }, homeDefinition()), recordVersion: 90 };
    workspace.publish({ ...workspace.snapshot()!, homeDashboards: [dashboard, unknown] });
    component.lifecycle.requestDelete(entry); fixture.detectChanges(); await fixture.whenStable(); modal.detectChanges();
    const dialog = modal.nativeElement.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain('My overview'); expect(dialog?.textContent).toContain('Energy trend');
    expect(dialog?.textContent).toContain('Facility A'); expect(dialog?.textContent).toContain('unavailable');
    expect(dialog?.textContent).toContain('could not be checked');
    await component.lifecycle.confirmDelete();
    expect(commands.prepareDelete).toHaveBeenCalledWith(entry.record);
    expect(commands.submit.mock.calls[0][0]).toMatchObject({ homeUsage: [expect.objectContaining({ dashboardGuid: expect.any(String) }), expect.objectContaining({ dashboardGuid: expect.any(String) })] });
  });
  it.each(['failed', 'conflict', 'refresh-required'] as const)('keeps %s deletion recovery visible after Cancel', async outcome => {
    const { component, fixture, root, commands } = await setup();
    const entry = component.entries()[0];
    commands.submit.mockImplementationOnce(async command => ({ state: outcome, command,
      ...(outcome === 'conflict' ? { current: { ...entry.record, revision: entry.record.revision + 1 } } : {}), error: new Error('Deletion needs recovery') } as any));
    component.lifecycle.requestDelete(entry); fixture.detectChanges();
    await component.lifecycle.confirmDelete(); fixture.detectChanges();
    const proposal = component.lifecycle.proposal();
    component.lifecycle.cancelConfirmation(); fixture.detectChanges();
    expect(component.lifecycle.deleteCandidate()).toBeUndefined();
    expect(component.lifecycle.proposal()).toBe(proposal); expect(component.canAct()).toBe(false);
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(outcome === 'conflict' ? 'Reload saved state' : 'Retry');
    if (outcome === 'conflict') await component.lifecycle.reloadSavedConflict();
    else {
      expect(component.lifecycle.canDiscard()).toBe(outcome !== 'refresh-required');
      await component.lifecycle.retry();
      if (outcome === 'refresh-required') expect(commands.recover).toHaveBeenCalledWith('account-a', entry.record.guid);
    }
    expect(component.lifecycle.proposal()).toBeUndefined();
  });
  it('shows cards, filters sourceKind and search, and provides a clear no-match recovery', async () => {
    const { component, fixture, root } = await setup();
    expect(root.textContent).toContain('Portfolio trend'); expect(root.textContent).toContain('Facility weather');
    component.filtersForm.controls.sourceKind.setValue('predictor'); fixture.detectChanges();
    expect(component.filteredEntries().map(entry => entry.name)).toEqual(['Facility weather']);
    component.filtersForm.controls.search.setValue('not a match'); fixture.detectChanges();
    expect(root.textContent).toContain('No visualizations match these filters'); component.clearFilters(); fixture.detectChanges();
    expect(component.filteredEntries()).toHaveLength(2);
    expect([...root.querySelectorAll('select')].every(select => select.classList.contains('v1-select'))).toBe(true);
  });
  it('derives facility ownership for All with one facility and preselects the originating context', async () => {
    const { component, fixture, workspace, facility } = await setup();
    workspace.publish({ ...workspace.snapshot()!, account: { ...workspace.account()!, isSingleFacilityCompany: true } }); facility.set('facility-a'); fixture.detectChanges();
    expect(component.entries()).toHaveLength(2); component.openCreate(); fixture.detectChanges();
    expect(component.lifecycle.form.controls.facilitySelection.value).toEqual({ kind: 'fixed', facilityGuids: ['facility-a'] });
    expect(component.lifecycle.step()).toBe('chart');
  });
  it('opens facility selection review for an explicit copy-with-different-facilities action', async () => {
    const { component, fixture, workspace, facility, commands, visualizations } = await setup();
    workspace.publish({ ...workspace.snapshot()!, account: { ...workspace.account()!, isSingleFacilityCompany: true } });
    facility.set('facility-a'); fixture.detectChanges();
    const portfolio = component.entries().find(entry => entry.name === 'Portfolio trend')!;
    const original = structuredClone(portfolio.record.definition);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    component.requestAction({ guid: portfolio.record.guid, action: 'copy-scope' }); await fixture.whenStable(); fixture.detectChanges();
    expect(component.entries()).toHaveLength(2);
    expect(navigate).toHaveBeenCalledWith(visualizations.workbenchRoute('account-a', portfolio.record.guid), { queryParams: { action: 'copy-scope' } });
    expect(commands.prepareDuplicate).not.toHaveBeenCalled(); expect(commands.submit).not.toHaveBeenCalled();
    expect(portfolio.record.definition).toEqual(original);
  });
  it('captures originating facility browse context before opening the exact saved item', async () => {
    const { component, fixture, facility, visualizations } = await setup(); facility.set('facility-a'); fixture.detectChanges();
    expect(component.entries()).toHaveLength(2); const entry = component.entries()[0];
    await component.openRoute(visualizations.workbenchRoute('account-a', entry.record.guid));
    expect(visualizations.rememberReturn).toHaveBeenCalledWith('account-a', 'facility-a'); expect(visualizations.open).toHaveBeenCalledWith('account-a', entry.record.guid);
  });
});
