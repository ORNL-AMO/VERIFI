import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { WorkspaceStatusService } from '@app/v1/status/workspace-status.service';
import type { StatusItem } from '@app/v1/status/status.models';
import { makeFinding } from '@app/v1/status/status.models';
import { presentFinding } from '@app/v1/status/status.catalog';
import { HomeContext } from '../../context/home-context.service';
import { HomeModule } from '../../home.module';
import { HomeActionsComponent } from './actions.component';
import { vi } from 'vitest';

describe('Home actions', () => {
  it('offers Skip setup next to the relevant goal To-do and removes only that row after saving', async () => {
    const entity = { kind: 'facility' as const, guid: 'f', name: 'North Plant', facilityGuid: 'f', accountGuid: 'a' };
    const water = presentFinding(makeFinding('goal.water.setup', 'warning', 'readiness', entity));
    const energy = presentFinding(makeFinding('goal.energy.setup', 'warning', 'readiness', entity));
    const todos = signal([water, energy]);
    const skipGoalSetup = vi.fn(async () => { todos.set([energy]); return true; });
    const navigateTo = vi.fn();
    TestBed.configureTestingModule({ imports: [HomeModule], providers: [
      { provide: WorkspaceNavigationService, useValue: { isSingleSiteWorkspace: () => true } },
      { provide: HomeContext, useValue: { owner: () => ({ kind: 'facility', guid: 'f' }), workspace: { account: () => ({ guid: 'a' }) } } },
      { provide: WorkspaceStatusService, useValue: { state: () => 'ready', evaluation: () => ({ accountGuid: 'a' }),
        accountTodos: todos, destinationHref: () => '/settings/goals', navigateTo, canManageWarnings: () => true,
        goalSetupToSkip: (item: StatusItem) => item === water ? 'water' : undefined, skipGoalSetup } }
    ] });
    const fixture = TestBed.createComponent(HomeActionsComponent);
    const root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    const skip = root.querySelector<HTMLButtonElement>('.todo-skip')!;
    expect(skip.title).toBe('Skip water goal setup');
    expect(skip.getAttribute('aria-label')).toBe('Skip water goal setup');
    expect(skip.querySelector('app-ui-icon')).not.toBeNull();
    const goalLink = skip.parentElement?.querySelector('a')!;
    expect(goalLink.textContent).toContain('Set your water goal');
    goalLink.click();
    expect(navigateTo).toHaveBeenCalledWith(water);

    skip.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(skipGoalSetup).toHaveBeenCalledExactlyOnceWith(water);
    expect(root.textContent).not.toContain('Set your water goal');
    expect(root.textContent).toContain('Set your energy goal');
  });

  it('shows five current owner to-dos per page with available links and a fallback for unavailable destinations', () => {
    const owner = signal({ kind: 'facility', guid: 'f' });
    const state = signal('evaluating');
    const evaluation = signal({ accountGuid: 'other' });
    const isSingleSiteWorkspace = signal(false);
    const navigateTo = vi.fn();
    const openTodos = vi.fn();
    const items = Array.from({ length: 8 }, (_, index) => ({
      id: String(index), severity: index === 7 ? 'error' : 'warning', title: `Review item ${index}`,
      entity: { kind: 'meter', accountGuid: 'a', facilityGuid: index === 6 ? 'other' : 'f', name: 'Meter' },
      destination: index === 0 ? { kind: 'unavailable' } : { kind: 'meter-tab', facilityGuid: 'f', meterGuid: 'm', tab: 'readings' },
      unavailableReason: index === 0 ? 'This meter is unavailable.' : undefined
    } as StatusItem));
    const activeItems = signal(items);
    const facilities = signal([{ guid: 'f', name: 'North Plant' }]);

    TestBed.configureTestingModule({ imports: [HomeModule], providers: [
      { provide: WorkspaceNavigationService, useValue: { openTodos, isSingleSiteWorkspace } },
      { provide: HomeContext, useValue: { owner, workspace: { account: () => ({ guid: 'a' }), facilities } } },
      { provide: WorkspaceStatusService, useValue: { state, evaluation, accountTodos: activeItems, navigateTo,
        destinationHref: (item: StatusItem) => item === items[1] || item.destination.kind === 'unavailable' ? undefined : '/meter/readings' } }
    ] });
    const fixture = TestBed.createComponent(HomeActionsComponent);
    const root = fixture.nativeElement as HTMLElement;
    const rows = () => [...root.querySelectorAll('.todo-list li')];
    const count = () => root.querySelector('.todo-count')?.textContent;
    fixture.detectChanges();
    expect(root.textContent).toContain('Checking for to-dos');
    expect(root.querySelector('.todo-footer')).not.toBeNull();
    state.set('ready'); fixture.detectChanges();
    expect(root.textContent).toContain('Checking for to-dos');
    evaluation.set({ accountGuid: 'a' }); fixture.detectChanges();
    expect(rows().map(row => row.querySelector('.todo-title')?.textContent)).toEqual(
      ['Review item 7', 'Review item 0', 'Review item 1', 'Review item 2', 'Review item 3']
    );
    expect(count()).toContain('1–5 of 7');
    expect(rows()[0].querySelector('.todo-entity')?.textContent).not.toContain('North Plant');

    const link = rows()[0].querySelector<HTMLAnchorElement>('a')!;
    expect(link.getAttribute('href')).toBe('/meter/readings');
    link.click();
    expect(navigateTo).toHaveBeenCalledWith(items[7]);
    rows()[1].querySelector('button')!.click();
    expect(openTodos).toHaveBeenCalledOnce();
    rows()[2].querySelector('button')!.click();
    expect(navigateTo).toHaveBeenLastCalledWith(items[1]);
    expect(openTodos).toHaveBeenCalledOnce();

    root.querySelector<HTMLButtonElement>('[aria-label="Next to-do page"]')!.click();
    fixture.detectChanges();
    expect(rows().map(row => row.querySelector('.todo-title')?.textContent)).toEqual(['Review item 4', 'Review item 5']);
    expect(count()).toContain('6–7 of 7');
    owner.set({ kind: 'account', guid: 'a' }); fixture.detectChanges();
    expect(count()).toContain('1–5 of 8');
    expect(rows()[0].querySelector('.todo-entity')?.textContent).toContain('Meter, North Plant');
    facilities.set([{ guid: 'f', name: 'f' }]); fixture.detectChanges();
    expect(rows()[0].querySelector('.todo-entity')?.textContent?.trim()).toBe('· Meter');

    activeItems.set(items.filter(item => item !== items[0])); fixture.detectChanges();
    expect(count()).toContain('1–5 of 7');
    expect(rows().map(row => row.querySelector('.todo-title')?.textContent)).not.toContain('Review item 0');
    activeItems.set(items); fixture.detectChanges();
    expect(rows().map(row => row.querySelector('.todo-title')?.textContent)).toContain('Review item 0');

    const facilityItem: StatusItem = {
      ...items[0], title: 'Add utility meters', entity: { ...items[0].entity, kind: 'facility', guid: 'f', name: 'North Plant' }
    };
    facilities.set([{ guid: 'f', name: 'North Plant' }]);
    activeItems.set([items[7], facilityItem]);
    owner.set({ kind: 'facility', guid: 'f' });
    isSingleSiteWorkspace.set(true);
    fixture.detectChanges();
    expect(rows()[0].querySelector('.todo-entity')?.textContent?.trim()).toBe('· Meter');
    expect(rows()[1].querySelector('.todo-title')?.textContent).toBe('Add utility meters');
    expect(rows()[1].querySelector('.todo-entity')).toBeNull();

    owner.set({ kind: 'facility', guid: 'empty' }); fixture.detectChanges();
    expect(root.querySelector('[role="status"]')?.textContent?.trim()).toBe('No to-dos');
    expect(root.querySelector('.todo-footer')).toBeNull();
    state.set('error'); fixture.detectChanges();
    expect(root.textContent).toContain('To-dos couldn’t load');
    expect(root.textContent).not.toContain('No to-dos');
    expect(root.querySelector('.todo-footer')).not.toBeNull();
  });
});
