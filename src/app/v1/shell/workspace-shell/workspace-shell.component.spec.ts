import { NavigationMotionDirective } from '@app/v1/shared/navigation/navigation-motion/navigation-motion.directive';
import { HomeContext } from '@app/v1/home/context/home-context.service';
import { HomeEditor } from '@app/v1/home/dashboard/editing/home-editor.service';
import { CommonModule } from '@angular/common';
import { ScrollingModule, CdkScrollable } from '@angular/cdk/scrolling';
import { NgModule, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { vi } from 'vitest';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { ImportStepperComponent } from '@app/v1/account/imports/import-stepper/import-stepper.component';
import { CommandNotificationBridgeService } from '@app/v1/shared/notifications/command-notification-bridge.service';
import { VisualizationImportNotificationBridgeService } from '@app/v1/shared/notifications/visualization-import-notification-bridge.service';
import { NotificationsModule } from '@app/v1/shared/notifications/notifications.module';
import { SectionNavModule } from '../section-nav/section-nav.module';
import { StatusEvaluationMessageComponent } from '@app/v1/shared/status/status-evaluation-message/status-evaluation-message.component';
import { PrimaryRailComponent } from '../primary-rail/primary-rail.component';
import { SupportPanelComponent } from '../support-panel/support-panel.component';
import { WorkspaceNavigationService } from '../workspace-navigation.service';
import { WORKSPACE_SECTIONS } from '../primary-rail/workspace-sections';
import { SUPPORT_PANEL_TABS } from '@app/v1/shell/support-panel/workspace-support-panel.view';
import { WorkspaceShellComponent } from './workspace-shell.component';
import { PanelResizeHandleComponent } from '../panel-resize-handle/panel-resize-handle.component';
import { LocalStorageService } from 'ngx-webstorage';
import { WorkspaceStatusService } from '@app/v1/status/workspace-status.service';
import { presentFinding } from '@app/v1/status/status.catalog';
import { makeFinding, StatusItem } from '@app/v1/status/status.models';
import { infoPageHelp } from '@app/v1/info/info-help';

@NgModule({
  imports: [NavigationMotionDirective, SectionNavModule, StatusEvaluationMessageComponent, CommonModule, FormsModule, IconComponent, ImportStepperComponent, NotificationsModule, RouterModule.forRoot([]), ScrollingModule],
  declarations: [
    WorkspaceShellComponent,
    PanelResizeHandleComponent,
    PrimaryRailComponent,
    SupportPanelComponent
  ]
})
class WorkspaceShellTestModule { }

describe('WorkspaceShellComponent', () => {
  let fixture: ComponentFixture<WorkspaceShellComponent>;
  let navigation: any;
  let status: any;

  beforeEach(() => {
    navigation = {
      sections: vi.fn(() => WORKSPACE_SECTIONS),
      panelTabs: vi.fn(() => SUPPORT_PANEL_TABS),
      isSupportPanelOpen: vi.fn(() => true),
      contextMode: vi.fn(() => 'account'),
      routeMotion: vi.fn(() => 'none'), routeMotionKey: signal('/v1/workspace/account/account-a/home/overview'),
      account: vi.fn(() => ({ guid: 'account-a', name: 'Account A' })),
      facilities: vi.fn(() => [{ guid: 'facility-a', name: 'Facility A' }]),
      facility: vi.fn(() => ({ guid: 'facility-a', name: 'Facility A' })),
      activeSection: vi.fn(() => 'home'),
      activePanelTab: vi.fn(() => 'help'),
      todosFocusRequested: signal(false), completeTodosFocus: vi.fn(), supportPanelRequested: signal(false),
      panelContent: vi.fn(() => ({
        help: ['Help text'],
        todos: [presentFinding(makeFinding('account.facilities.missing', 'error', 'readiness', {
          kind: 'account', guid: 'account-a', name: 'Account A', accountGuid: 'account-a'
        }))],
        discardedWarnings: [],
        results: [{ label: 'Facilities', value: '1', tone: 'info' }],
        details: [{ label: 'Context', value: 'Account workspace' }]
      })),
      showWelcome: vi.fn(),
      setContext: vi.fn(), contextNavigationError: signal(''),
      setFacility: vi.fn(),
      setPanelTab: vi.fn(),
      hideSupportPanel: vi.fn(),
      toggleSupportPanel: vi.fn(),
      isSingleSiteWorkspace: vi.fn(() => false),
      hasSingleSiteRecovery: vi.fn(() => false),
      singleSiteWorkspaceState: vi.fn(() => 'none'),
      accountRoute: vi.fn((accountGuid: string) =>
        ['/v1', 'workspace', 'account', accountGuid, 'home', 'overview']
      ),
      facilityRoute: vi.fn((facilityGuid: string) =>
        ['/v1', 'workspace', 'facility', facilityGuid, 'home', 'overview']
      )
    };
    status = {
      state: vi.fn(() => 'ready'),
      navigateTo: vi.fn(),
      destinationHref: vi.fn(() => '/v1/settings'),
      warningActionError: vi.fn(() => undefined),
      canManageWarnings: vi.fn(() => true),
      discardWarning: vi.fn(),
      restoreWarning: vi.fn()
    };

    TestBed.configureTestingModule({
      imports: [WorkspaceShellTestModule],
      providers: [
        { provide: LocalStorageService, useValue: { retrieve: () => null, store: vi.fn() } },
        { provide: HomeEditor, useValue: { canStart: () => false } },
        { provide: HomeContext, useValue: { entries: () => [], owner: () => undefined, ownerRoute: () => ['/v1'], selectedGuid: () => undefined, view: () => undefined } },
        { provide: CommandNotificationBridgeService, useValue: {} },
        { provide: VisualizationImportNotificationBridgeService, useValue: {} },
        { provide: WorkspaceNavigationService, useValue: navigation },
        { provide: WorkspaceStatusService, useValue: status }
      ]
    });
    fixture = TestBed.createComponent(WorkspaceShellComponent);
    fixture.detectChanges();
  });

  it('renders the workspace frame regions', () => {
    expect(fixture.nativeElement.querySelector('app-primary-rail')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('app-section-nav')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('app-support-panel')).not.toBeNull();
  });

  it.each([
    { page: 'about', references: ['Desktop Application', 'Web Application'] },
    { page: 'feedback', references: ['Stay Up to Date!', 'Subscribe to Updates', 'Bug Reporting', 'GitHub Page', 'Updating Issues', 'Assets'] },
    { page: 'acknowledgments', references: ['staff list', 'Feedback'] },
    { page: 'privacy', references: ['ORNL Security & Privacy Notice', 'About', 'Data Storage'] }
  ])('emphasizes referenced labels in $page Help while retaining all wording', ({ page, references }) => {
    fixture.destroy();
    navigation.activeSection.mockReturnValue('info');
    navigation.panelContent.mockReturnValue({ help: infoPageHelp(page), todos: [], discardedWarnings: [], results: [], details: [] });
    const panel = TestBed.createComponent(SupportPanelComponent);
    try {
      panel.detectChanges();
      const help: HTMLElement = panel.nativeElement.querySelector('[aria-label="Help content"]');
      const emphasized = [...help.querySelectorAll('strong')].map(item => item.textContent);
      for (const reference of references) expect(emphasized).toContain(reference);
      expect([...help.querySelectorAll('p')].map(item => item.textContent))
        .toEqual(infoPageHelp(page).map(text => text.replaceAll('**', '')));
    } finally { panel.destroy(); }
  });

  it('keeps markup literal in Help and leaves non-Info Help formatting unchanged', () => {
    fixture.destroy();
    const text = '<img src=x onerror=alert(1)> **About**';
    navigation.panelContent.mockReturnValue({ help: [text], todos: [], discardedWarnings: [], results: [], details: [] });
    const panel = TestBed.createComponent(SupportPanelComponent);
    try {
      panel.detectChanges();
      const help: HTMLElement = panel.nativeElement.querySelector('[aria-label="Help content"]');
      expect(help.querySelector('p')?.textContent).toBe(text);
      expect(help.querySelector('strong, img')).toBeNull();
    } finally { panel.destroy(); }
  });

  it('shows shared checking and failure messages instead of reporting unavailable status as valid', () => {
    navigation.activePanelTab.mockReturnValue('todos');
    navigation.panelContent.mockReturnValue({ help: [], todos: [], discardedWarnings: [], results: [], details: [] });
    for (const state of ['idle', 'evaluating', 'error', 'ready']) {
      status.state.mockReturnValue(state);
      fixture.destroy();
      fixture = TestBed.createComponent(WorkspaceShellComponent);
      fixture.detectChanges();
      const content: HTMLElement = fixture.nativeElement.querySelector('.v1-panel__content');
      if (state === 'ready') expect(content.textContent).toContain('No to-dos');
      else {
        expect(content.textContent).not.toContain('No to-dos');
        expect(content.textContent).toContain(state === 'error' ? 'Data checks are unavailable.' : state === 'idle' ? 'Loading workspace…' : 'Updating data checks…');
      }
    }
  });

  it('focuses To-dos on an explicit request without replaying it on ordinary panel opening', async () => {
    navigation.activePanelTab.mockReturnValue('todos');
    navigation.completeTodosFocus.mockImplementation(() => navigation.todosFocusRequested.set(false));
    const open = signal(false);
    navigation.isSupportPanelOpen.mockImplementation(() => open());
    fixture.destroy(); fixture = TestBed.createComponent(WorkspaceShellComponent); fixture.detectChanges();
    navigation.todosFocusRequested.set(true);
    open.set(true);
    fixture.detectChanges(); await fixture.whenStable();
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('[aria-labelledby="v1-todo-heading"]'));
    expect(navigation.todosFocusRequested()).toBe(false);
    open.set(false); fixture.detectChanges();
    const outside = document.createElement('button'); document.body.append(outside); outside.focus();
    open.set(true); fixture.detectChanges(); await fixture.whenStable();
    expect(document.activeElement).toBe(outside); outside.remove();
  });

  it('presents spreadsheet imports as Upload with the upload icon', () => {
    const uploadButton = fixture.debugElement.queryAll(By.css('.v1-rail button'))
      .find(button => button.nativeElement.textContent?.trim() === 'Upload');
    const uploadIcon = uploadButton?.query(By.directive(IconComponent)).componentInstance as IconComponent | undefined;

    expect(uploadButton).toBeDefined();
    expect(uploadIcon?.name).toBe('uploadData');
  });

  it('mounts notification toasts in the main workspace grid area', () => {
    const region = fixture.nativeElement.querySelector('.v1-workspace__notifications');

    expect(region.querySelector('app-notification-toast-host')).not.toBeNull();
  });

  it('registers the main workspace pane as the CDK scroll container for drag auto-scroll', () => {
    const scrollable = fixture.debugElement.query(By.directive(CdkScrollable));

    expect(scrollable.nativeElement.classList.contains('v1-workspace__main')).toBe(true);
  });

  it('uses direct links or expandable details, with separate controls for warnings', () => {
    const entity = { kind: 'account' as const, guid: 'account-a', name: 'Account A', accountGuid: 'account-a' };
    const activeWarning = presentFinding(makeFinding('account.configuration.default-name', 'warning', 'configuration', entity));
    const discardedWarning = presentFinding(makeFinding('facility.meter-groups.missing', 'warning', 'readiness', {
      kind: 'facility', guid: 'facility-a', name: 'Facility A', accountGuid: 'account-a', facilityGuid: 'facility-a'
    }));
    const unavailable = { ...presentFinding(makeFinding('report.configuration.invalid', 'error', 'configuration', entity)),
      unavailableReason: 'This report is unavailable.' };
    const reportInspection: StatusItem = {
      ...presentFinding(makeFinding('report.analysis.warning', 'warning', 'quality', {
        ...entity, kind: 'facility-report', guid: 'report-a', name: 'Annual report', facilityGuid: 'facility-a'
      })),
      destination: { kind: 'facility-analysis', facilityGuid: 'facility-a', analysisGuid: 'analysis-a', scope: 'analysis', tab: 'setup' }
    };
    status.destinationHref.mockImplementation((item: StatusItem) => item === unavailable || item === reportInspection ? undefined : '/v1/settings');
    navigation.activePanelTab.mockReturnValue('todos');
    navigation.panelContent.mockReturnValue({
      help: [],
      todos: [unavailable, activeWarning, reportInspection],
      discardedWarnings: [discardedWarning],
      results: [],
      details: []
    });
    fixture.destroy();
    fixture = TestBed.createComponent(WorkspaceShellComponent);
    fixture.detectChanges();

    const panel = fixture.nativeElement.querySelector('app-support-panel') as HTMLElement;
    const rows = panel.querySelectorAll('.todo-item');
    expect(rows[0].querySelector('a, .todo-discard')).toBeNull();
    const disclosure = rows[0].querySelector('button')!;
    expect(disclosure.getAttribute('aria-expanded')).toBe('false');
    expect(rows[0].textContent).not.toContain(unavailable.unavailableReason);
    disclosure.click();
    fixture.detectChanges();
    expect(rows[0].textContent).toContain(unavailable.unavailableReason);
    const link = rows[1].querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/v1/settings');
    expect(link.textContent).toContain(activeWarning.title);
    expect(rows[1].textContent).not.toContain(activeWarning.description);
    link.click();
    expect(status.navigateTo).toHaveBeenCalledExactlyOnceWith(activeWarning);
    expect(rows[2].querySelector('a')).toBeNull();
    rows[2].querySelector<HTMLButtonElement>('button.todo-row')!.click();
    expect(status.navigateTo).toHaveBeenLastCalledWith(reportInspection);

    panel.querySelector<HTMLButtonElement>('button[aria-label^="Discard warning:"]')!.click();
    const history = panel.querySelector<HTMLDetailsElement>('.todo-discarded')!;
    expect(history.open).toBe(false);
    history.open = true;
    history.querySelector('button')!.click();

    expect(status.discardWarning).toHaveBeenCalledWith(activeWarning);
    expect(status.restoreWarning).toHaveBeenCalledWith(discardedWarning);
  });

  it('omits implied facility names from active and discarded To-do rows', () => {
    const singleFacility = signal(false);
    navigation.isSingleSiteWorkspace.mockImplementation(singleFacility);
    navigation.activePanelTab.mockReturnValue('todos');
    const facilityEntity = { kind: 'facility' as const, guid: 'facility-a', name: 'Facility A', accountGuid: 'account-a', facilityGuid: 'facility-a' };
    const meterFinding = presentFinding(makeFinding('meter.data.missing', 'error', 'readiness', {
      ...facilityEntity, kind: 'meter', guid: 'meter-a', name: 'Main meter'
    }));
    const facilityWarning = presentFinding(makeFinding('facility.meter-groups.missing', 'warning', 'readiness', facilityEntity));
    navigation.panelContent.mockReturnValue({
      help: [], todos: [meterFinding], discardedWarnings: [facilityWarning], results: [], details: []
    });
    fixture.destroy();
    fixture = TestBed.createComponent(WorkspaceShellComponent);
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    const active = root.querySelector('[aria-label="Active to-dos"]')!;
    const history = root.querySelector<HTMLDetailsElement>('.todo-discarded')!;
    history.open = true;
    expect(active.querySelector('.todo-context')?.textContent).toBe('Main meter, Facility A');
    expect(history.querySelector('.todo-context')?.textContent).toBe('Facility A');

    singleFacility.set(true);
    fixture.detectChanges();
    expect(active.querySelector('.todo-context')?.textContent).toBe('Main meter');
    expect(history.querySelector('.todo-context')).toBeNull();
    expect(history.querySelector('button')?.getAttribute('aria-label')).toBe('Restore warning: Add meter groups');
  });

  it('focuses Undo after discarding the last To-do and restores it from Undo', async () => {
    const activeWarning = presentFinding(makeFinding('account.configuration.default-name', 'warning', 'configuration', {
      kind: 'account', guid: 'account-a', name: 'Account A', accountGuid: 'account-a'
    }));
    navigation.activePanelTab.mockReturnValue('todos');
    const panelContent = signal({
      help: [], todos: [activeWarning], discardedWarnings: [], results: [], details: []
    });
    navigation.panelContent.mockImplementation(() => panelContent());
    status.discardWarning.mockImplementation(async () => {
      panelContent.set({
        help: [], todos: [], discardedWarnings: [activeWarning], results: [], details: []
      });
      return true;
    });
    status.restoreWarning.mockImplementation(async () => {
      panelContent.set({
        help: [], todos: [activeWarning], discardedWarnings: [], results: [], details: []
      });
      return true;
    });
    fixture.destroy();
    fixture = TestBed.createComponent(WorkspaceShellComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const discard = root.querySelector<HTMLButtonElement>('button[aria-label^="Discard warning:"]')!;
    discard.focus();
    discard.click();
    await fixture.whenStable();
    fixture.detectChanges();
    const undo = root.querySelector<HTMLButtonElement>('button[aria-label^="Undo discard:"]')!;
    expect(root.querySelector('[aria-label="Active to-dos"]')).toBeNull();
    expect(document.activeElement).toBe(undo);

    undo.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(status.restoreWarning).toHaveBeenCalledExactlyOnceWith(activeWarning);
    expect(root.querySelector('[aria-label="Active to-dos"]')?.textContent).toContain(activeWarning.title);
    expect(root.querySelector('button[aria-label^="Undo discard:"]')).toBeNull();
    expect(document.activeElement).toBe(root.querySelector('[aria-labelledby="v1-todo-heading"]'));
  });

  it('focuses the stable Todo region after restoring a warning without a matching Todo', async () => {
    const discardedWarning = presentFinding(makeFinding('meter.currency.stale', 'warning', 'currency', {
      kind: 'meter', guid: 'meter-a', name: 'Meter A', accountGuid: 'account-a', facilityGuid: 'facility-a'
    }));
    navigation.activePanelTab.mockReturnValue('todos');
    const panelContent = signal({
      help: [], todos: [], discardedWarnings: [discardedWarning], results: [], details: []
    });
    navigation.panelContent.mockImplementation(() => panelContent());
    status.restoreWarning.mockImplementation(async () => {
      panelContent.set({
        help: [], todos: [], discardedWarnings: [], results: [], details: []
      });
      return true;
    });
    fixture.destroy();
    fixture = TestBed.createComponent(WorkspaceShellComponent);
    fixture.detectChanges();
    const history = fixture.nativeElement.querySelector('.todo-discarded') as HTMLDetailsElement;
    const restore = history.querySelector('button')!;
    history.open = true;
    restore.focus();
    restore.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('[aria-labelledby="v1-todo-heading"]'));
  });
});
