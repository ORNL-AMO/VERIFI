import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { WorkspaceStatusService } from '@app/v1/status/workspace-status.service';
import type { StatusItem } from '@app/v1/status/status.models';
import { HomeContext } from '../../context/home-context.service';
import { HomeModule } from '../../home.module';
import { HomeActionsComponent } from './actions.component';
import { vi } from 'vitest';

describe('Home actions', () => {
  it('shows five current owner to-dos per page with available links and a fallback for unavailable destinations', () => {
    const owner = signal({ kind: 'facility', guid: 'f' });
    const state = signal('evaluating');
    const evaluation = signal({ accountGuid: 'other' });
    const navigateTo = vi.fn();
    const openTodos = vi.fn();
    const items = Array.from({ length: 8 }, (_, index) => ({
      id: String(index), severity: index === 7 ? 'error' : 'warning', title: `Review item ${index}`,
      entity: { kind: 'meter', accountGuid: 'a', facilityGuid: index === 6 ? 'other' : 'f', name: 'Meter' },
      destination: index === 0 ? { kind: 'unavailable' } : { kind: 'meter-tab', facilityGuid: 'f', meterGuid: 'm', tab: 'readings' },
      unavailableReason: index === 0 ? 'This meter is unavailable.' : undefined
    } as StatusItem));

    TestBed.configureTestingModule({ imports: [HomeModule], providers: [
      { provide: WorkspaceNavigationService, useValue: { openTodos } },
      { provide: HomeContext, useValue: { owner, workspace: { account: () => ({ guid: 'a' }), facilities: () => [{ guid: 'f', name: 'North Plant' }] } } },
      { provide: WorkspaceStatusService, useValue: { state, evaluation, accountTodos: () => items, navigateTo,
        destinationHref: (item: StatusItem) => item.destination.kind === 'unavailable' ? undefined : '/meter/readings' } }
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

    root.querySelector<HTMLButtonElement>('[aria-label="Next to-do page"]')!.click();
    fixture.detectChanges();
    expect(rows().map(row => row.querySelector('.todo-title')?.textContent)).toEqual(['Review item 4', 'Review item 5']);
    expect(count()).toContain('6–7 of 7');
    owner.set({ kind: 'account', guid: 'a' }); fixture.detectChanges();
    expect(count()).toContain('1–5 of 8');
    expect(rows()[0].querySelector('.todo-entity')?.textContent).toContain('Meter, North Plant');
    owner.set({ kind: 'facility', guid: 'empty' }); fixture.detectChanges();
    expect(root.querySelector('[role="status"]')?.textContent?.trim()).toBe('No to-dos');
    expect(root.querySelector('.todo-footer')).toBeNull();
    state.set('error'); fixture.detectChanges();
    expect(root.textContent).toContain('To-dos couldn’t load');
    expect(root.textContent).not.toContain('No to-dos');
    expect(root.querySelector('.todo-footer')).not.toBeNull();
  });
});
