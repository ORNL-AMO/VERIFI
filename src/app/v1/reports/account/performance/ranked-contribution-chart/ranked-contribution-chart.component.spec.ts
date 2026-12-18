import { TestBed } from '@angular/core/testing';
import { setupPerformancePresentation } from '../testing/performance-presentation-test-setup';
import { PerformanceContributionStep, performanceOverview } from '../overview/performance-overview.view';
import { RankedContributionChartComponent } from './ranked-contribution-chart.component';
import { filterContributions } from '../overview/performance-contributions';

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
    fixture.componentRef.setInput('view', view);
    fixture.componentRef.setInput('pageSize', 10);
    fixture.componentRef.setInput('rows', filterContributions(steps, { search: '', direction: 'all', sort: 'magnitude' })); fixture.detectChanges();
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

  it('renders controlled facility selections without saving and resets paging when they change', async () => {
    const { fixture, root, workspace, view } = await setup(), publish = vi.spyOn(workspace, 'publishCommittedPatch');
    const select = (search = '', direction: 'all' | 'negative' = 'all') => {
      fixture.componentRef.setInput('rows', filterContributions(view.steps, { search, direction, sort: 'offsets' })); fixture.detectChanges();
    };
    root.querySelector<HTMLButtonElement>('button[aria-label="Next page"]')!.click(); fixture.detectChanges();
    select();
    expect(fixture.componentInstance.page()).toBe(1);
    expect(root.querySelector('tbody th')!.textContent).toBe('Plant 16');
    select('', 'negative');
    expect(root.querySelectorAll('tbody tr')).toHaveLength(6);
    expect(root.querySelector('.ranked-range')!.textContent).toContain('filtered from 18');
    select('plant 16', 'negative');
    expect(root.querySelectorAll('tbody tr')).toHaveLength(1);
    select('missing facility');
    expect(root.querySelector('.ranked-empty')!.textContent).toContain('No facilities match');
    expect(root.querySelector<HTMLButtonElement>('figcaption button')!.disabled).toBe(true);
    expect(fixture.componentInstance.page()).toBe(1);
    select();
    expect(root.querySelectorAll('tbody tr')).toHaveLength(10);
    expect(root.querySelector('.ranked-range')!.textContent).toBe('Showing 1–10 of 18 facilities');
    expect(publish).not.toHaveBeenCalled();
  });

  it('returns to the first page when report coverage shrinks', async () => {
    const { fixture, root, view } = await setup();
    root.querySelector<HTMLButtonElement>('button[aria-label="Next page"]')!.click(); fixture.detectChanges();
    fixture.componentRef.setInput('view', { ...view, steps: view.steps.slice(0, 3) }); fixture.detectChanges();
    fixture.componentRef.setInput('rows', view.steps.slice(0, 3)); fixture.detectChanges();
    expect(fixture.componentInstance.page()).toBe(1);
    expect(root.querySelectorAll('tbody tr')).toHaveLength(3);
    expect(root.querySelector('.ranked-range')!.textContent).toBe('Showing 1–3 of 3 facilities');
  });

  it('uses the selected page size, resets paging on count changes and handles a zero count', async () => {
    const { fixture, root } = await setup();
    fixture.componentRef.setInput('pageSize', 3); fixture.detectChanges();
    expect(root.querySelectorAll('tbody tr')).toHaveLength(3);
    root.querySelector<HTMLButtonElement>('button[aria-label="Next page"]')!.click(); fixture.detectChanges();
    expect(root.querySelector('.ranked-range')!.textContent).toBe('Showing 4–6 of 18 facilities');
    fixture.componentRef.setInput('pageSize', 5); fixture.detectChanges();
    expect(root.querySelector('.ranked-range')!.textContent).toBe('Showing 1–5 of 18 facilities');
    expect(root.querySelectorAll('tbody tr')).toHaveLength(5);
    fixture.componentRef.setInput('pageSize', 0); fixture.detectChanges();
    expect(root.querySelector('.ranked-chart')).toBeNull();
    expect(root.querySelector('app-pagination')).toBeNull();
    expect(root.querySelector('.ranked-empty')!.textContent).toContain('Select a higher count in Setup');
    expect(root.querySelector<HTMLButtonElement>('figcaption button')!.disabled).toBe(true);
    fixture.componentRef.setInput('pageSize', 1); fixture.detectChanges();
    expect(root.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(root.querySelector('.ranked-range')!.textContent).toBe('Showing 1–1 of 18 facilities');
  });
});
