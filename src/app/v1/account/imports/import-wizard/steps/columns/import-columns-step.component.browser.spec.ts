import { page, userEvent } from 'vitest/browser';
import { renderImportStep } from '../import-step.test-support';
import { ImportColumnsStepComponent } from './import-columns-step.component';

describe('Identify columns layout', () => {
  it('keeps Date compact and the mapping lanes nearby as Not imported grows', async () => {
    await page.viewport(1440, 900);
    const { fixture, state } = renderImportStep(ImportColumnsStepComponent);
    const root: HTMLElement = fixture.nativeElement;
    const source = root.querySelector<HTMLElement>('.import-column-lane--unused')!;
    const date = root.querySelector<HTMLElement>('.import-column-lane--date')!;
    const predictors = root.querySelector<HTMLElement>('.import-column-lane--predictors')!;
    const sourceHeight = source.getBoundingClientRect().height;
    const dateHeight = date.getBoundingClientRect().height;
    const predictorOffset = predictors.getBoundingClientRect().top - date.getBoundingClientRect().top;

    state.columnLanes.update(lanes => {
      const cards = Array.from({ length: 132 }, (_, index) => ({
        id: `extra-${index}`, header: `Worksheet column ${index + 1}`, index,
        target: 'Worksheet Columns' as const, likelyDate: false
      }));
      return lanes.map(lane => lane.target === 'Worksheet Columns'
        ? { ...lane, cards, totalCount: cards.length } : lane);
    });
    fixture.detectChanges();

    expect(source.getBoundingClientRect().height).toBeGreaterThan(sourceHeight);
    expect(date.getBoundingClientRect().height).toBeCloseTo(dateHeight, 0);
    expect(predictors.getBoundingClientRect().top - date.getBoundingClientRect().top).toBeCloseTo(predictorOffset, 0);
  });

  it('scrolls each side with the keyboard and uses page scrolling when the lanes stack', async () => {
    await page.viewport(1440, 900);
    const { fixture, state } = renderImportStep(ImportColumnsStepComponent);
    const root: HTMLElement = fixture.nativeElement;
    root.style.height = '400px';
    state.columnLanes.update(lanes => lanes.map(lane => {
      if (lane.target !== 'Worksheet Columns' && lane.target !== 'Meters') return lane;
      const cards = Array.from({ length: 80 }, (_, index) => ({
        id: `${lane.target}-${index}`, header: `Column ${index + 1}`, index,
        target: lane.target, likelyDate: false
      }));
      return { ...lane, cards, totalCount: cards.length };
    }));
    fixture.detectChanges();

    const source = page.getByRole('region', { name: 'Not imported columns' }).element() as HTMLElement;
    const assigned = page.getByRole('region', { name: 'Assigned columns' }).element() as HTMLElement;
    expect(source.scrollHeight).toBeGreaterThan(source.clientHeight);
    expect(assigned.scrollHeight).toBeGreaterThan(assigned.clientHeight);

    source.focus();
    await userEvent.keyboard('{End}');
    await expect.poll(() => source.scrollTop + source.clientHeight).toBeCloseTo(source.scrollHeight, 0);
    expect(assigned.scrollTop).toBe(0);

    assigned.focus();
    const sourcePosition = source.scrollTop;
    await userEvent.keyboard('{PageDown}');
    await expect.poll(() => assigned.scrollTop).toBeGreaterThan(0);
    expect(source.scrollTop).toBe(sourcePosition);

    await page.viewport(600, 900);
    expect(source.scrollHeight).toBe(source.clientHeight);
    expect(assigned.scrollHeight).toBe(assigned.clientHeight);
  });
});
