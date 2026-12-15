import { TestBed } from '@angular/core/testing';
import { LocalStorageService } from 'ngx-webstorage';
import { InventoryDetailPreferencesService, PORTFOLIO_DETAIL_STORAGE_KEY } from './inventory-detail-preferences.service';

describe('portfolio detail preferences', () => {
  function setup(stored: unknown = null) {
    const storage = { retrieve: vi.fn(() => stored), store: vi.fn((_key: string, next: unknown) => { stored = next; }) };
    TestBed.configureTestingModule({ providers: [{ provide: LocalStorageService, useValue: storage }] });
    return { service: TestBed.inject(InventoryDetailPreferencesService), storage };
  }
  it.each([null, [], 'detailed', 42, { '["a","meters"]': 'unknown' }])('defaults safely for invalid or missing storage %s', stored => {
    const { service } = setup(stored);
    expect(service.read('a', 'meters')).toBe('simple');
    expect(service.read('a', 'analyses')).toBe('simple');
    expect(service.read('a', 'analyses')).toBe('simple');
  });
  it('persists only detail levels, isolated by account and resource, and reloads them in a new service', () => {
    const { service, storage } = setup();
    service.save('a', 'meters', 'summary'); service.save('a', 'predictors', 'detailed'); service.save('b', 'meters', 'detailed');
    expect(service.read('a', 'facilities')).toBe('simple');
    expect(storage.store).toHaveBeenLastCalledWith(PORTFOLIO_DETAIL_STORAGE_KEY, { '["a","meters"]': 'summary', '["a","predictors"]': 'detailed', '["b","meters"]': 'detailed' });
    const reloaded = TestBed.runInInjectionContext(() => new InventoryDetailPreferencesService());
    expect(reloaded.read('a', 'meters')).toBe('summary'); expect(reloaded.read('b', 'meters')).toBe('detailed');
    service.save('a', 'analyses', 'simple');
    const restored = TestBed.runInInjectionContext(() => new InventoryDetailPreferencesService());
    expect(restored.read('a', 'analyses')).toBe('simple');
  });
  it('restores table only for the account and supported inventory that selected it', () => {
    const { service } = setup({ '["a","visualizations"]': 'table' });
    service.save('a', 'facilities', 'table');
    service.save('a', 'analyses', 'table');
    service.save('a', 'meters', 'table');
    service.save('a', 'predictors', 'table');
    service.save('a', 'energy-uses', 'table');
    service.save('b', 'predictors', 'summary');
    service.save('a', 'reports', 'table');
    const reloaded = TestBed.runInInjectionContext(() => new InventoryDetailPreferencesService());
    expect(reloaded.read('a', 'meters')).toBe('table');
    expect(reloaded.read('a', 'predictors')).toBe('table');
    expect(reloaded.read('a', 'energy-uses')).toBe('table');
    expect(reloaded.read('a', 'facilities')).toBe('table');
    expect(reloaded.read('a', 'analyses')).toBe('table');
    expect(reloaded.read('a', 'reports')).toBe('table');
    expect(reloaded.read('a', 'visualizations')).toBe('simple');
    expect(reloaded.read('b', 'analyses')).toBe('simple');
    expect(reloaded.read('b', 'facilities')).toBe('simple');
    expect(reloaded.read('b', 'meters')).toBe('simple');
    expect(reloaded.read('b', 'energy-uses')).toBe('simple');
    expect(reloaded.read('b', 'reports')).toBe('simple');
    expect(reloaded.read('b', 'predictors')).toBe('summary');
  });
  it('keeps browsing and in-memory preferences working when storage throws', () => {
    const { service, storage } = setup(); storage.retrieve.mockImplementation(() => { throw Error('Blocked'); });
    storage.store.mockImplementation(() => { throw Error('Full'); });
    expect(service.read('a', 'meters')).toBe('simple');
    expect(() => service.save('a', 'meters', 'detailed')).not.toThrow();
    expect(service.read('a', 'meters')).toBe('detailed');
  });
});
