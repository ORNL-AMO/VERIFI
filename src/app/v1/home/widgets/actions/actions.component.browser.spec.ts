import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { textContrast } from '@app/v1/shared/inventory/inventory-browser-test.helpers';
import type { StatusItem } from '@app/v1/status/status.models';
import { WorkspaceStatusService } from '@app/v1/status/workspace-status.service';
import { HomeContext } from '../../context/home-context.service';
import { HomeModule } from '../../home.module';
import { HomeActionsComponent } from './actions.component';
import { vi } from 'vitest';
import { cdp, page, userEvent } from 'vitest/browser';

describe('Home actions', () => {
  const emulate = (media: string) => (cdp() as { send(method: string, params: unknown): Promise<void> })
    .send('Emulation.setEmulatedMedia', { media });

  afterEach(async () => {
    await emulate('');
    await page.viewport(1200, 900);
  });

  it('keeps keyboard focus when paging, fits long names in both themes, and prints all to-dos', async () => {
    const items = Array.from({ length: 7 }, (_, index) => ({
      id: String(index), severity: index === 6 ? 'error' : 'warning', title: 'Review missing readings',
      entity: { accountGuid: 'a', facilityGuid: 'f', name: `Meter ${index} ${'North wing '.repeat(4)}` },
      destination: { kind: 'meter-tab', facilityGuid: 'f', meterGuid: `m${index}`, tab: 'readings' }
    } as StatusItem));
    TestBed.configureTestingModule({ imports: [HomeModule], providers: [
      { provide: WorkspaceNavigationService, useValue: { openTodos: vi.fn(), isSingleSiteWorkspace: () => false } },
      { provide: HomeContext, useValue: { owner: signal({ kind: 'facility', guid: 'f' }), workspace: { account: () => ({ guid: 'a' }) } } },
      { provide: WorkspaceStatusService, useValue: { state: signal('ready'), evaluation: () => ({ accountGuid: 'a' }),
        accountTodos: () => items, navigateTo: vi.fn(), destinationHref: () => '/meter/readings' } }
    ] });
    const fixture = TestBed.createComponent(HomeActionsComponent);
    const root = fixture.nativeElement as HTMLElement;
    root.className = 'v1-root';
    root.style.cssText = 'width: min(24rem, 100%); background: var(--v1-surface); color: var(--v1-text);';
    fixture.detectChanges();
    const rows = () => root.querySelectorAll('.todo-list li');
    expect(rows()).toHaveLength(5);
    const next = root.querySelector<HTMLButtonElement>('[aria-label="Next to-do page"]')!;
    next.focus();
    await userEvent.keyboard('{Enter}'); fixture.detectChanges();
    expect(rows()).toHaveLength(2);
    expect(next.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(next);

    for (const dark of [false, true]) {
      root.classList.toggle('v1-theme-dark', dark);
      for (const selector of ['.todo-title', '.todo-entity', '.todo-count']) {
        expect(textContrast(root.querySelector(selector)!, root)).toBeGreaterThanOrEqual(4.5);
      }
    }

    await page.viewport(320, 700);
    expect(root.scrollWidth).toBeLessThanOrEqual(320);
    await emulate('print');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(rows()).toHaveLength(7);
      expect(getComputedStyle(root.querySelector('.todo-footer')!).display).toBe('none');
    });
  });
});
