import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, NavigationEnd, Router, RouterStateSnapshot, convertToParamMap } from '@angular/router';
import { BehaviorSubject, Subject } from 'rxjs';
import { UnsavedChangesService } from '@app/v1/shared/navigation/unsaved-changes.service';
import { ImportSessionService } from '../import-session.service';
import { ImportWizardStateService } from './import-wizard-state.service';
import { ImportWizardComponent } from './import-wizard.component';

describe('ImportWizardComponent', () => {
  it('waits for the new child snapshot when switching files', () => {
    const draft = { id: 'fresh', kind: 'general-workbook' };
    const params = new BehaviorSubject(convertToParamMap({ fileId: draft.id }));
    const events = new Subject<NavigationEnd>();
    const route = { paramMap: params, snapshot: { queryParamMap: convertToParamMap({}) }, firstChild: {} };
    const router = { events, currentNavigation: () => ({ id: 1 }), navigate: vi.fn() };
    const state = {
      draft: () => draft,
      initialize: vi.fn(),
      allowedStep: vi.fn((step: string) => step),
      activateStep: vi.fn()
    };
    TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: route },
      { provide: Router, useValue: router },
      { provide: ImportSessionService, useValue: { draft: () => draft } },
      { provide: ImportWizardStateService, useValue: state },
      { provide: UnsavedChangesService, useValue: { register: () => () => undefined } }
    ] });
    const component = TestBed.runInInjectionContext(() => new ImportWizardComponent());
    component.ngOnInit();

    expect(state.initialize).toHaveBeenCalledWith(draft, undefined);
    expect(state.allowedStep).not.toHaveBeenCalled();
    route.firstChild = { snapshot: { data: { importStep: 'worksheet' } } };
    events.next(new NavigationEnd(1, '/file/fresh/worksheet', '/file/fresh/worksheet'));

    expect(state.activateStep).toHaveBeenCalledWith('worksheet');
    expect(router.navigate).not.toHaveBeenCalled();
    component.ngOnDestroy();
  });

  it('stays on completion and opens a new draft at Worksheet only when requested', async () => {
    const router = { navigate: vi.fn(async () => true) };
    const state = {
      commit: vi.fn(async () => undefined),
      restartWorkbook: vi.fn(() => ({ id: 'fresh', kind: 'general-workbook' })),
      workspace: { account: () => ({ guid: 'account-1' }) },
      isNavigationBlocked: () => false
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: ActivatedRoute, useValue: {} },
        { provide: Router, useValue: router },
        { provide: UnsavedChangesService, useValue: {} },
        { provide: ImportSessionService, useValue: {} },
        { provide: ImportWizardStateService, useValue: state }
      ]
    });
    const component = TestBed.runInInjectionContext(() => new ImportWizardComponent());

    await component.commit();
    expect(state.commit).toHaveBeenCalledOnce();
    expect(router.navigate).not.toHaveBeenCalled();

    component.restartWorkbook();
    component.restartWorkbook();
    expect(state.restartWorkbook).toHaveBeenCalledOnce();
    expect(router.navigate).toHaveBeenCalledWith(
      ['/v1/workspace/account', 'account-1', 'imports', 'file', 'fresh', 'worksheet'],
      { queryParamsHandling: 'preserve' }
    );
  });

  it('keeps navigation in the shell while delegating step completion to routed content state', () => {
    const router = { navigate: vi.fn(), events: { pipe: vi.fn() } };
    const state = {
      completeCurrentStep: vi.fn(() => 'meters'),
      draft: () => ({ id: 'draft-1' }),
      workspace: { account: () => ({ guid: 'account-1' }) },
      hasUnsavedChanges: vi.fn(() => true),
      isNavigationBlocked: vi.fn(() => false)
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: ActivatedRoute, useValue: {} },
        { provide: Router, useValue: router },
        { provide: UnsavedChangesService, useValue: {} },
        { provide: ImportSessionService, useValue: {} },
        { provide: ImportWizardStateService, useValue: state }
      ]
    });
    const component = TestBed.runInInjectionContext(() => new ImportWizardComponent());

    component.continue();

    expect(state.completeCurrentStep).toHaveBeenCalledOnce();
    expect(router.navigate).toHaveBeenCalledWith([
      '/v1/workspace/account', 'account-1', 'imports', 'file', 'draft-1', 'meters'
    ], { queryParamsHandling: 'preserve' });
    expect(component.hasUnsavedChanges()).toBe(true);
  });

  it('allows same-account queue and existing-file navigation without discarding the session', () => {
    const router = { navigate: vi.fn(), events: { pipe: vi.fn() } };
    const state = {
      draft: () => ({ id: 'draft-1' }),
      workspace: { account: () => ({ guid: 'account-1' }) },
      hasUnsavedChanges: vi.fn(() => true),
      isNavigationBlocked: vi.fn(() => false)
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: ActivatedRoute, useValue: {} },
        { provide: Router, useValue: router },
        { provide: UnsavedChangesService, useValue: {} },
        { provide: ImportSessionService, useValue: {
          draft: (id: string) => id === 'draft-2' ? { id } : undefined,
          uploadNavigationState: () => ({ uploadCancelUrl: '/v1/workspace/account/account-1/home' })
        } },
        { provide: ImportWizardStateService, useValue: state }
      ]
    });
    const component = TestBed.runInInjectionContext(() => new ImportWizardComponent());
    const snapshot = (url: string) => ({ url } as RouterStateSnapshot);

    component.openUpload();
    expect(router.navigate).toHaveBeenCalledWith(
      ['/v1/workspace/account', 'account-1', 'imports', 'upload'],
      { queryParamsHandling: 'preserve', state: { uploadCancelUrl: '/v1/workspace/account/account-1/home' } }
    );
    expect(component.canNavigateWithoutDiscard(snapshot('/v1/workspace/account/account-1/imports/upload?facilityGuid=facility-a'))).toBe(true);
    expect(component.canNavigateWithoutDiscard(snapshot('/v1/workspace/account/account-1/imports/file/draft-2/review'))).toBe(true);
    expect(component.canNavigateWithoutDiscard(snapshot('/v1/workspace/account/account-2/imports/file/draft-2/review'))).toBe(false);
    expect(component.canNavigateWithoutDiscard(snapshot('/v1/workspace/account/account-1/imports/file/missing/review'))).toBe(false);
    expect(component.canNavigateWithoutDiscard(snapshot('/v1/workspace/account/account-2/imports/upload'))).toBe(false);
    expect(component.canNavigateWithoutDiscard(snapshot('/v1/workspace/account/account-1/data/portfolio/facilities'))).toBe(false);
  });
});
