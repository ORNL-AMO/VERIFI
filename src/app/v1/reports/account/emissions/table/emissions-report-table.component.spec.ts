import { TestBed } from '@angular/core/testing';
import { EmissionsReportModule } from '../emissions-report.module';
import { emissionsCell } from '../emissions-report.view';
import { EmissionsReportTableComponent } from './emissions-report-table.component';

describe('Emissions facility table', () => {
  afterEach(() => TestBed.resetTestingModule());
  it('sorts raw numeric values and exposes accessible sort direction', async () => {
    await TestBed.configureTestingModule({ imports: [EmissionsReportModule] }).compileComponents();
    const fixture = TestBed.createComponent(EmissionsReportTableComponent);
    fixture.componentRef.setInput('table', { title: 'Facilities', columns: ['Name', 'Emissions'], sortable: true,
      rows: [[emissionsCell('A'), emissionsCell(100)], [emissionsCell('B'), emissionsCell(9)]] }); fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const button = root.querySelectorAll<HTMLButtonElement>('thead button')[1];
    button.click(); fixture.detectChanges();
    expect(root.querySelector('tbody th')?.textContent).toContain('B'); expect(button.parentElement?.getAttribute('aria-sort')).toBe('ascending');
    button.click(); fixture.detectChanges();
    expect(root.querySelector('tbody th')?.textContent).toContain('A'); expect(button.parentElement?.getAttribute('aria-sort')).toBe('descending');
    expect(root.querySelector('[role="region"]')?.getAttribute('tabindex')).toBe('0');
  });
});
