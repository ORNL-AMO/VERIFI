import { TestBed } from '@angular/core/testing';
import { FormControl } from '@angular/forms';
import { OverlayContainer } from '@angular/cdk/overlay';
import { PerformanceReportModule } from '../performance-report.module';
import { FacilitySelectComponent } from './facility-select.component';

describe('Searchable report facility selection', () => {
  afterEach(() => TestBed.resetTestingModule());
  async function setup() {
    await TestBed.configureTestingModule({ imports: [PerformanceReportModule] }).compileComponents();
    const fixture = TestBed.createComponent(FacilitySelectComponent), control = new FormControl('', { nonNullable: true });
    fixture.componentRef.setInput('options', [{ id: 'one', label: 'Plant 1' }, { id: 'ten', label: 'Plant 10' }, { id: 'other', label: 'Headquarters' }]);
    fixture.componentRef.setInput('control', control); fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement, overlay = fixture.debugElement.injector.get(OverlayContainer).getContainerElement();
    const open = () => { root.querySelector<HTMLButtonElement>('button')!.click(); fixture.detectChanges(); };
    return { fixture, control, root, overlay, open };
  }
  it('lists facilities, searches without changing selection, chooses a facility by ID and restores all', async () => {
    const { fixture, control, root, overlay, open } = await setup(); open();
    expect(overlay.querySelectorAll('.facility-option')).toHaveLength(4);
    fixture.componentInstance.query.setValue('plant 1'); fixture.detectChanges();
    expect(control.value).toBe(''); expect(overlay.querySelectorAll('.facility-option')).toHaveLength(3);
    [...overlay.querySelectorAll<HTMLButtonElement>('.facility-option')].find(button => button.textContent?.trim() === 'Plant 1')!.click(); fixture.detectChanges();
    expect(control.value).toBe('one'); expect(root.textContent).toContain('Plant 1');
    expect(overlay.querySelector('[role=dialog]')).toBeNull(); expect(document.activeElement).toBe(root.querySelector('button'));
    open(); fixture.componentInstance.query.setValue('missing'); fixture.detectChanges();
    expect(overlay.querySelector('[role=status]')!.textContent).toContain('No matching facilities');
    overlay.querySelector<HTMLButtonElement>('.facility-option')!.click(); fixture.detectChanges();
    expect(control.value).toBe(''); expect(root.textContent).toContain('All facilities');
    control.setValue('ten'); fixture.detectChanges(); expect(root.textContent).toContain('Plant 10');
    control.setValue(''); fixture.detectChanges(); expect(root.textContent).toContain('All facilities');
    control.disable(); fixture.detectChanges(); expect(root.querySelector<HTMLButtonElement>('button')!.disabled).toBe(true);
  });
  it('supports keyboard navigation, Escape, focus exit and overlay cleanup', async () => {
    const { fixture, root, overlay, open } = await setup(); open();
    const input = overlay.querySelector<HTMLInputElement>('input')!;
    expect(document.activeElement).toBe(input);
    for (const key of ['Home', 'End']) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      input.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
      expect(document.activeElement).toBe(input);
    }
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(overlay.querySelector('.facility-option'));
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(document.activeElement?.textContent).toBe('Plant 10');
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); fixture.detectChanges();
    expect(overlay.querySelector('[role=dialog]')).toBeNull(); expect(document.activeElement).toBe(root.querySelector('button'));
    open(); const outside = document.createElement('button'); document.body.append(outside);
    try { outside.focus(); fixture.detectChanges(); expect(overlay.querySelector('[role=dialog]')).toBeNull(); }
    finally { outside.remove(); }
    open(); fixture.destroy(); expect(overlay.querySelector('[role=dialog]')).toBeNull();
  });
});
