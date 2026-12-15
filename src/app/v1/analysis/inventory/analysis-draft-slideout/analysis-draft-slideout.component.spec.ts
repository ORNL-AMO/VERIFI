import { TestBed } from '@angular/core/testing';
import { AnalysisDraftSlideoutComponent } from './analysis-draft-slideout.component';

describe('Analysis creation slideout', () => {
  function setup() {
    const fixture = TestBed.configureTestingModule({ imports: [AnalysisDraftSlideoutComponent] })
      .createComponent(AnalysisDraftSlideoutComponent);
    const submitted = vi.fn();
    fixture.componentInstance.submitted.subscribe(submitted);
    const root: HTMLElement = fixture.nativeElement;
    const button = (label: string) => Array.from(root.querySelectorAll('button'))
      .find(element => (element.getAttribute('aria-label') ?? element.textContent.trim()) === label);
    const click = (label: string) => { button(label)!.click(); fixture.detectChanges(); };
    const name = () => root.querySelector<HTMLInputElement>('#analysis-draft-name');
    const enterName = (value: string) => {
      const input = name()!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    return { fixture, submitted, root, button, click, name, enterName };
  }

  it('goes directly from the account card to naming when water is not tracked, and requires a nonblank name', () => {
    const f = setup();
    f.fixture.componentRef.setInput('energyAvailable', true);
    f.fixture.detectChanges();
    expect(f.name()).toBeNull();
    f.click('Account Analysis');
    expect(f.button('Water Analysis')).toBeUndefined();
    expect(f.root.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked).toBe(false);
    f.enterName('   ');
    expect(f.button('Create analysis')?.disabled).toBe(true);
    f.enterName('  Portfolio energy  ');
    f.click('Create analysis');
    expect(f.submitted).toHaveBeenCalledExactlyOnceWith({
      scope: 'account', category: 'energy', name: 'Portfolio energy', useFacilityReportingAnalyses: false
    });
  });

  it('starts on category for a fixed facility and preserves the name when editing a selection', () => {
    const f = setup();
    f.fixture.componentRef.setInput('fixedFacilityGuid', 'plant');
    f.fixture.componentRef.setInput('showCategory', true);
    f.fixture.componentRef.setInput('facilities', [{ guid: 'plant', name: 'Plant', energyAvailable: true, waterAvailable: true }]);
    f.fixture.detectChanges();
    expect(f.button('Change Facility Analysis')).toBeUndefined();
    expect(f.name()).toBeNull();
    f.click('Energy Analysis');
    expect(f.root.querySelector('input[type="checkbox"]')).toBeNull();
    f.enterName('Plant usage');
    f.click('Change Energy Analysis');
    f.click('Water Analysis');
    expect(f.name()?.value).toBe('Plant usage');
    f.click('Create analysis');
    expect(f.submitted).toHaveBeenCalledExactlyOnceWith({ scope: 'facility', category: 'water', name: 'Plant usage', facilityGuid: 'plant' });
  });

  it('uses the chosen facility’s eligibility and prevents creation if that owner disappears', () => {
    const f = setup();
    const energy = { guid: 'energy', name: 'Energy plant', energyAvailable: true, waterAvailable: false };
    f.fixture.componentRef.setInput('showCategory', true);
    f.fixture.componentRef.setInput('facilities', [energy, { guid: 'water', name: 'Water plant', energyAvailable: false, waterAvailable: true }]);
    f.fixture.detectChanges();
    f.click('Facility Analysis');
    f.click('Water plant');
    expect(f.button('Energy Analysis')?.disabled).toBe(true);
    f.click('Water Analysis');
    f.enterName('Water performance');
    f.fixture.componentRef.setInput('facilities', [energy]);
    f.fixture.detectChanges();
    expect(f.root.textContent).toContain('This facility is no longer available.');
    expect(f.button('Create analysis')).toBeUndefined();
    expect(f.submitted).not.toHaveBeenCalled();
  });

  it('blocks unavailable analysis types and disables actions while saving', () => {
    const f = setup();
    f.fixture.detectChanges();
    expect(f.button('Facility Analysis')?.disabled).toBe(true);
    f.click('Account Analysis');
    expect(f.root.textContent).toContain('Create a facility analysis');
    f.enterName('Portfolio energy');
    expect(f.button('Create analysis')?.disabled).toBe(true);
    f.fixture.componentRef.setInput('energyAvailable', true);
    f.fixture.componentRef.setInput('saving', true);
    f.fixture.detectChanges();
    expect(f.button('Creating…')?.disabled).toBe(true);
    expect(f.button('Cancel')?.disabled).toBe(true);
    expect(f.submitted).not.toHaveBeenCalled();
  });
});
