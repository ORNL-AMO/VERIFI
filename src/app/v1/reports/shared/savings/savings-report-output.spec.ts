import { SavingsDocument, SavingsTable } from './savings-document';
import { savingsPdf, savingsPowerPoint } from './savings-report-output';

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
