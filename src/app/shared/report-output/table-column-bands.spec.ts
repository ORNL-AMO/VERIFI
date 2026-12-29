import { projectTableHeaders, tableColumnBands } from './table-column-bands';

describe('report table column bands', () => {
  it('keeps the identifying column and each selected data column in order', () => {
    expect(tableColumnBands(10, 4)).toEqual([[0, 1, 2, 3], [0, 4, 5, 6], [0, 7, 8, 9]]);
    expect(tableColumnBands(3, 4)).toEqual([[0, 1, 2]]);
  });

  it('retains intersecting grouped headers without mutating their spans', () => {
    const headers = [{ content: 'Period', colspan: 1 }, { content: 'Use', colspan: 3 }, { content: 'Savings', colspan: 2 }];
    expect(projectTableHeaders(headers, [0, 3, 4, 5], cell => cell.colspan, (cell, colspan) => ({ ...cell, colspan })))
      .toEqual([{ content: 'Period', colspan: 1 }, { content: 'Use', colspan: 1 }, { content: 'Savings', colspan: 2 }]);
    expect(headers[1].colspan).toBe(3);
  });

  it('retains both identifiers across wide tables without duplicating or dropping data columns', () => {
    const bands = tableColumnBands(10, 4, 2);
    expect(bands).toEqual([[0, 1, 2, 3], [0, 1, 4, 5], [0, 1, 6, 7], [0, 1, 8, 9]]);
    expect(bands.flatMap(band => band.slice(2))).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
    expect(tableColumnBands(3, 4, 2)).toEqual([[0, 1, 2]]);
    expect(tableColumnBands(5, 3, 99)).toEqual([[0, 1, 2], [0, 1, 3], [0, 1, 4]]);
  });
});
