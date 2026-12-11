import { TestBed } from '@angular/core/testing';
import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { PerformanceReportModule } from '../performance-report.module';
import { performanceMetricTables } from '../performance-metric-tables';
import { performanceColumns } from '../performance-report.view';
import { DetailTablesComponent } from './detail-tables.component';

describe('Performance detail table disclosure', () => {
  afterEach(() => TestBed.resetTestingModule());
  async function start(scope: 'utility' | 'facility' | 'group') {
    await TestBed.configureTestingModule({ imports: [PerformanceReportModule] }).compileComponents();
    const settings = { ...analysisReportFixture().accountReports[0].performanceReportSetup,
      includeActual: true, includeAdjusted: true, includeSavings: true, includeContribution: true };
    const columns = performanceColumns([2022, 2023], settings, 'MMBtu', false);
    const rows = ['Plant A', 'Plant B'].map((name, index) => ({ id: name, name,
      cells: columns.map(column => ({ label: name + ':' + column.id, value: index })) }));
    const tables = performanceMetricTables(columns, rows, columns.map(column => 'total:' + column.id));
    const fixture = TestBed.createComponent(DetailTablesComponent);
    fixture.componentRef.setInput('scope', scope); fixture.componentRef.setInput('tables', tables); fixture.detectChanges();
    return { fixture, tables, root: fixture.nativeElement as HTMLElement };
  }

  it.each(['utility', 'facility', 'group'] as const)('starts %s usage closed and keeps performance tables open with sorting preserved', async scope => {
    const { fixture, tables, root } = await start(scope), before = structuredClone(tables);
    const button = root.querySelector<HTMLButtonElement>('.performance-usage-toggle')!;
    const usage = root.querySelector<HTMLElement>('.performance-usage-tables')!;
    const primary = [...root.querySelectorAll('.performance-detail-tables > app-performance-table')];
    const prefix = scope === 'utility' ? '' : scope[0].toUpperCase() + scope.slice(1) + ' ';
    expect(primary.map(table => table.querySelector('caption')!.textContent)).toEqual([prefix + 'Savings', prefix + 'Contribution']);
    expect(usage.hidden).toBe(true); expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.textContent).toContain('Show tables');
    expect(button.getAttribute('aria-controls')).toBe('performance-' + scope + '-usage-tables');
    expect(button.getAttribute('aria-controls')).toBe(usage.id);
    expect(root.querySelectorAll('h4')).toHaveLength(1);
    const headers = [...usage.querySelectorAll('app-performance-table:first-child thead tr:last-child th')].map(cell => cell.textContent?.trim());
    expect(headers).toContain(scope === 'facility' ? 'Facility' : 'Name');
    expect(headers).not.toContain('State');
    button.click(); fixture.detectChanges();
    expect(usage.hidden).toBe(false); expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(button.textContent).toContain('Hide tables');
    usage.querySelector<HTMLButtonElement>('th button')!.click(); fixture.detectChanges();
    expect(usage.querySelector('tbody th')!.textContent).toBe('Plant B');
    button.click(); fixture.detectChanges(); expect(usage.hidden).toBe(true);
    expect(primary.every(table => table.closest('[hidden]') === null)).toBe(true);
    button.click(); fixture.detectChanges();
    expect(usage.querySelector('tbody th')!.textContent).toBe('Plant B');
    expect(tables).toEqual(before);
  });

  it.each(['actual', 'adjusted'])('offers a singular label for the enabled %s table', async metric => {
    const { fixture, tables, root } = await start('group');
    fixture.componentRef.setInput('tables', tables.filter(table => table.id === metric)); fixture.detectChanges();
    expect(root.querySelectorAll('app-performance-table')).toHaveLength(1);
    expect(root.querySelector('.performance-usage-toggle')!.textContent).toContain('Show table');
    expect(root.querySelector('.performance-usage-toggle')!.textContent).not.toContain('Show tables');
    expect(root.querySelector<HTMLElement>('.performance-usage-tables')!.hidden).toBe(true);
    expect(root.querySelector('.performance-details-empty')).toBeNull();
  });

  it('omits the disclosure without usage tables and shows recovery when no metrics are selected', async () => {
    const { fixture, tables, root } = await start('facility');
    fixture.componentRef.setInput('tables', tables.filter(table => table.id === 'savings' || table.id === 'contribution')); fixture.detectChanges();
    expect(root.querySelector('.performance-usage-toggle')).toBeNull();
    expect(root.querySelectorAll('app-performance-table')).toHaveLength(2);
    fixture.componentRef.setInput('tables', []); fixture.detectChanges();
    expect(root.querySelector('table')).toBeNull();
    expect(root.querySelector('[role=status]')!.textContent).toContain('Choose table columns in Setup');
  });
});
