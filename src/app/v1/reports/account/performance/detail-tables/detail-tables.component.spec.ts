import { TestBed } from '@angular/core/testing';
import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { PerformanceReportModule } from '../performance-report.module';
import { performanceMetricTables } from '../performance-metric-tables';
import { performanceColumns } from '../performance-report.view';
import { DetailTablesComponent } from './detail-tables.component';

describe('Performance detail tables', () => {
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

  it.each(['utility', 'facility', 'group'] as const)('shows all %s tables immediately in metric order with independent sorting', async scope => {
    const { fixture, tables, root } = await start(scope), before = structuredClone(tables);
    const primary = [...root.querySelectorAll('.performance-detail-tables > app-performance-table')];
    const prefix = scope === 'utility' ? '' : scope[0].toUpperCase() + scope.slice(1) + ' ';
    expect(primary.map(table => table.querySelector('caption')!.textContent))
      .toEqual(['Actual', 'Adjusted baseline use', 'Savings', 'Contribution'].map(label => prefix + label));
    expect(root.querySelector('[aria-expanded], [hidden]')).toBeNull();
    expect(root.querySelectorAll('h4')).toHaveLength(1);
    const headers = [...primary[0].querySelectorAll('thead tr:last-child th')].map(cell => cell.textContent?.trim());
    expect(headers).toContain(scope === 'facility' ? 'Facility' : 'Name');
    expect(headers).not.toContain('State');
    primary[0].querySelector<HTMLButtonElement>('th button')!.click(); fixture.detectChanges();
    expect(primary[0].querySelector('tbody th')!.textContent).toBe('Plant B');
    expect(primary.slice(1).every(table => table.querySelector('tbody th')!.textContent === 'Plant A')).toBe(true);
    expect(tables).toEqual(before);
  });

  it.each(['actual', 'adjusted'])('shows the enabled %s table directly when it is the only selected metric', async metric => {
    const { fixture, tables, root } = await start('group');
    fixture.componentRef.setInput('tables', tables.filter(table => table.id === metric)); fixture.detectChanges();
    expect(root.querySelectorAll('app-performance-table')).toHaveLength(1);
    expect(root.querySelector('caption')!.textContent).toBe('Group ' + (metric === 'actual' ? 'Actual' : 'Adjusted baseline use'));
    expect(root.querySelector('[aria-expanded], [hidden]')).toBeNull();
    expect(root.querySelector('.performance-details-empty')).toBeNull();
  });

  it('keeps only selected tables and shows recovery when no metrics are selected', async () => {
    const { fixture, tables, root } = await start('facility');
    fixture.componentRef.setInput('tables', tables.filter(table => table.id === 'savings' || table.id === 'contribution')); fixture.detectChanges();
    expect(root.querySelectorAll('app-performance-table')).toHaveLength(2);
    fixture.componentRef.setInput('tables', []); fixture.detectChanges();
    expect(root.querySelector('table')).toBeNull();
    expect(root.querySelector('[role=status]')!.textContent).toContain('No facility usage data');
  });
});
