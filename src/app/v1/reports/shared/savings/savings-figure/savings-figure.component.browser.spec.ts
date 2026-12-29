import { TestBed } from '@angular/core/testing';
import { SavingsChart } from '../savings-charts';
import { SavingsReportSharedModule } from '../savings-report-shared.module';
import { SavingsFigureComponent } from './savings-figure.component';
import { echarts } from '@app/v1/shared/charts/echarts';
import { documentChartOption } from '@app/v1/shared/charts/echarts-image.service';
import { savingsChartOption } from '../savings-charts';

describe('Savings chart accessible values', () => {
  it.each([['$', '1,234.57'], ['MMBtu', '1,234.5679'], ['%', '1,234.5679']])('formats %s data with the appropriate precision', async (unit, expected) => {
    TestBed.configureTestingModule({ imports: [SavingsReportSharedModule] });
    const fixture = TestBed.createComponent(SavingsFigureComponent);
    fixture.componentRef.setInput('figureId', 'precision-figure');
    fixture.componentRef.setInput('chart', { kind: 'chart', id: 'precision', title: 'Precision', unit, type: 'line', labels: ['2023', '2024'],
      series: [{ name: 'Actual', color: 'blue', values: [1234.56789, null] }] } satisfies SavingsChart);
    fixture.detectChanges(); await fixture.whenStable();
    expect([...fixture.nativeElement.querySelectorAll('tbody td')].map((cell: HTMLElement) => cell.textContent?.trim())).toEqual([expected, '\u2014']);
    fixture.destroy();
  });
});

describe('Cost savings shading in Chromium', () => {
  const comparison = (actual: number[], adjusted: number[]): SavingsChart => ({ kind: 'chart', id: 'comparison',
    title: 'Actual vs Adjusted Costs', unit: '$', type: 'line', scaleYAxis: true,
    savingsArea: { actualSeries: 0, adjustedSeries: 1 }, labels: ['2022', '2023'], series: [
      { name: 'Actual Cost', color: 'var(--v1-chart-series-1)', values: actual },
      { name: 'Adjusted Cost', color: 'var(--v1-chart-series-2)', values: adjusted }
    ] });

  it.each([[80, 120, 100, 95.3, 104.7], [-120, -80, -100, -104.7, -95.3]])('paints the savings side of a crossing green for %s to %s', (first, last, adjusted, savingsY, lossY) => {
    const host = document.createElement('div'); document.body.appendChild(host);
    const chart = echarts.init(host, undefined, { renderer: 'canvas', width: 800, height: 400 });
    try {
      const model = comparison([first, last], [adjusted, adjusted]);
      chart.setOption(documentChartOption(savingsChartOption({ ...model, savingsArea: undefined })));
      const unshadedExtent = chart.convertToPixel({ xAxisIndex: 0, yAxisIndex: 0 }, [0, first]);
      chart.setOption(documentChartOption(savingsChartOption(model)), { notMerge: true });
      expect(chart.convertToPixel({ xAxisIndex: 0, yAxisIndex: 0 }, [0, first])).toEqual(unshadedExtent);
      const left = chart.convertToPixel({ xAxisIndex: 0, yAxisIndex: 0 }, [0, savingsY]) as number[];
      const right = chart.convertToPixel({ xAxisIndex: 0, yAxisIndex: 0 }, [1, lossY]) as number[];
      const x = (fraction: number) => left[0] + (right[0] - left[0]) * fraction;
      const sample = (fraction: number, y: number) => chart.renderToCanvas({ pixelRatio: 1, backgroundColor: '#ffffff' })
        .getContext('2d')!.getImageData(Math.round(x(fraction)), Math.round(y), 1, 1).data;
      const savings = sample(.25, left[1]), loss = sample(.75, right[1]);
      expect(savings[1]).toBeGreaterThan(savings[0] + 5);
      expect(savings[1]).toBeGreaterThan(savings[2] + 3);
      expect([...loss].slice(0, 3).every(channel => channel >= 248)).toBe(true);
      chart.dispatchAction({ type: 'legendUnSelect', name: 'Adjusted Cost' });
      expect([...sample(.25, left[1])].slice(0, 3).every(channel => channel >= 248)).toBe(true);
    } finally { chart.dispose(); host.remove(); }
  });

  it('describes the shading without adding synthetic values to the accessible data table', async () => {
    TestBed.configureTestingModule({ imports: [SavingsReportSharedModule] });
    const fixture = TestBed.createComponent(SavingsFigureComponent);
    fixture.componentRef.setInput('figureId', 'cost-comparison');
    fixture.componentRef.setInput('chart', comparison([80, 120], [100, 100]));
    fixture.detectChanges(); await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[role="img"]')!.getAttribute('aria-describedby')).toBe('cost-comparison-savings-area');
    expect(root.querySelector('#cost-comparison-savings-area')!.textContent).toContain('Actual Cost is below Adjusted Cost');
    expect([...root.querySelectorAll('thead th')].map(cell => cell.textContent?.trim())).toEqual(['Period', 'Actual Cost', 'Adjusted Cost']);
    fixture.destroy();
  });
});
