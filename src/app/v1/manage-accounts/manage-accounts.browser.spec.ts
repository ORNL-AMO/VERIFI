import { Component, computed, inject, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PortalModule } from '@angular/cdk/portal';
import { page, userEvent } from 'vitest/browser';
import { LocalStorageService } from 'ngx-webstorage';
import { firstValueFrom } from 'rxjs';
import { ApplicationLifecycleService } from '@app/application-lifecycle/application-lifecycle.service';
import { AccountDeletionQueue } from '@app/application-lifecycle/account-deletion-queue.service';
import { AccountWorkspaceService } from '@data/account-workspace/account-workspace.service';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { AccountdbService } from '@data/indexedDB/account-db.service';
import { DeleteDataService } from '@data/indexedDB/delete-data.service';
import { IndexedDbTransactionContext } from '@data/indexedDB/indexed-db-transaction.service';
import { IndexedDbTestHarness } from '@data/indexedDB/testing/indexed-db-test-harness';
import { BrowserBackupDownloadService } from '@data/backup/browser-backup-download.service';
import { getNewIdbAccount } from '@data/models/idbModels/account';
import { AnalyticsService } from '@platform/analytics/analytics.service';
import { ManageAccountsComponent } from './manage-accounts.component';
import { By } from '@angular/platform-browser';
import { getNewIdbFacility } from '@data/models/idbModels/facility';
import { IdbAccount } from '@data/models/idbModels/account';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { ManageAccountsModule } from './manage-accounts.module';
import { NotificationService } from '@app/v1/shared/notifications/notification.service';

@Component({ imports: [ManageAccountsModule, PortalModule],
  template: '<div [attr.inert]="modal.workspaceBlocked() ? \'\' : null"><app-manage-accounts/></div><ng-template [cdkPortalOutlet]="modal.activePortal()"/>' })
class CatalogHost {
  readonly modal = inject(ModalPortalService);
  readonly queue = inject(AccountDeletionQueue);
}

describe('Manage Accounts with native storage', () => {
  const a = { ...getNewIdbAccount(), id: 1, guid: 'account-a', name: 'Account A' };
  const b = { ...getNewIdbAccount(), id: 2, guid: 'account-b', name: 'Account B' };
  let harness: IndexedDbTestHarness;
  let fixture: ComponentFixture<CatalogHost>;
  let store: AccountWorkspaceStore;
  let catalog: ReturnType<typeof signal<readonly IdbAccount[]>>;
  let downloads: { downloadText: ReturnType<typeof vi.fn>; downloadBlob: ReturnType<typeof vi.fn> };
  let hints: Map<string, unknown>;

  beforeEach(async () => {
    catalog = signal<readonly IdbAccount[]>([]);
    hints = new Map();
    downloads = { downloadText: vi.fn(), downloadBlob: vi.fn() };
    const refreshAccountCatalog = async () => {
      const accounts = await firstValueFrom(TestBed.inject(AccountdbService).getAll());
      catalog.set(accounts); return accounts;
    };
    TestBed.configureTestingModule({ imports: [CatalogHost], providers: [
      { provide: LocalStorageService, useValue: { retrieve: key => hints.get(key), store: (key, value) => hints.set(key, value), clear: key => hints.delete(key) } },
      { provide: WorkspaceNavigationService, useValue: { openCatalogAccount: vi.fn(async () => true), showWelcome: vi.fn() } },
      { provide: BrowserBackupDownloadService, useValue: downloads },
      { provide: AnalyticsService, useValue: { sendEvent: vi.fn() } },
      { provide: ApplicationLifecycleService, useValue: {
        accountCatalog: catalog, usableAccounts: computed(() => catalog().filter(account => !account.deleteAccount)),
        persistenceReady: signal(true), refreshAccountCatalog,
        reconcileAccountRemoval: async guid => {
          if (store.account()?.guid === guid) { TestBed.inject(AccountWorkspaceService).clear(); hints.delete('accountId'); }
          return refreshAccountCatalog();
        }
      } }
    ] });
    harness = await IndexedDbTestHarness.create('manage-accounts');
    await harness.seed({ accounts: [a, b], facilities: [
      { ...getNewIdbFacility(a), id: 1, guid: 'facility-a' },
      { ...getNewIdbFacility(b), id: 2, guid: 'facility-b' }
    ] });
    store = TestBed.inject(AccountWorkspaceStore);
    await TestBed.inject(AccountWorkspaceService).selectAccount(a.guid);
    await refreshAccountCatalog();
    fixture = TestBed.createComponent(CatalogHost);
    fixture.nativeElement.className = 'v1-root';
    await settle();
    await expect.poll(() => fixture.debugElement.query(By.directive(ManageAccountsComponent)).componentInstance.loading()).toBe(false);
    await settle();
  });

  afterEach(async () => {
    if (fixture) {
      const deletions = TestBed.inject(DeleteDataService);
      // A cascade commit precedes catalog publication; finish both before closing its database.
      await expect.poll(() => !deletions.isDeleting.value || !!deletions.deletionError.value).toBe(true);
      await fixture.whenStable();
      fixture.destroy();
    }
    vi.restoreAllMocks();
    await harness?.destroy();
  });
  async function settle() { fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges(); }
  const row = (name: string) => page.getByRole('article', { name, exact: true });

  it.each(['default', 'steel', 'blueprint', 'neon', 'aurora', 'forest'])
  ('keeps the header card readable across every %s background and contrast mode', async palette => {
    await page.viewport(1360, 900);
    const root = fixture.nativeElement as HTMLElement;
    const header = root.querySelector<HTMLElement>('.manage-accounts__heading')!;
    const intro = header.querySelector<HTMLElement>('.manage-accounts__intro')!;
    const back = root.querySelector<HTMLButtonElement>('.manage-accounts__back')!;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d')!;
    const color = (value: string) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = value; context.fillRect(0, 0, 1, 1);
      return [...context.getImageData(0, 0, 1, 1).data];
    };
    const luminance = (rgba: number[]) => rgba.slice(0, 3).map(channel => {
      const value = channel / 255;
      return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
    }).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
    const backgrounds = ['', 'skyline-rocket', 'skyline-rocket-night', 'skyline-green', 'skyline-neon',
      'skyline-aurora', 'skyline-blueprint', 'skyline-steel', 'blueprint-grid', 'steel-hatch',
      'neon-grid', 'aurora-flow', 'topographic-contours'];
    for (const dark of [false, true]) {
      for (const background of backgrounds) {
        for (const highContrast of [false, true]) {
          root.className = ['v1-root', `v1-palette-${palette}`, background ? `v1-background-${background}` : '',
            dark ? 'v1-theme-dark' : '', highContrast ? 'v1-contrast-strong' : ''].join(' ');
          await settle();
          const scenario = `${palette}, ${background || 'plain'}, dark=${dark}, contrast=${highContrast}`;
          if (background) expect(getComputedStyle(root).backgroundImage, scenario).not.toBe('none');
          // Only the header receives a surface; the surrounding artwork and welcome link remain unboxed.
          for (const element of [root.querySelector('app-manage-accounts')!, root.querySelector('main')!, intro, back]) {
            expect(color(getComputedStyle(element).backgroundColor)[3], scenario).toBe(0);
            expect(getComputedStyle(element).backgroundImage, scenario).toBe('none');
          }
          expect(getComputedStyle(header).backgroundImage, scenario).toBe('none');
          const surface = color(getComputedStyle(header).backgroundColor);
          expect(surface[3], scenario).toBe(255);
          expect(Number.parseFloat(getComputedStyle(header).borderTopWidth), scenario).toBeGreaterThanOrEqual(1);
          for (const label of header.querySelectorAll<HTMLElement>('h1, .manage-accounts__count, .manage-accounts__count strong, .manage-accounts__guidance, .manage-accounts__guidance a, button')) {
            const style = getComputedStyle(label);
            expect(Number.parseFloat(style.webkitTextStrokeWidth), scenario).toBe(0);
            expect(style.textShadow, scenario).toBe('none');
            const text = luminance(color(style.color));
            const backgroundColor = label.tagName === 'BUTTON' ? color(style.backgroundColor) : surface;
            expect(backgroundColor[3], scenario).toBe(255);
            const behind = luminance(backgroundColor);
            expect((Math.max(text, behind) + .05) / (Math.min(text, behind) + .05), scenario).toBeGreaterThanOrEqual(4.5);
          }
          const backStyle = getComputedStyle(back);
          const backText = luminance(color(backStyle.color));
          const backEdge = luminance(color(backStyle.webkitTextStrokeColor));
          expect((Math.max(backText, backEdge) + .05) / (Math.min(backText, backEdge) + .05), scenario).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
    for (const card of root.querySelectorAll<HTMLElement>('.manage-accounts__account')) {
      expect(card.getBoundingClientRect().height).toBeLessThanOrEqual(180);
    }
    const titles = root.querySelectorAll<HTMLElement>('.manage-accounts__name-group h2');
    expect(Math.abs(titles[0].getBoundingClientRect().top - titles[1].getBoundingClientRect().top)).toBeLessThanOrEqual(1);
    const cardGap = row('Account A').element().getBoundingClientRect().top - header.getBoundingClientRect().bottom;
    expect(cardGap).toBeGreaterThanOrEqual(0); expect(cardGap).toBeLessThanOrEqual(20);
    expect(header.querySelector('.manage-accounts__guidance a')!.getAttribute('href')).toBe('mailto:verifi-help@ornl.gov');
    expect(header.querySelector('[role="group"][aria-label="Account actions"]')).not.toBeNull();
    expect(header.contains(back)).toBe(false);
    expect(root.querySelector('main button')).toBe(back);
    expect(getComputedStyle(back).borderTopWidth).toBe('0px');
    expect(back.getBoundingClientRect().bottom).toBeLessThanOrEqual(header.getBoundingClientRect().top);
    expect(root.querySelector('.manage-accounts__count')!.textContent!.trim()).toBe('2 accounts');
    expect(root.querySelector('[aria-label="Refresh account list"]')).toBeNull();
  });
  it('downloads an inactive JSON account backup without changing active ownership', async () => {
    const snapshot = store.snapshot();
    const savedHints = [...hints];
    await row('Account B').getByRole('button', { name: 'Back up account', exact: true }).click();
    await expect.poll(async () => (await harness.getAll('accounts')).find(account => account.guid === b.guid)?.lastBackup).toBeTruthy();
    expect(store.snapshot()).toBe(snapshot);
    expect([...hints]).toEqual(savedHints);
    expect((await harness.getAll('accounts')).find(account => account.guid === a.guid)?.lastBackup).toBeUndefined();
    await expect.poll(() => TestBed.inject(NotificationService).notifications().some(notification => notification.tone === 'success' && notification.title === 'Backup download started for Account B.')).toBe(true);
    await settle();
    expect(fixture.nativeElement.querySelector('app-notification-toast-host').textContent).toContain('Backup download started for Account B.');
    expect(downloads.downloadText).toHaveBeenCalledOnce();
    expect(downloads.downloadBlob).not.toHaveBeenCalled();
    const text = downloads.downloadText.mock.calls[0][0];
    const backup = JSON.parse(text);
    expect(backup.account.guid).toBe(b.guid);
    expect(backup.account.lastBackup).toBeUndefined();
    expect(backup.facilities.map(facility => facility.guid)).toEqual(['facility-b']);
  });

  it('shows a backup failure toast without recording a successful backup', async () => {
    downloads.downloadText.mockImplementationOnce(() => { throw new Error('Injected download failure'); });
    await row('Account B').getByRole('button', { name: 'Back up account', exact: true }).click();
    await expect.poll(() => TestBed.inject(NotificationService).notifications().some(notification => notification.tone === 'danger')).toBe(true);
    await settle();
    expect(fixture.nativeElement.querySelector('app-notification-toast-host').textContent).toContain('Backup could not be downloaded');
    expect((await harness.getAll('accounts')).find(account => account.guid === b.guid)?.lastBackup).toBeUndefined();
  });

  it('waits for committed deletion and catalog reconciliation before announcing success', async () => {
    const lifecycle = TestBed.inject(ApplicationLifecycleService);
    const reconcile = lifecycle.reconcileAccountRemoval.bind(lifecycle);
    let releasePublication!: () => void;
    const publication = new Promise<void>(resolve => { releasePublication = resolve; });
    vi.spyOn(lifecycle, 'reconcileAccountRemoval').mockImplementation(async guid => {
      if (!(await harness.getAll('accounts')).some(account => account.guid === guid)) await publication;
      return reconcile(guid);
    });
    try {
      await row('Account B').getByRole('button', { name: 'Delete account', exact: true }).click(); await settle();
      await page.getByRole('dialog', { name: 'Delete Account B', exact: true }).getByRole('button', { name: 'Delete account', exact: true }).click();
      await expect.poll(async () => (await harness.getAll('accounts')).some(account => account.guid === b.guid)).toBe(false);
      expect(TestBed.inject(DeleteDataService).isDeleting.value).toBe(true);
      expect(TestBed.inject(NotificationService).notifications().some(notification => notification.tone === 'success')).toBe(false);
      releasePublication();
      await expect.poll(() => TestBed.inject(NotificationService).notifications().some(notification => notification.title === 'Deleted Account B.')).toBe(true);
      await settle();
      expect(fixture.nativeElement.querySelector('app-notification-toast-host').textContent).toContain('Deleted Account B.');
    } finally { releasePublication(); }
  });
  it.each(['A', 'B'])('confirms and deletes account %s while preserving the other account and its facilities', async target => {
    await row(`Account ${target}`).getByRole('button', { name: 'Delete account', exact: true }).click();
    await settle();
    const dialog = page.getByRole('dialog', { name: `Delete Account ${target}`, exact: true });
    expect(dialog.element().textContent).toContain('readings');
    expect(await harness.getAll('accounts')).toHaveLength(2);
    await dialog.getByRole('button', { name: 'Delete account', exact: true }).click();
    await expect.poll(async () => (await harness.getAll('accounts')).map(account => account.name)).toEqual([`Account ${target === 'A' ? 'B' : 'A'}`]);
    expect((await harness.getAll('facilities')).map(facility => facility.guid)).toEqual([target === 'A' ? 'facility-b' : 'facility-a']);
    expect(store.account()?.guid).toBe(target === 'A' ? undefined : a.guid);
    if (target === 'A') expect(hints.has('accountId')).toBe(false);
    await expect.poll(() => TestBed.inject(NotificationService).notifications().some(notification => notification.title === `Deleted Account ${target}.` && notification.tone === 'success')).toBe(true);
  });

  it('keeps an empty catalog with create/import actions after the final deletion', async () => {
    for (const name of ['Account B', 'Account A']) {
      await row(name).getByRole('button', { name: 'Delete account', exact: true }).click(); await settle();
      await page.getByRole('dialog', { name: `Delete ${name}`, exact: true }).getByRole('button', { name: 'Delete account', exact: true }).click();
      await expect.poll(async () => (await harness.getAll('accounts')).some(account => account.name === name)).toBe(false);
      await expect.poll(() => TestBed.inject(DeleteDataService).isDeleting.value).toBe(false);
      await settle();
    }
    expect(store.account()).toBeUndefined();
    expect(page.getByRole('button', { name: 'Add new account', exact: true }).element().hasAttribute('disabled')).toBe(false);
    expect(page.getByRole('button', { name: 'Import backup', exact: true }).element().hasAttribute('disabled')).toBe(false);
    expect(fixture.nativeElement.querySelector('[aria-label="No accounts"]')).not.toBeNull();
  });

  it('retains marked records after rollback and retries the transaction on request', async () => {
    const original = IndexedDbTransactionContext.prototype.deleteAllByIndex;
    const failure = vi.spyOn(IndexedDbTransactionContext.prototype, 'deleteAllByIndex').mockImplementation(function(store, index, query) {
      if (store === 'utilityMeter') return Promise.reject(new Error('Injected rollback'));
      return original.call(this, store, index, query);
    });
    await row('Account B').getByRole('button', { name: 'Delete account', exact: true }).click(); await settle();
    await page.getByRole('dialog', { name: 'Delete Account B', exact: true }).getByRole('button', { name: 'Delete account', exact: true }).click();
    await expect.poll(() => TestBed.inject(DeleteDataService).deletionError.value?.persistenceCommitted).toBe(false);
    expect(await harness.getAll('accounts')).toHaveLength(2);
    await settle();
    expect(row('Account B').element().textContent).toContain('Marked for deletion');
    expect(TestBed.inject(NotificationService).notifications().some(notification => notification.title === 'Could not delete Account B.' && notification.tone === 'danger')).toBe(true);
    failure.mockRestore();
    await page.getByRole('button', { name: 'Retry deletion', exact: true }).click();
    await expect.poll(async () => (await harness.getAll('accounts')).map(account => account.guid)).toEqual([a.guid]);
    await expect.poll(() => TestBed.inject(NotificationService).notifications().some(notification => notification.title === 'Deleted Account B.' && notification.tone === 'success')).toBe(true);
  });

  it.each([{ width: 360, dark: false }, { width: 480, dark: true }, { width: 1024, dark: false }, { width: 1280, dark: true }])
  ('keeps readable typography and long names within $width px cards (dark=$dark)', async ({ width, dark }) => {
    const name = 'An account with a very long imported name '.repeat(8).trim();
    await firstValueFrom(harness.dbService.update('accounts', { ...b, name, isSingleFacilityCompany: true, lastBackup: new Date(Date.now() - 3 * 86400000) }));
    await TestBed.inject(ApplicationLifecycleService).refreshAccountCatalog(); await settle();
    await page.viewport(width, 900);
    fixture.nativeElement.classList.toggle('v1-theme-dark', dark);
    await settle();
    const header = fixture.nativeElement.querySelector('.manage-accounts__heading') as HTMLElement;
    expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
    const title = fixture.nativeElement.querySelector('h1') as HTMLElement;
    expect(Number.parseFloat(getComputedStyle(title).fontSize)).toBeGreaterThanOrEqual(28);
    const titleButton = row(name).getByRole('button', { name: `Open ${name}`, exact: true }).element();
    expect(Number.parseFloat(getComputedStyle(titleButton).fontSize)).toBeGreaterThanOrEqual(18);
    const opener = row(name).getByRole('button', { name: 'Delete account', exact: true });
    await opener.click(); await settle();
    const dialog = page.getByRole('dialog', { name: `Delete ${name}`, exact: true });
    await userEvent.keyboard('{Tab}');
    expect(dialog.element().contains(document.activeElement)).toBe(true);
    await userEvent.keyboard('{Escape}'); await settle();
    expect(document.activeElement).toBe(opener.element());
    expect(await harness.getAll('accounts')).toHaveLength(2);
    const account = row(name).element() as HTMLElement;
    expect(account.scrollWidth).toBeLessThanOrEqual(account.clientWidth);
    const bounds = account.getBoundingClientRect();
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(window.innerWidth);
    const cards = fixture.nativeElement.querySelectorAll('.manage-accounts__account');
    for (const card of cards) {
      const backupLabel = card.querySelector('.manage-accounts__metadata dt') as HTMLElement;
      const actions = card.querySelector('.manage-accounts__card-actions') as HTMLElement;
      const footer = card.querySelector('.manage-accounts__card-footer') as HTMLElement;
      expect(actions.getBoundingClientRect().bottom).toBeLessThanOrEqual(footer.getBoundingClientRect().top);
      expect(footer.contains(backupLabel)).toBe(true);
      expect(backupLabel.getBoundingClientRect().top).toBeGreaterThanOrEqual(footer.getBoundingClientRect().top);
      expect(Number.parseFloat(getComputedStyle(footer).borderTopWidth)).toBeGreaterThanOrEqual(1);
      const backupValue = card.querySelector('.manage-accounts__metadata dd') as HTMLElement;
      expect(getComputedStyle(backupLabel).fontSize).toBe(getComputedStyle(backupValue).fontSize);
      expect(getComputedStyle(backupLabel).lineHeight).toBe(getComputedStyle(backupValue).lineHeight);
      expect(Number.parseFloat(getComputedStyle(backupLabel).fontWeight)).toBeGreaterThan(Number.parseFloat(getComputedStyle(backupValue).fontWeight));
      expect(Math.abs(backupLabel.getBoundingClientRect().top - backupValue.getBoundingClientRect().top)).toBeLessThanOrEqual(1);
      const icon = card.querySelector('.manage-accounts__account-icon')!.getBoundingClientRect();
      const text = card.querySelector('.manage-accounts__name-group')!.getBoundingClientRect();
      expect(Math.abs((icon.top + icon.bottom) / 2 - (text.top + text.bottom) / 2)).toBeLessThanOrEqual(1);
    }
    const first = cards[0].getBoundingClientRect();
    const second = cards[1].getBoundingClientRect();
    expect(Math.abs(first.width - second.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(first.height - second.height)).toBeLessThanOrEqual(1);
    const firstBackup = cards[0].querySelector('.manage-accounts__metadata')!.getBoundingClientRect();
    const secondBackup = cards[1].querySelector('.manage-accounts__metadata')!.getBoundingClientRect();
    expect(Math.abs((firstBackup.top - first.top) - (secondBackup.top - second.top))).toBeLessThanOrEqual(1);
    if (width > 820) expect(first.top).toBe(second.top);
    else expect(second.top).toBeGreaterThan(first.top);
  });

  it('opens an account by keyboard from its name and has no separate open or ZIP action', async () => {
    const name = row('Account B').getByRole('button', { name: 'Open Account B', exact: true });
    (name.element() as HTMLElement).focus();
    await userEvent.keyboard('{Enter}'); await settle();
    expect(TestBed.inject(WorkspaceNavigationService).openCatalogAccount).toHaveBeenCalledWith('account-b', expect.any(Function));
    expect(fixture.nativeElement.textContent).not.toContain('ZIP');
    expect([...fixture.nativeElement.querySelectorAll('button')].some(button => button.textContent.trim() === 'Open account')).toBe(false);
  });

  it('launches the existing creation and import panels through the shell portal', async () => {
    await page.getByRole('button', { name: 'Add new account', exact: true }).click(); await settle();
    const createDialog = page.getByRole('dialog', { name: 'Create Workspace', exact: true });
    const component: ManageAccountsComponent = fixture.debugElement.query(By.directive(ManageAccountsComponent)).componentInstance;
    let rejectCreation!: (error: Error) => void;
    TestBed.inject(ApplicationLifecycleService).createAccount = vi.fn(() => new Promise<IdbAccount>((_resolve, reject) => { rejectCreation = reject; }));
    await createDialog.getByRole('textbox', { name: /Company or site name/ }).fill('New account');
    await createDialog.getByRole('button', { name: 'Create workspace', exact: true }).click();
    expect(component.canLeave()).toBe(false);
    rejectCreation(new Error('Injected creation failure'));
    await expect.poll(() => component.canLeave()).toBe(true);
    await settle();
    await userEvent.keyboard('{Escape}'); await settle();
    await page.getByRole('button', { name: 'Import backup', exact: true }).click(); await settle();
    expect(page.getByRole('dialog', { name: 'Import Account Backup', exact: true }).element()).toBeTruthy();
    expect(component.canLeave()).toBe(true);
    await userEvent.keyboard('{Escape}'); await settle();
  });
});
