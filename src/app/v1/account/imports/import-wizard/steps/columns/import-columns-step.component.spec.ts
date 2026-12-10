import { ImportColumnsStepComponent } from './import-columns-step.component';
import { createImportWizardStateStub, renderImportStep } from '../import-step.test-support';

describe('ImportColumnsStepComponent', () => {
  it('shows the classification board and available column roles', () => {
    const { fixture } = renderImportStep(ImportColumnsStepComponent);

    expect(fixture.nativeElement.textContent).not.toContain('Classify workbook columns');
    expect(fixture.nativeElement.textContent).toContain('Not imported');
    expect(fixture.nativeElement.textContent).toContain('Electricity');
    expect(fixture.nativeElement.textContent).toContain('Likely date');
    expect(fixture.nativeElement.textContent).toContain('Predictors');
    expect(fixture.nativeElement.querySelectorAll('app-import-column-lane')).toHaveLength(4);
  });

  it('offers lane-based bulk actions and non-drag move controls', () => {
    const { fixture } = renderImportStep(ImportColumnsStepComponent);

    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelectorAll('input[type="search"]')).toHaveLength(1);
    expect(fixture.nativeElement.querySelector('select')).not.toBeNull();
    const bulkControls = root.querySelectorAll<HTMLInputElement>('input[aria-label^="Select all columns in"]');
    expect(Array.from(bulkControls, input => input.getAttribute('aria-label'))).toEqual([
      'Select all columns in Not imported', 'Select all columns in Meters', 'Select all columns in Predictors'
    ]);
    expect(bulkControls[0].disabled).toBe(true);
    expect(bulkControls[2].disabled).toBe(true);
    expect(bulkControls[0].closest('.import-drag-lane__tools')).not.toBeNull();
    for (const control of [bulkControls[1], bulkControls[2]]) {
      expect(control.closest('header')?.querySelector('.v1-badge')).not.toBeNull();
    }
    expect(fixture.nativeElement.querySelectorAll('button[aria-label^="Move selected columns to"]')).toHaveLength(4);
  });

  it('filters by header and moves only visible selections while keeping the filter reversible', () => {
    const state = createImportWizardStateStub();
    const cards = ['Boiler A', 'Boiler B', 'Office'].map((header, index) => ({
      id: header, header, index, target: 'Worksheet Columns' as const, likelyDate: false
    }));
    state.columnLanes.update(lanes => lanes.map(lane => lane.target === 'Worksheet Columns'
      ? { ...lane, cards, totalCount: cards.length } : lane));
    state.selectedColumnIds.set(['Office', 'Boiler A']);
    const { fixture } = renderImportStep(ImportColumnsStepComponent, state);
    const root: HTMLElement = fixture.nativeElement;
    const source = root.querySelector<HTMLElement>('.import-column-lane--unused')!;
    const search = source.querySelector<HTMLInputElement>('input[type="search"]')!;
    const selectAll = source.querySelector<HTMLInputElement>('input[aria-label="Select all columns in Not imported"]')!;
    const filter = (value: string) => {
      search.value = value;
      search.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };

    filter(' bOiLeR ');
    expect(source.textContent).toContain('Boiler A');
    expect(source.textContent).not.toContain('Office');
    expect(root.querySelector('.import-column-lane--meters')?.textContent).toContain('Electricity');
    expect(selectAll.indeterminate).toBe(true);
    selectAll.click();
    expect(state.setColumnsSelected).toHaveBeenLastCalledWith(['Boiler A', 'Boiler B'], true);

    state.selectedColumnIds.set(['Office', 'Boiler A', 'Boiler B']);
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('button[aria-label="Move selected columns to Meters"]')!.click();
    expect(state.moveColumns).toHaveBeenLastCalledWith(['Boiler A', 'Boiler B'], 'Meters');
    selectAll.click();
    expect(state.setColumnsSelected).toHaveBeenLastCalledWith(['Boiler A', 'Boiler B'], false);

    filter('missing');
    expect(source.textContent).toContain('No matching columns.');
    expect(selectAll.disabled).toBe(true);

    filter('');
    expect(source.querySelector<HTMLInputElement>('input[aria-label="Select Office"]')?.checked).toBe(true);
  });
});
