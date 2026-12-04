import { TestBed } from '@angular/core/testing';
import { setupPerformancePresentation } from '../testing/performance-presentation-test-setup';
import { PerformanceContributionStep, performanceOverview } from '../overview/performance-overview.view';
import { RankedContributionChartComponent } from './ranked-contribution-chart.component';

describe('Ranked facility contributions', () => {
  afterEach(() => TestBed.resetTestingModule());
  async function setup() {
    const { state, workspace } = await setupPerformancePresentation();
    const original = performanceOverview(state().value!.performance!, [], { baselineYear: 2022, fiscal: false, water: false, unit: 'MMBtu' });
    let running = 0;
    const steps: PerformanceContributionStep[] = Array.from({ length: 18 }, (_, index) => {
      const value = (index + 1) * (index % 3 === 0 ? -1 : 1), start = running; running += value;
      return { id: `plant-${index}`, label: `Plant ${index + 1}`, members: [`Plant ${index + 1}`], value, start, end: running, total: false };
    });
    steps.push({ id: 'total', label: 'Corporate total', members: [], value: running, start: 0, end: running, total: true });
    const view = { ...original, steps }, fixture = TestBed.createComponent(RankedContributionChartComponent);
    fixture.componentRef.setInput('view', view); fixture.detectChanges();
    return { fixture, view, workspace, root: fixture.nativeElement as HTMLElement };
  }

  it('pages every facility individually and retains the scale across pages', async () => {
    const { fixture, root } = await setup();
    expect(root.querySelector('h4')!.textContent).toBe('Ranked Facility Contributions');
    expect(root.querySelector('.ranked-range')!.textContent).toBe('Showing 1–10 of 18 facilities');
    expect(root.querySelectorAll('tbody tr')).toHaveLength(10);
    expect(root.querySelector('tbody th')!.textContent).toBe('Plant 18');
    expect(root.querySelector('tbody')!.textContent).not.toContain('Corporate total');
    const axis = fixture.componentInstance.option().xAxis;
    root.querySelector<HTMLButtonElement>('button[aria-label="Next page"]')!.click(); fixture.detectChanges();
    expect(root.querySelector('.ranked-range')!.textContent).toBe('Showing 11–18 of 18 facilities');
    expect(root.querySelectorAll('tbody tr')).toHaveLength(8);
    expect(fixture.componentInstance.option().xAxis).toMatchObject({ min: (axis as { min: number }).min, max: (axis as { max: number }).max });
    expect(root.querySelector<HTMLButtonElement>('button[aria-label="Next page"]')!.disabled).toBe(true);
  });

  it('searches, filters and sorts without saving and resets paging when the selection changes', async () => {
    const { fixture, root, workspace } = await setup(), publish = vi.spyOn(workspace, 'publishCommittedPatch');
    const select = root.querySelectorAll('select');
    select[1].value = 'offsets'; select[1].dispatchEvent(new Event('change', { bubbles: true })); fixture.detectChanges();
    expect(root.querySelector('tbody th')!.textContent).toBe('Plant 16');
    select[0].value = 'negative'; select[0].dispatchEvent(new Event('change', { bubbles: true })); fixture.detectChanges();
    expect(root.querySelectorAll('tbody tr')).toHaveLength(6);
    expect(root.querySelector('.ranked-range')!.textContent).toContain('filtered from 18');
    const search = root.querySelector<HTMLInputElement>('input[type=search]')!;
    search.value = 'plant 16'; search.dispatchEvent(new Event('input', { bubbles: true })); fixture.detectChanges();
    expect(root.querySelectorAll('tbody tr')).toHaveLength(1);
    search.value = 'missing facility'; search.dispatchEvent(new Event('input', { bubbles: true })); fixture.detectChanges();
    expect(root.querySelector('.ranked-empty')!.textContent).toContain('No facilities match');
    expect(root.querySelector<HTMLButtonElement>('figcaption button')!.disabled).toBe(true);
    expect(fixture.componentInstance.page()).toBe(1);
    [...root.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent?.trim() === 'Clear filters')!.click(); fixture.detectChanges();
    expect(root.querySelectorAll('tbody tr')).toHaveLength(10);
    expect(root.querySelector('.ranked-range')!.textContent).toBe('Showing 1–10 of 18 facilities');
    expect(publish).not.toHaveBeenCalled();
  });

  it('returns to the first page when report coverage shrinks', async () => {
    const { fixture, root, view } = await setup();
    root.querySelector<HTMLButtonElement>('button[aria-label="Next page"]')!.click(); fixture.detectChanges();
    fixture.componentRef.setInput('view', { ...view, steps: view.steps.slice(0, 3) }); fixture.detectChanges();
    expect(fixture.componentInstance.page()).toBe(1);
    expect(root.querySelectorAll('tbody tr')).toHaveLength(3);
    expect(root.querySelector('.ranked-range')!.textContent).toBe('Showing 1–3 of 3 facilities');
  });
});
