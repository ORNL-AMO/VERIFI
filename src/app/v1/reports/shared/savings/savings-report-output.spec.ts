import { SavingsDocument, SavingsTable } from './savings-document';
import { savingsPdf, savingsPowerPoint } from './savings-report-output';
import { analysisResultColumnsForPeriod } from '@app/v1/shared/analysis-results/columns/analysis-result-columns';
import { TableSection } from '@shared/report-output/report-section.model';

describe('Savings PDF outline', () => {
  it('gives headings their own pages and orders tables by category with the complete period in each', () => {
    const annual: SavingsTable = {
      kind: 'table', id: 'annual', period: 'annual', title: 'Annual results',
      view: {
        headers: [
          { id: 'actualEnergy', label: 'Actual use', section: 'use' },
          { id: 'production', label: 'Production', section: 'predictors', usedInAnalysis: true },
          { id: 'savings', label: 'Savings', section: 'improvement' }
        ],
        rows: [{ key: '2023', label: '2023', cells: [{ value: 15 }, { value: 40 }, { value: 6 }], markers: [] }]
      }
    };
    const monthly: SavingsTable = {
      kind: 'table', id: 'monthly', period: 'monthly', title: 'Monthly results',
      view: {
        headers: [{ id: 'fiscal-year', label: 'Period', section: 'period' }, ...annual.view.headers],
        rows: ['Dec 2022', 'Jan 2023'].map((label, index) => ({
          key: label, label, markers: [],
          cells: [{ value: 2022 + index, text: String(2022 + index) }, { value: 10 + index }, { value: 20 + index }, { value: 3 + index }]
        }))
      }
    };
    const document: SavingsDocument = {
      title: 'Savings', subtitle: '', previewSubtitle: '', unit: 'MMBtu', category: 'energy',
      sections: [
        { id: 'facility', title: 'Facility results', entries: [
          annual,
          { kind: 'chart', id: 'monthly-use', title: 'Monthly actual and calculated use', type: 'line',
            unit: 'MMBtu', labels: [], series: [] }
        ] },
        { id: 'group-electricity', title: 'Electricity', entries: [
          annual,
          monthly,
          { kind: 'notice', id: 'monthly-empty', message: 'No monthly values are available for the charts.' }
        ] }
      ]
    };

    const pdf = savingsPdf(document, () => async () => '');

    expect(pdf.sections.filter(section => section.tocInclude)
      .map(section => [section.tocLabel, section.bookmarkLevel, section.pageBreakBefore]))
      .toEqual([
        ['Facility results', 0, true],
        ['Annual Results', 1, true],
        ['Monthly actual and calculated use', 1, true],
        ['Electricity', 0, true],
        ['Annual Results', 1, true],
        ['Monthly Results', 1, true]
      ]);
    expect(pdf.sections.filter(section => section.bookmarkLevel === 0)).toMatchObject([
      { type: 'styledText', pageBreakAfter: true }, { type: 'styledText', pageBreakAfter: true }
    ]);
    const monthlyTables = pdf.sections.filter(section => section.type === 'table' && section.title?.startsWith('Monthly Results'));
    expect(monthlyTables).toMatchObject([
      { title: 'Monthly Results - Consumption', tocLabel: 'Monthly Results', subHeaders: ['Month', 'Period', 'Actual use'],
        rows: [['Dec 2022', '2022', '10'], ['Jan 2023', '2023', '11']] },
      { title: 'Monthly Results - Production Variables', subHeaders: ['Month', 'Period', 'Production *'],
        rows: [['Dec 2022', '2022', '20'], ['Jan 2023', '2023', '21']] },
      { title: 'Monthly Results - Incremental Improvement', subHeaders: ['Month', 'Period', 'Savings'],
        rows: [['Dec 2022', '2022', '3'], ['Jan 2023', '2023', '4']] }
    ]);
  });
});

describe('Account Savings export cover and incremental columns', () => {
  it.each(['annual', 'monthly'] as const)('uses the account cover and keeps all %s incremental columns together', period => {
    const metrics = analysisResultColumnsForPeriod(period, true).filter(column => column.section === 'improvement');
    const table: SavingsTable = { kind: 'table', id: period, title: period + ' results', period,
      view: { headers: [
        ...(period === 'monthly' ? [{ id: 'fiscal-year', label: 'Period', section: 'period' as const }] : []), ...metrics
      ], rows: Array.from({ length: period === 'monthly' ? 24 : 3 }, (_, index) => ({ key: String(index),
        label: period === 'monthly' ? 'Jan ' + (2022 + index) : String(2022 + index), markers: [],
        cells: [...(period === 'monthly' ? [{ value: 2022, text: '2022' }] : []), ...metrics.map((metric, column) => ({ value: index - column, percent: metric.percent }))]
      })) } };
    const document: SavingsDocument = { title: 'Savings progress', accountName: 'Example account',
      subtitle: 'Analysis and coverage details', previewSubtitle: '', unit: 'MMBtu', category: 'energy',
      sections: [{ id: 'account', title: 'Account results', entries: [table] }] };
    const capture = () => async () => '';
    const pdf = savingsPdf(document, capture), ppt = savingsPowerPoint(document, capture);
    expect(pdf.metadata).toMatchObject({ title: 'Savings progress', subtitle: 'Example account' });
    expect(Number.isNaN(Date.parse(pdf.metadata.dateGenerated))).toBe(false);
    expect(ppt.slides[0]).toMatchObject({ type: 'title', title: 'Savings progress', subtitle: 'Example account' });
    expect(ppt.slides[0].type === 'title' && Number.isNaN(Date.parse(ppt.slides[0].date!))).toBe(false);
    const pdfTables = pdf.sections.filter((section): section is TableSection => section.type === 'table');
    const pptTables = ppt.slides.filter(slide => slide.type === 'table');
    expect(pdfTables).toHaveLength(1); expect(pptTables).toHaveLength(period === 'monthly' ? 2 : 1);
    if (period === 'monthly') {
      expect(pdfTables[0].fitColumns).toBeUndefined();
      expect(pdfTables[0].columnWidths).toBeUndefined();
      expect(pptTables.map(table => table.rows.length)).toEqual([12, 12]);
    } else expect(pdfTables[0].fitColumns).toBe(true);
    for (const output of pptTables) {
      expect(output.fitColumns).toBe(true);
      expect(output.columnWidths).toHaveLength(table.view.headers.length + 1);
      expect(output.subHeaders?.slice(1)).toEqual(table.view.headers.map(column => column.label));
      expect(output.rows.every(row => row.length === output.subHeaders?.length)).toBe(true);
    }
    expect(pdfTables[0].rows).toEqual(pptTables.flatMap(table => table.rows));
  });
  it.each([12, 13, 24, 25])('paginates every monthly block in groups of 12 without losing any of %i entries or columns', count => {
    const metrics = analysisResultColumnsForPeriod('monthly', true);
    const table: SavingsTable = { kind: 'table', id: 'monthly', title: 'Monthly results', period: 'monthly',
      view: { headers: [{ id: 'fiscal-year', label: 'Period', section: 'period' }, ...metrics],
        rows: Array.from({ length: count }, (_, index) => ({ key: String(index), label: 'Month ' + index, markers: [],
          cells: [{ value: 2022 }, ...metrics.map(() => ({ value: index }))] })) } };
    const document: SavingsDocument = { title: 'Savings', accountName: 'Account', subtitle: '', previewSubtitle: '', category: 'energy', unit: 'MMBtu',
      sections: [{ id: 'account', title: 'Account results', entries: [table] }] };
    const pdf = savingsPdf(document, () => async () => '').sections.filter((section): section is TableSection => section.type === 'table');
    const ppt = savingsPowerPoint(document, () => async () => '').slides.filter(slide => slide.type === 'table');
    expect(pdf).toHaveLength(2);
    expect(ppt).toHaveLength(2 * Math.ceil(count / 12));
    for (const block of pdf) {
      const pages = ppt.filter(slide => slide.title.startsWith(block.title!));
      expect(pages.flatMap(page => page.rows)).toEqual(block.rows);
      expect(pages.map(page => page.rows.length)).toEqual(Array.from({ length: Math.ceil(count / 12) }, (_, page) => Math.min(12, count - 12 * page)));
      for (const page of pages) {
        expect(page.fitColumns).toBe(true);
        expect(page.subHeaders).toEqual(block.subHeaders);
        expect(page.columnWidths).toHaveLength(block.subHeaders!.length);
      }
      expect(block.fitColumns).toBeUndefined();
      expect(block.columnWidths).toBeUndefined();
    }
  });
});

describe('Savings PowerPoint tables', () => {
  it('uses the group name on the divider and gives each editable table and chart its own title', () => {
    const monthly: SavingsTable = {
      kind: 'table', id: 'monthly', period: 'monthly', title: 'Monthly results',
      view: {
        headers: [
          { id: 'fiscal-year', label: 'Period', section: 'period' },
          { id: 'actualEnergy', label: 'Actual use', section: 'use' },
          { id: 'production', label: 'Production', section: 'predictors', usedInAnalysis: true },
          { id: 'savings', label: 'Savings', section: 'improvement' }
        ],
        rows: [{ key: '2023-01', label: 'Jan 2023', markers: [],
          cells: [{ value: 2023, text: '2023' }, { value: 10 }, { value: 20 }, { value: 5 }] }]
      }
    };
    const document: SavingsDocument = {
      title: 'Savings', subtitle: '', previewSubtitle: '', unit: 'MMBtu', category: 'energy',
      sections: [{ id: 'group-electricity', title: 'Electricity', entries: [
        monthly,
        { kind: 'chart', id: 'monthly-use', title: 'Monthly actual and calculated use', type: 'line', unit: 'MMBtu',
          labels: ['Jan 2023'], series: [{ name: 'Actual use', color: 'var(--v1-muted)', values: [10] }] },
        { kind: 'notice', id: 'rolling-empty', message: 'Too little history to chart trailing savings.' }
      ] }]
    };

    const presentation = savingsPowerPoint(document, () => async () => '');

    expect(presentation.slides.filter(slide => slide.title === 'Electricity')).toMatchObject([
      { type: 'title', layout: 'section' }
    ]);
    expect(presentation.slides.find(slide => slide.type === 'chart')?.title).toBe('Monthly actual and calculated use');
    expect(presentation.slides.filter(slide => slide.type === 'table')).toMatchObject([
      { title: 'Monthly Results - Consumption', subHeaders: ['Month', 'Period', 'Actual use'],
        rows: [['Jan 2023', '2023', '10']] },
      { title: 'Monthly Results - Production Variables', subHeaders: ['Month', 'Period', 'Production *'],
        rows: [['Jan 2023', '2023', '20']] },
      { title: 'Monthly Results - Incremental Improvement', subHeaders: ['Month', 'Period', 'Savings'],
        rows: [['Jan 2023', '2023', '5']] },
      { title: 'Report Note', rows: [['Too little history to chart trailing savings.']] }
    ]);
  });
});
