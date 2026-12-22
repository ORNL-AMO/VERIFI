import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { PerformanceChartComponent } from './performance-chart.component';
import { PerformanceChartStub, setupPerformancePresentation } from '../testing/performance-presentation-test-setup';

describe('Performance chart', () => {
  afterEach(() => TestBed.resetTestingModule());
  it('keeps accessible data and initial legend visibility without separate series controls', async () => {
    await setupPerformancePresentation(); const fixture = TestBed.createComponent(PerformanceChartComponent);
    fixture.componentRef.setInput('view', { title: 'Savings By Facility', years: [2022, 2023], series: [
      { id: 'plant', name: 'Plant', values: [0, 20], selected: false }, { id: 'corporate', name: 'Corporate', values: [0, 20], selected: true }
    ] }); fixture.detectChanges();
    const chart = fixture.debugElement.query(By.directive(PerformanceChartStub)).injector.get(PerformanceChartStub);
    expect(chart.option?.legend).toEqual(expect.arrayContaining([
      expect.objectContaining({ data: ['Plant'], selected: { Plant: false } }),
      expect.objectContaining({ data: ['Corporate'], selected: { Corporate: true } })
    ]));
    expect(fixture.nativeElement.querySelector('tbody').textContent).toContain('20 %');
    expect(fixture.nativeElement.querySelector('input, fieldset, details')).toBeNull();
    expect(fixture.nativeElement.querySelector('table').closest('.v1-sr-only')).not.toBeNull();
  });
});
