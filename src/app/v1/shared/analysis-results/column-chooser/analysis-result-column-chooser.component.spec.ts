import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LocalStorageService } from 'ngx-webstorage';
import { AnalysisResultsDisplayService } from '../display/analysis-results-display.service';
import { AnalysisResultColumnChooserComponent } from './analysis-result-column-chooser.component';

describe('AnalysisResultColumnChooserComponent', () => {
  let fixture: ComponentFixture<AnalysisResultColumnChooserComponent>;
  let display: AnalysisResultsDisplayService;
  let storage: { retrieve: ReturnType<typeof vi.fn>; store: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    storage = { retrieve: vi.fn(), store: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [AnalysisResultColumnChooserComponent],
      providers: [AnalysisResultsDisplayService, { provide: LocalStorageService, useValue: storage }]
    }).compileComponents();
    display = TestBed.inject(AnalysisResultsDisplayService);
    fixture = TestBed.createComponent(AnalysisResultColumnChooserComponent);
    fixture.componentRef.setInput('period', 'annual');
    fixture.componentRef.setInput('predictorScopeId', 'group-a');
    fixture.componentRef.setInput('predictorVariables', [{
      id: 'predictor-a', name: 'Production', unit: 'units', production: true,
      productionInAnalysis: true, regressionCoefficient: 1
    }]);
    fixture.detectChanges();
  });

  afterEach(() => TestBed.resetTestingModule());

  it('synchronizes controls when opened and discards unapplied changes on cancel', () => {
    clickButton('Choose Columns');
    const storesAfterOpen = storage.store.mock.calls.length;
    expect(fixture.componentInstance.control('actualEnergy').value).toBe(true);
    expect(fixture.componentInstance.predictorControl('predictor-a').value).toBe(true);
    clickButton('Hide All');
    clickButton('Cancel');
    expect(display.annualColumns().actualEnergy).toBe(true);
    expect(display.annualColumns().predictors[0].display).toBe(true);
    expect(storage.store).toHaveBeenCalledTimes(storesAfterOpen);
  });

  it('applies show, hide, and default actions with scoped predictor visibility', () => {
    clickButton('Choose Columns'); clickButton('Hide All'); clickButton('Apply');
    expect(display.annualColumns()).toMatchObject({
      actualEnergy: false, adjusted: false, predictorGroupId: 'group-a',
      predictors: [{ display: false, usedInAnalysis: true }]
    });
    clickButton('Choose Columns'); clickButton('Show All'); clickButton('Apply');
    expect(display.annualColumns().actualEnergy).toBe(true);
    expect(display.annualColumns().predictors[0].display).toBe(true);
    display.setColumns('annual', { actualEnergy: false });
    display.setPredictorVisibility('annual', 'group-a', { 'predictor-a': false });
    clickButton('Choose Columns'); clickButton('Use Defaults'); clickButton('Apply');
    expect(display.annualColumns().actualEnergy).toBe(true);
    expect(display.annualColumns().predictors[0].display).toBe(true);
  });

  it('offers only columns applicable to the period, banking and modeled-result scope', () => {
    const labels = () => Array.from(fixture.nativeElement.querySelectorAll('.analysis-result-columns__check') as NodeListOf<HTMLLabelElement>)
      .map(label => label.textContent?.trim());
    clickButton('Choose Columns');
    expect(labels()).toContain('New savings');
    expect(labels()).not.toContain('Modeled use');
    expect(labels()).not.toContain('Banked savings');
    fixture.componentRef.setInput('period', 'monthly');
    fixture.componentRef.setInput('hasBanking', true);
    fixture.detectChanges();
    expect(labels()).toContain('Modeled use');
    expect(labels()).toContain('Banked savings');
    expect(labels()).toContain('Rolling 12-month improvement');
    expect(labels()).not.toContain('New savings');
    fixture.componentRef.setInput('showModeled', false);
    fixture.detectChanges();
    expect(labels()).not.toContain('Modeled use');
  });

  it('opens the scoped chooser without saving and discards a default reset on Cancel', () => {
    const profile = {
      id: 'facility:annual', period: 'annual' as const, defaultMetrics: ['actualEnergy', 'adjusted'] as const,
      predictors: [], defaultPredictors: new Set<string>(), predictorScopeId: 'facility:analysis-a'
    };
    fixture.componentRef.setInput('profile', profile);
    fixture.componentRef.setInput('category', 'water');
    display.applyTableColumns(profile, { adjusted: false, savings: true }, {});
    fixture.detectChanges();

    clickButton('Choose Columns');
    const sections = Array.from(fixture.nativeElement.querySelectorAll('h3') as NodeListOf<HTMLElement>, heading => heading.textContent?.trim());
    expect(sections).toEqual(['Consumption', 'Improvement']);
    expect(fixture.componentInstance.control('savings').value).toBe(true);
    clickButton('Use Defaults');
    expect(fixture.componentInstance.control('savings').value).toBe(false);
    clickButton('Cancel');
    expect(display.tableColumns(profile)).toMatchObject({ adjusted: false, savings: true });
    expect(storage.store).toHaveBeenCalledTimes(1);
  });

  it('keeps explicit predictor choices across model changes until Use Defaults is applied', () => {
    const predictor = { id: 'predictor-a', name: 'Production', unit: 'units', production: true,
      productionInAnalysis: true, regressionCoefficient: 1 };
    const profile = { id: 'group:monthly', period: 'monthly' as const, defaultMetrics: ['actualEnergy'] as const,
      predictors: [predictor], defaultPredictors: new Set<string>(), predictorScopeId: 'group-a' };
    const persisted = new Map<string, unknown>();
    storage.store.mockImplementation((key, value) => { persisted.set(key, value); });
    storage.retrieve.mockImplementation(key => persisted.get(key));
    fixture.componentRef.setInput('period', 'monthly');
    fixture.componentRef.setInput('profile', profile);
    fixture.detectChanges();
    clickButton('Choose Columns'); clickButton('Hide All'); clickButton('Apply');

    const changedModel = { ...profile, defaultPredictors: new Set([predictor.id]) };
    fixture.componentRef.setInput('profile', changedModel);
    fixture.detectChanges();
    expect(display.tableColumns(changedModel).predictors[0].display).toBe(false);
    clickButton('Choose Columns'); clickButton('Use Defaults'); clickButton('Apply');
    expect(display.tableColumns(changedModel).predictors[0].display).toBe(true);
    expect(display.tableColumns(profile).predictors[0].display).toBe(false);
  });

  it.each(['group scope', 'model defaults', 'banking options'])('closes a draft when its %s change', change => {
    const predictor = { id: 'production', name: 'Production', production: true, productionInAnalysis: true,
      unit: 'units', regressionCoefficient: 1 };
    const profile = { id: 'group:monthly', period: 'monthly' as const, defaultMetrics: ['actualEnergy'] as const,
      predictors: [predictor], defaultPredictors: new Set<string>(), predictorScopeId: 'group-a' };
    fixture.componentRef.setInput('period', 'monthly');
    fixture.componentRef.setInput('profile', profile);
    fixture.detectChanges();
    clickButton('Choose Columns'); clickButton('Hide All');
    if (change === 'group scope') fixture.componentRef.setInput('profile', { ...profile, predictorScopeId: 'group-b' });
    if (change === 'model defaults') fixture.componentRef.setInput('profile', { ...profile, defaultPredictors: new Set([predictor.id]) });
    if (change === 'banking options') fixture.componentRef.setInput('hasBanking', true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-analysis-column-picker')).toBeNull();
    expect(storage.store).not.toHaveBeenCalled();
  });

  function clickButton(label: string): void {
    const button = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>).find(item => item.textContent?.trim() === label);
    expect(button).toBeDefined(); button!.click(); fixture.detectChanges();
  }
});
