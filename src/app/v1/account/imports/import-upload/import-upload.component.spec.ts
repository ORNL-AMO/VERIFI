import { Location } from '@angular/common';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter, Router, RouterStateSnapshot } from '@angular/router';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { SpreadsheetImportDraftService } from '@data/import/spreadsheet-import-draft.service';
import { UnsavedChangesService } from '@app/v1/shared/navigation/unsaved-changes.service';
import { ImportSessionService } from '../import-session.service';
import { ImportUploadComponent } from './import-upload.component';

describe('ImportUploadComponent', () => {
  let component: ImportUploadComponent;
  let router: Router;
  let draft: any;
  let parser: {
    readFile: ReturnType<typeof vi.fn>;
    createDraft: ReturnType<typeof vi.fn>;
  };
  let session: {
    hasUnsavedChanges: () => boolean;
    pending: () => boolean;
    navigationBlocked: () => boolean;
    recoveryDraft: () => undefined;
    draft: ReturnType<typeof vi.fn>;
    drafts: () => any[];
    addDrafts: ReturnType<typeof vi.fn>;
    reprocessCompletedDraft: ReturnType<typeof vi.fn>;
    begin: ReturnType<typeof vi.fn>;
    origin: ReturnType<typeof vi.fn>;
    clear: ReturnType<typeof vi.fn>;
    removeDraft: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    draft = {
      id: 'draft-1',
      name: 'utility-data.xlsx',
      kind: 'verifi-v3',
      status: 'ready',
      importFacilities: [],
      completedSteps: []
    };
    parser = {
      readFile: vi.fn(async () => draft),
      createDraft: vi.fn()
    };
    session = {
      hasUnsavedChanges: () => true,
      pending: () => false,
      navigationBlocked: () => false,
      recoveryDraft: () => undefined,
      draft: vi.fn(() => draft),
      drafts: () => [draft],
      addDrafts: vi.fn(),
      reprocessCompletedDraft: vi.fn((id, create) => create(draft.file, draft.workbook)),
      begin: vi.fn(),
      origin: vi.fn(() => session.begin.mock.lastCall?.[0] ?? {}),
      clear: vi.fn(),
      removeDraft: vi.fn(() => true)
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: SpreadsheetImportDraftService, useValue: parser },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: () => null } } } },
        { provide: UnsavedChangesService, useValue: { register: vi.fn(() => vi.fn()) } },
        { provide: ImportSessionService, useValue: session },
        {
          provide: AccountWorkspaceStore,
          useValue: { account: () => ({ guid: 'account-1' }), facilities: () => [{ guid: 'facility-a' }] }
        }
      ]
    });
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    component = TestBed.runInInjectionContext(() => new ImportUploadComponent());
  });

  it('keeps the completion return URL separate from the current Upload scope', () => {
    const params: Record<string, string> = { facilityGuid: 'facility-a', facility: 'not-a-mapping-choice',
      returnUrl: '/v1/workspace/account/account-1/data/portfolio/meters?facility=facility-a' };
    vi.spyOn(TestBed.inject(ActivatedRoute).snapshot.queryParamMap, 'get').mockImplementation(key => params[key] ?? null);
    component.ngOnInit();
    expect(session.begin).toHaveBeenCalledWith({ returnUrl: params['returnUrl'] });
  });

  it('cancels back to the original VERIFI page with its query intact', async () => {
    const destination = '/v1/workspace/facility/facility-a/settings/goals?tab=water';
    vi.spyOn(TestBed.inject(Location), 'getState').mockReturnValue({ uploadCancelUrl: destination });
    component.ngOnInit();
    const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    await component.cancel();

    expect(navigate).toHaveBeenCalledWith(destination, { replaceUrl: true });
    expect(session.clear).not.toHaveBeenCalled();
  });

  it.each([
    [null, null, 'account', 'account-1'],
    [null, 'facility-a', 'facility', 'facility-a'],
    ['https://example.test/v1/workspace/account/account-1/home', null, 'account', 'account-1'],
    ['/v1/workspace/facility/foreign-facility/home', 'facility-a', 'facility', 'facility-a']
  ])('uses scoped Home when Cancel has no valid origin (%s, %s)', async (origin, facility, scope, guid) => {
    // A copied or manually entered URL has no trusted navigation history state.
    const params: Record<string, string | null> = {
      facilityGuid: facility,
      returnUrl: '/v1/workspace/account/account-1/data/portfolio/meters'
    };
    vi.spyOn(TestBed.inject(ActivatedRoute).snapshot.queryParamMap, 'get').mockImplementation(key => params[key] ?? null);
    vi.spyOn(TestBed.inject(Location), 'getState').mockReturnValue({ uploadCancelUrl: origin });
    component.ngOnInit();

    await component.cancel();

    expect(router.navigate).toHaveBeenCalledWith(['/v1', 'workspace', scope, guid, 'home'], { replaceUrl: true });
  });

  it('transfers an unsaved upload session to its processing route without discard confirmation', () => {
    expect(component.hasUnsavedChanges()).toBe(true);
    expect(component.canNavigateWithoutDiscard(state('/v1/workspace/account/account-1/imports/file/draft-1/facilities'))).toBe(true);
  });

  it('builds Process Upload with separate imports and file route segments', async () => {
    await component.openDraft('draft-1');

    expect(router.navigate).toHaveBeenCalledWith([
      '/v1/workspace/account', 'account-1', 'imports', 'file', 'draft-1', 'facilities'
    ], { queryParamsHandling: 'merge', queryParams: { sessionLost: null } });
    const commands = vi.mocked(router.navigate).mock.calls[0][0];
    expect(router.serializeUrl(router.createUrlTree(commands))).toBe(
      '/v1/workspace/account/account-1/imports/file/draft-1/facilities'
    );
  });

  it('keeps Process Upload enabled for a completed workbook and opens a fresh attempt', async () => {
    draft.status = 'completed';
    draft.kind = 'general-workbook';
    draft.file = new File([], 'utility-data.xlsx');
    draft.workbook = { SheetNames: ['Energy', 'Production'], Sheets: {} };
    parser.createDraft.mockReturnValue({ ...draft, id: 'draft-2', status: 'ready' });
    const fixture = TestBed.createComponent(ImportUploadComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const process = root.querySelector<HTMLButtonElement>('.queue-process')!;

    expect(process.disabled).toBe(false);
    process.click();
    await fixture.whenStable();

    expect(parser.createDraft).toHaveBeenCalledWith(draft.file, draft.workbook);
    expect(router.navigate).toHaveBeenCalledWith(
      ['/v1/workspace/account', 'account-1', 'imports', 'file', 'draft-2', 'worksheet'],
      { queryParamsHandling: 'merge', queryParams: { sessionLost: null } }
    );
  });

  it('keeps discard protection when leaving imports or switching accounts', () => {
    expect(component.canNavigateWithoutDiscard(state('/v1/workspace/account/account-1/settings/backup'))).toBe(false);
    expect(component.canNavigateWithoutDiscard(state('/v1/workspace/account/account-2/imports/file/draft-1/facilities'))).toBe(false);
  });

  it('uses the same workbook parser for selected and dropped Excel files', async () => {
    const selected = new File(['selected'], 'selected.xlsx');
    const dropped = new File(['dropped'], 'dropped.xlsm');
    await component.filesSelected([selected] as unknown as FileList);
    await component.filesDropped(dragEvent([dropped]));

    expect(parser.readFile).toHaveBeenNthCalledWith(1, selected);
    expect(parser.readFile).toHaveBeenNthCalledWith(2, dropped);
    expect(session.addDrafts).toHaveBeenCalledTimes(2);
  });

  it('reports unsupported dropped files without passing them to the parser', async () => {
    await component.filesDropped(dragEvent([new File(['backup'], 'backup.json')]));

    expect(parser.readFile).not.toHaveBeenCalled();
    expect(component.failures()).toEqual([{
      name: 'backup.json',
      message: 'Choose an .xlsx, .xls, or .xlsm workbook.'
    }]);
  });

  it('keeps the drop field active until nested drag targets have been left', () => {
    const event = dragEvent([]);

    component.dragEntered(event);
    component.dragEntered(event);
    component.dragLeft(event);
    expect(component.dragActive()).toBe(true);

    component.dragLeft(event);
    expect(component.dragActive()).toBe(false);
  });

  it('renders upload guidance, template download, friendly queue labels, and a quiet backup import path', () => {
    const fixture = TestBed.createComponent(ImportUploadComponent);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;

    expect(element.querySelector('h1')?.textContent).toContain('Upload spreadsheet data');
    expect([...element.querySelectorAll('.upload-option h2')].map(node => node.textContent?.trim())).toEqual([
      'VERIFI Template', 'Spread Sheet Columns', 'Other'
    ]);
    expect(element.querySelector('.upload-options')?.textContent).toContain('Energy Footprint Tool');
    expect(element.querySelector('.upload-options')?.textContent).toContain('Energy Treasure Hunt');
    expect(element.textContent).not.toContain('What you can upload');
    const templateLink = element.querySelector<HTMLAnchorElement>('.template-link');
    expect(templateLink?.getAttribute('href')).toBe('assets/csv_templates/VERIFI-Import-Data.xlsx');
    expect(templateLink?.hasAttribute('download')).toBe(true);
    expect(templateLink?.closest('.upload-header')).not.toBeNull();
    expect(templateLink?.closest('.upload-option')).toBeNull();
    expect(element.querySelector('app-ui-icon[name="uploadData"]')).not.toBeNull();
    expect(element.querySelector('.queue-list')?.textContent).toContain('VERIFI Template · Ready to process');
    expect(element.querySelector('.queue-list')?.textContent).not.toContain('verifi-v3');
    expect(element.querySelector('.queue-process')?.textContent).toContain('Process Upload');
    expect(element.textContent?.toLowerCase()).not.toContain('review');
    const backupLink = element.querySelector<HTMLAnchorElement>('.backup-import a');
    expect(backupLink?.textContent).toContain('Import a VERIFI backup (.json)');
    expect(backupLink?.getAttribute('href')).toBe('/v1/workspace/account/account-1/settings/backup');
  });

  it('removes queue rows through the subtle filename control and keeps keyboard focus in the queue', async () => {
    const queued = signal([draft, { ...draft, id: 'draft-2', name: 'cooling.xlsx' }]);
    session.drafts = queued;
    session.draft.mockImplementation(id => queued().find(value => value.id === id));
    session.removeDraft.mockImplementation(id => { queued.update(values => values.filter(value => value.id !== id)); return true; });
    const fixture = TestBed.createComponent(ImportUploadComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('.queue-process app-ui-icon[name="chevronRight"]')).not.toBeNull();
    const first = root.querySelector<HTMLButtonElement>('.queue-remove')!;
    expect(first.getAttribute('aria-label')).toContain('utility-data.xlsx');
    first.focus(); first.click();
    fixture.detectChanges(); await fixture.whenStable();
    expect(session.removeDraft).toHaveBeenCalledWith('draft-1');
    expect(root.querySelectorAll('.queue-list li')).toHaveLength(1);
    const next = root.querySelector<HTMLButtonElement>('.queue-remove')!;
    expect(document.activeElement).toBe(next);
    next.click(); fixture.detectChanges(); await fixture.whenStable();
    expect(root.querySelector('.queue-list')).toBeNull();
    expect(document.activeElement?.textContent).toContain('Browse files');
    expect(fixture.componentInstance.queueAnnouncement()).toContain('cooling.xlsx removed');
  });

  it('blocks queue removal while file parsing or import recovery is active', () => {
    component.readingFiles.set(true);
    component.removeDraft('draft-1');
    expect(session.removeDraft).not.toHaveBeenCalled();
    component.readingFiles.set(false);
    session.navigationBlocked = () => true;
    component.removeDraft('draft-1');
    expect(session.removeDraft).not.toHaveBeenCalled();
  });

  it('renders session loss, processing, and file-specific error states accessibly', () => {
    const fixture = TestBed.createComponent(ImportUploadComponent);
    fixture.detectChanges();
    fixture.componentInstance.sessionLost.set(true);
    fixture.componentInstance.readingFiles.set(true);
    fixture.componentInstance.failures.set([{ name: 'bad.json', message: 'Choose an Excel workbook.' }]);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;

    expect(element.querySelector('.v1-alert--info[role="status"]')?.textContent).toContain('temporary upload session');
    expect(element.querySelector('.file-drop strong')?.textContent).toContain('Reading files');
    expect(element.querySelector<HTMLButtonElement>('.file-drop button')?.disabled).toBe(true);
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('bad.json');
  });

  it('renders an active drop target while files are dragged over it', () => {
    const fixture = TestBed.createComponent(ImportUploadComponent);
    fixture.detectChanges();

    fixture.componentInstance.dragEntered(dragEvent([]));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.file-drop').classList).toContain('is-drag-active');
    expect(fixture.nativeElement.querySelector('.file-drop strong').textContent).toContain('Drop files to add them');
  });

  it('keeps the empty upload state focused on the drop field and backup alternative', () => {
    session.drafts = () => [];
    const fixture = TestBed.createComponent(ImportUploadComponent);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;

    expect(element.querySelector('.file-drop')).not.toBeNull();
    expect(element.querySelector('.queue-list')).toBeNull();
    expect(element.querySelector('.backup-import')).not.toBeNull();
  });
});

function state(url: string): RouterStateSnapshot {
  return { url } as RouterStateSnapshot;
}

function dragEvent(files: File[]): DragEvent {
  return {
    preventDefault: vi.fn(),
    dataTransfer: { files, dropEffect: 'none' }
  } as unknown as DragEvent;
}
