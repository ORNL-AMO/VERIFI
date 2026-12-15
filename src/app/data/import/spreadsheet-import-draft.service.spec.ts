import * as XLSX from 'xlsx';
import { getEmptyFileReference, ImportFileDraft } from './spreadsheet-import.models';
import { meter, reading } from '@app/v1/data/meters/facility-meters.testing';
import { SpreadsheetImportDraftService } from './spreadsheet-import-draft.service';
import { IdbPredictor } from '@data/models/idbModels/predictor';
import { IdbPredictorData } from '@data/models/idbModels/predictorData';
import { profileGeneralWorkbookColumn } from './general-workbook-column-profile';

type ExistingImportDraft = Exclude<ImportFileDraft, { kind: 'energy-uses-template' }>;

describe('SpreadsheetImportDraftService', () => {
  const service = new SpreadsheetImportDraftService(
    {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any
  );

  it('detects all supported VERIFI template families', () => {
    expect(service.detectVersion(['Help', 'Facilities', 'Meters-Utilities', 'Electricity', 'Non-electricity', 'Predictors'])).toBe('V1');
    expect(service.detectVersion([
      'V2', 'Help', 'HIDE_Lists', 'HIDE_Meter_Lists', 'Facilities', 'Meters-Utilities',
      'HIDE_Meters-Utilites', 'Electricity', 'Stationary Fuel - Other Energy', 'Mobile Fuel',
      'Water', 'Other Utility - Emission', 'Predictors', 'Fix Me', 'HIDE_NAICS3'
    ])).toBe('V2');
    expect(service.detectVersion([
      'V2', 'Getting Started', 'HIDE_Lists', 'HIDE_Meter_Lists', 'Facilities', 'Meters-Utilities',
      'HIDE_Meters-Utilites', 'Electricity', 'Stationary Fuel - Other Energy', 'Mobile Fuel',
      'Water', 'Other Utility - Emission', 'Predictors', 'Troubleshooting', 'HIDE_NAICS3'
    ])).toBe('V2');
    expect(service.detectVersion(['Instructions', 'ETH VERIFI Upload'])).toBe('ETH');
    expect(service.detectVersion(['V3', 'Facilities'])).toBe('V3');
  });

  it('distinguishes footprint files from general workbooks', () => {
    expect(service.detectVersion(['Main', 'Energy Consumption', 'Energy Uses', 'Relevant Variables'])).toBe('Footprint-tool');
    expect(service.detectVersion(['Usage Data'])).toBe('Non-template');
  });

  it('excludes hidden worksheets unless they are explicitly requested', () => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['Date'], ['2025-01-01']]), 'Visible');
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['Lookup']]), 'Hidden');
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['Lookup']]), 'Very Hidden');
    workbook.Workbook = {
      Sheets: [
        { name: 'Visible', Hidden: 0 },
        { name: 'Hidden', Hidden: 1 },
        { name: 'Very Hidden', Hidden: 2 }
      ]
    };

    expect(service.visibleWorksheetNames(workbook)).toEqual(['Visible']);
    expect(service.visibleWorksheetNames(workbook, true)).toEqual(['Visible', 'Hidden', 'Very Hidden']);
  });

  it('assigns clear numeric headers when selecting a general worksheet and keeps the assignments editable', () => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
      ['Read Date', 'Thomasville_Electricity_q68', '', 'North-NATURAL_GAS (therm)', 'Plant_Prod', 'Total Production',
        'HDD', 'Electricity Production', 'Water Intake', 'Prod Notes', 'Byproduct', 'Other', 'Electricity', 'Electricity'],
      ['2026-01-01', 12, null, '14', 30, 35, 2, 6, 8, 'Shift records', 9, 4, 10, 12]
    ]), 'Data');
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
      ['Date', 'Read Date', 'Water Intake', 'NaturalGas', 'Production'], ['2026-01-01', '2026-01-01', 19, 34, null]
    ]), 'Other data');
    const draft = importDraft('general-workbook', { workbook });
    const items = (target: string) => draft.columnGroups.find(group => group.groupLabel === target)!.groupItems;
    const headers = (target: string) => items(target).map(item => item.value);

    service.selectWorksheet(draft, 'Data');

    expect(headers('Date')).toEqual(['Read Date']);
    expect(headers('Meters')).toEqual(['Thomasville_Electricity_q68', 'North-NATURAL_GAS (therm)', 'Water Intake']);
    expect(items('Meters').map(item => item.index)).toEqual([1, 3, 8]);
    expect(headers('Predictors')).toEqual(['Plant_Prod', 'Total Production', 'HDD']);
    expect(headers('Worksheet Columns')).toEqual(['Electricity Production', 'Prod Notes', 'Byproduct', 'Other', 'Electricity', 'Electricity']);

    service.assignColumn(draft, items('Meters')[0].id, 'Worksheet Columns');
    expect(headers('Worksheet Columns')[0]).toBe('Thomasville_Electricity_q68');

    service.selectWorksheet(draft, 'Other data');

    expect(headers('Date')).toEqual([]);
    expect(headers('Meters')).toEqual(['Water Intake', 'NaturalGas']);
    expect(headers('Predictors')).toEqual([]);
    expect(headers('Worksheet Columns')).toEqual(['Date', 'Read Date', 'Production']);
  });

  it('preserves source worksheet rows when blank lines precede an invalid date', () => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
      ['Date', 'Electricity'],
      ['2026-01-01', 12],
      [],
      ['not-a-date', 14]
    ]), 'Data');
    const draft = importDraft('general-workbook', { workbook });

    service.selectWorksheet(draft, 'Data');

    const dateColumn = draft.columnGroups.flatMap(group => group.groupItems)
      .find(item => item.value === 'Date')!;
    const profile = profileGeneralWorkbookColumn(dateColumn, draft.headerMap);
    expect(profile.invalidDateRows).toEqual([4]);
  });

  it('requires a manual Date choice when duplicate headers compete with another usable date', () => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
      ['Date', 'Date', 'Read Date', 'Electricity'],
      ['2026-01-01', '2026-02-01', '2026-03-01', 10]
    ]), 'Data');
    const draft = importDraft('general-workbook', { workbook });

    service.selectWorksheet(draft, 'Data');

    expect(draft.columnGroups.find(group => group.groupLabel === 'Date')?.groupItems).toEqual([]);
    expect(draft.columnGroups.find(group => group.groupLabel === 'Worksheet Columns')?.groupItems.map(item => item.value))
      .toEqual(['Date', 'Date', 'Read Date']);
  });

  it('reads suggested literal headers from their own cells when duplicate names would shadow them', () => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
      ['Date', 'Electricity', 'Electricity', 'Electricity_1', 'Production', 'Production', 'Production_1'],
      ['2026-01-01', 10, 20, 30, 40, 50, 60]
    ]), 'Data');
    const draftService = new SpreadsheetImportDraftService(
      { meterData: () => [], account: () => ({ guid: 'account-a' }), predictors: () => [], predictorData: () => [] } as any,
      { getAccountMetersCopy: () => [meter({ name: 'Electricity_1' })] } as any,
      {} as any, {} as any, {} as any, {} as any, {} as any, {} as any
    );
    const draft = importDraft('general-workbook', {
      workbook, selectedFacilityId: 'facility-a',
      importFacilities: [{ guid: 'facility-a', accountId: 'account-a', name: 'Plant' } as any]
    });

    draftService.selectWorksheet(draft, 'Data');
    draftService.initializeFacilityMappings(draft);

    expect(draft.meters.map(value => value.name)).toEqual(['Electricity_1']);
    expect(draft.meterData.map(value => value.totalImportConsumption)).toEqual([30]);
    expect(draft.predictors.map(value => value.name)).toEqual(['Production_1']);
    expect(draft.predictorData.map(value => value.amount)).toEqual([60]);
  });

  it('keeps manually mapped duplicate dates and readings tied to their physical columns', () => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
      ['Date', 'Date ', 'Electricity', 'Electricity ', 'Production', 'Production'],
      ['2026-01-01', '2026-02-01', 10, 20, 40, 50]
    ]), 'Data');
    const draftService = new SpreadsheetImportDraftService(
      { meterData: () => [], account: () => ({ guid: 'account-a' }), predictors: () => [], predictorData: () => [] } as any,
      { getAccountMetersCopy: () => [meter({ name: 'Electricity' })] } as any,
      { parseFuelType: () => undefined, parseStartingUnit: () => 'kWh' } as any,
      {} as any, {} as any, {} as any, {} as any, {} as any
    );
    const draft = importDraft('general-workbook', {
      workbook, selectedFacilityId: 'facility-a',
      importFacilities: [{ guid: 'facility-a', accountId: 'account-a', name: 'Plant', energyUnit: 'kWh' } as any]
    });

    draftService.selectWorksheet(draft, 'Data');
    const unused = draft.columnGroups.find(group => group.groupLabel === 'Worksheet Columns')!;
    expect(unused.groupItems).toHaveLength(6);
    const [firstDate, secondDate, firstMeter, secondMeter, firstPredictor, secondPredictor] = unused.groupItems;
    expect([firstDate.sourceColumn, secondDate.sourceColumn]).toEqual(['A', 'B']);
    expect(profileGeneralWorkbookColumn(secondDate, draft.headerMap).minDate?.getMonth()).toBe(1);
    draftService.assignColumn(draft, secondDate.id, 'Date');
    draftService.assignColumn(draft, secondMeter.id, 'Meters');
    draftService.assignColumn(draft, secondPredictor.id, 'Predictors');
    draftService.initializeFacilityMappings(draft);

    expect(draft.meterData).toEqual([expect.objectContaining({ month: 2, totalImportConsumption: 20 })]);
    expect(draft.predictorData).toEqual([expect.objectContaining({ month: 2, amount: 50 })]);
    draft.meters[0].skipImport = true;
    draftService.replaceMeter(draft, draft.meters[0].guid, meter({ guid: 'replacement' }));
    expect(draft.meters[0].skipImport).toBe(true);
    expect(draft.meterData).toEqual([expect.objectContaining({ meterId: 'replacement', totalImportConsumption: 20 })]);

    draftService.assignColumn(draft, firstMeter.id, 'Meters');
    draftService.assignColumn(draft, firstPredictor.id, 'Predictors');
    draftService.initializeFacilityMappings(draft);
    expect(new Set(draft.meters.map(value => value.guid)).size).toBe(2);
    expect(draft.meterData.map(value => value.totalImportConsumption)).toEqual([10, 20]);
    expect(draft.predictorData.map(value => value.amount)).toEqual([40, 50]);
  });

  it('moves columns in one batch, swaps Date, preserves source order, and clears derived review state', () => {
    const draft = importDraft('general-workbook', {
      columnGroups: [
        { id: 'unused', groupLabel: 'Worksheet Columns', groupItems: [
          { id: 'gas', index: 2, value: 'Gas' },
          { id: 'read-date', index: 1, value: 'Read Date' }
        ] },
        { id: 'meters', groupLabel: 'Meters', groupItems: [{ id: 'electricity', index: 3, value: 'Electricity' }] },
        { id: 'predictors', groupLabel: 'Predictors', groupItems: [] },
        { id: 'date', groupLabel: 'Date', groupItems: [{ id: 'date-column', index: 0, value: 'Date' }] }
      ],
      meters: [meter({})],
      meterData: [reading({})],
      predictors: [predictor()],
      predictorData: [predictorReading()],
      invalidMeterReadingsAcknowledged: true,
      invalidPredictorReadingsAcknowledged: true,
      excludedMeterReadingIds: ['reading'],
      excludedPredictorReadingIds: ['predictor-reading']
    });

    service.assignColumns(draft, ['gas', 'electricity'], 'Predictors');
    service.assignColumn(draft, 'read-date', 'Date');

    expect(draft.columnGroups.find(group => group.groupLabel === 'Predictors')?.groupItems.map(item => item.id))
      .toEqual(['gas', 'electricity']);
    expect(draft.columnGroups.find(group => group.groupLabel === 'Worksheet Columns')?.groupItems.map(item => item.id))
      .toEqual(['date-column']);
    expect(draft.columnGroups.find(group => group.groupLabel === 'Date')?.groupItems.map(item => item.id))
      .toEqual(['read-date']);
    expect(draft.meters).toEqual([]);
    expect(draft.meterData).toEqual([]);
    expect(draft.predictors).toEqual([]);
    expect(draft.predictorData).toEqual([]);
    expect(draft.invalidMeterReadingsAcknowledged).toBe(false);
    expect(draft.invalidPredictorReadingsAcknowledged).toBe(false);
    expect(draft.excludedMeterReadingIds).toEqual([]);
    expect(draft.excludedPredictorReadingIds).toEqual([]);
  });

  it('does not mutate groups when several columns are assigned to Date', () => {
    const groups = [
      { id: 'unused', groupLabel: 'Worksheet Columns', groupItems: [
        { id: 'one', index: 0, value: 'One' },
        { id: 'two', index: 1, value: 'Two' }
      ] },
      { id: 'date', groupLabel: 'Date', groupItems: [] }
    ];
    const draft = importDraft('general-workbook', { columnGroups: groups });

    service.assignColumns(draft, ['one', 'two'], 'Date');

    expect(draft.columnGroups).toEqual(groups);
  });

  it('moves facility mapping items in one batch, preserves source order, and clears meter review state', () => {
    const draft = importDraft('general-workbook', {
      importFacilities: [
        { guid: 'facility-a', name: 'Plant A' } as any,
        { guid: 'facility-b', name: 'Plant B' } as any
      ],
      meterFacilityGroups: [
        {
          facilityId: 'unmapped', facilityName: 'Unmapped Meters', color: '', groupItems: [
            { id: 'gas', index: 2, value: 'Gas' },
            { id: 'electricity', index: 1, value: 'Electricity' }
          ]
        },
        { facilityId: 'facility-a', facilityName: 'Plant A', color: '', groupItems: [] },
        { facilityId: 'facility-b', facilityName: 'Plant B', color: '', groupItems: [] }
      ],
      meters: [meter({ guid: 'reviewed-meter' })],
      meterData: [reading({ guid: 'reviewed-reading' })],
      newMeterGroups: [{ guid: 'draft-group' } as any],
      skipExistingReadingsMeterIds: ['reviewed-meter'],
      excludedMeterReadingIds: ['reviewed-reading'],
      invalidMeterReadingsAcknowledged: true
    });
    vi.spyOn(service, 'materializeGeneralMeters').mockImplementation(() => undefined);

    service.assignFacilityMappingItems(draft, 'meter', ['gas', 'electricity'], 'facility-b');

    expect(draft.meterFacilityGroups.find(group => group.facilityId === 'facility-b')?.groupItems.map(item => item.id))
      .toEqual(['electricity', 'gas']);
    expect(draft.meterFacilityGroups[0].groupItems).toEqual([]);
    expect(draft.meters).toEqual([]);
    expect(draft.meterData).toEqual([]);
    expect(draft.newMeterGroups).toEqual([]);
    expect(draft.skipExistingReadingsMeterIds).toEqual([]);
    expect(draft.excludedMeterReadingIds).toEqual([]);
    expect(draft.invalidMeterReadingsAcknowledged).toBe(false);
    expect(service.materializeGeneralMeters).toHaveBeenCalledOnce();
  });

  it('does not rematerialize a facility mapping for same-lane items or an invalid destination', () => {
    const draft = importDraft('general-workbook', {
      importFacilities: [{ guid: 'facility-a', name: 'Plant A' } as any],
      meterFacilityGroups: [
        { facilityId: 'unmapped', facilityName: 'Unmapped Meters', color: '', groupItems: [] },
        {
          facilityId: 'facility-a', facilityName: 'Plant A', color: '',
          groupItems: [{ id: 'electricity', index: 1, value: 'Electricity' }]
        }
      ]
    });
    const materialize = vi.spyOn(service, 'materializeGeneralMeters').mockImplementation(() => undefined);
    materialize.mockClear();

    service.assignFacilityMappingItems(draft, 'meter', ['electricity'], 'facility-a');
    service.assignFacilityMappingItems(draft, 'meter', ['electricity'], 'missing-facility');

    expect(materialize).not.toHaveBeenCalled();
    expect(draft.meterFacilityGroups[1].groupItems.map(item => item.id)).toEqual(['electricity']);
  });

  it('stores an initial default facility and later rebuilds both initialized mappings', () => {
    const draft = importDraft('general-workbook', {
      importFacilities: [
        { guid: 'facility-a', name: 'Plant A', color: '#123456' } as any,
        { guid: 'facility-b', name: 'Plant B', color: '#654321' } as any
      ],
      columnGroups: [
        { id: 'meters', groupLabel: 'Meters', groupItems: [{ id: 'meter', index: 1, value: 'Electricity' }] },
        { id: 'predictors', groupLabel: 'Predictors', groupItems: [{ id: 'predictor', index: 2, value: 'Production' }] }
      ]
    });
    const materialize = vi.spyOn(service, 'materializeGeneralRecords').mockImplementation(() => undefined);

    service.setGeneralWorkbookDefaultFacility(draft, 'facility-a');

    expect(draft.selectedFacilityId).toBe('facility-a');
    expect(draft.meterFacilityGroups).toEqual([]);
    expect(materialize).not.toHaveBeenCalled();

    service.initializeFacilityMappings(draft);
    service.setGeneralWorkbookDefaultFacility(draft, 'facility-b');

    expect(draft.selectedFacilityId).toBe('facility-b');
    expect(draft.meterFacilityGroups.find(group => group.facilityId === 'facility-b')?.groupItems.map(item => item.id))
      .toEqual(['meter']);
    expect(draft.predictorFacilityGroups.find(group => group.facilityId === 'facility-b')?.groupItems.map(item => item.id))
      .toEqual(['predictor']);

    service.setGeneralWorkbookDefaultFacility(draft, undefined);

    expect(draft.selectedFacilityId).toBeUndefined();
    expect(draft.meterFacilityGroups.find(group => group.facilityName === 'Unmapped Meters')?.groupItems.map(item => item.id))
      .toEqual(['meter']);
    expect(draft.predictorFacilityGroups.find(group => group.facilityName === 'Unmapped Predictors')?.groupItems.map(item => item.id))
      .toEqual(['predictor']);
    expect(materialize).toHaveBeenCalledTimes(3);
  });

  it('replaces a meter and retargets readings and import decisions without losing source identity', () => {
    const parser = {
      getUtilityMeterData: vi.fn((_workbook, meters) => [reading({ meterId: meters[0].guid })])
    };
    const draftService = new SpreadsheetImportDraftService(
      { meterData: () => [] } as any,
      {} as any,
      {} as any,
      {} as any,
      parser as any,
      {} as any,
      {} as any,
      {} as any
    );
    const original = meter({
      guid: 'import-meter',
      meterNumber: 'WORKBOOK-17',
      importWizardName: 'WORKBOOK-17',
      skipImport: false
    });
    const replacement = meter({ id: 9, guid: 'existing-meter', meterNumber: 'LIVE-42' });
    const draft = importDraft('verifi-v2', {
      meters: [original],
      meterData: [reading({ guid: 'old-reading', meterId: original.guid })],
      skipExistingReadingsMeterIds: [original.guid],
      excludedMeterReadingIds: ['old-reading']
    });

    draftService.replaceMeter(draft, original.guid, replacement);

    expect(draft.meters[0]).toEqual(expect.objectContaining({
      id: 9,
      guid: replacement.guid,
      meterNumber: replacement.meterNumber,
      importWizardName: original.importWizardName,
      skipImport: false
    }));
    expect(parser.getUtilityMeterData).toHaveBeenCalledWith(
      draft.workbook,
      [expect.objectContaining({ guid: replacement.guid, meterNumber: original.importWizardName })]
    );
    expect(draft.meterData[0]).toEqual(expect.objectContaining({
      guid: 'old-reading',
      meterId: replacement.guid
    }));
    expect(draft.skipExistingReadingsMeterIds).toEqual([replacement.guid]);
    expect(draft.excludedMeterReadingIds).toEqual(['old-reading:0']);
  });

  it('preserves the selected occurrence when duplicate meter readings are rebuilt', () => {
    const parser = {
      getUtilityMeterData: vi.fn((_workbook, meters) => [
        reading({ guid: 'rebuilt-a', meterId: meters[0].guid }),
        reading({ guid: 'rebuilt-b', meterId: meters[0].guid })
      ])
    };
    const draftService = new SpreadsheetImportDraftService(
      { meterData: () => [] } as any,
      {} as any, {} as any, {} as any, parser as any, {} as any, {} as any, {} as any
    );
    const original = meter({ guid: 'import-meter', meterNumber: 'WORKBOOK-17', importWizardName: 'WORKBOOK-17' });
    const replacement = meter({ id: 9, guid: 'existing-meter', meterNumber: 'LIVE-42' });
    const draft = importDraft('verifi-v2', {
      meters: [original],
      meterData: [
        reading({ id: 21, guid: 'old-a', meterId: original.guid }),
        reading({ id: 22, guid: 'old-b', meterId: original.guid })
      ],
      excludedMeterReadingIds: ['22:1']
    });

    draftService.replaceMeter(draft, original.guid, replacement);

    expect(draft.meterData.map(value => value.guid)).toEqual(['old-a', 'old-b']);
    expect(draft.excludedMeterReadingIds).toEqual(['22:1']);
  });

  it('materializes general predictors without overwriting reviewed meters', () => {
    const draftService = new SpreadsheetImportDraftService(
      {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any
    );
    const reviewedMeter = meter({ guid: 'reviewed-meter', name: 'Reviewed name' });
    const draft = importDraft('general-workbook', { meters: [reviewedMeter] });

    draftService.materializeGeneralPredictors(draft);

    expect(draft.meters).toEqual([reviewedMeter]);
  });

  it('replaces a predictor and remaps imported readings to existing Weather data as overrides', () => {
    const existingReading = predictorReading({
      id: 42, guid: 'existing-reading', predictorId: 'weather-a', year: 2026, month: 1
    });
    const draftService = new SpreadsheetImportDraftService(
      { predictorData: () => [existingReading] } as any,
      {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any
    );
    const original = predictor({ guid: 'import-a', importWizardName: 'HDD workbook column' });
    const weather = predictor({
      id: 7, guid: 'weather-a', predictorType: 'Weather', weatherStationId: 'KORD',
      weatherStationName: 'Chicago O’Hare', heatingBaseTemperature: 60
    });
    const draft = importDraft('verifi-v3', {
      predictors: [original],
      predictorData: [predictorReading({ predictorId: original.guid, year: 2026, month: 1, amount: 18 })],
      skipExistingPredictorIds: [original.guid],
      excludedPredictorReadingIds: ['predictor-reading-a']
    });

    draftService.replacePredictor(draft, original.guid, weather);

    expect(draft.predictors[0]).toEqual(expect.objectContaining({
      id: 7,
      guid: weather.guid,
      importWizardName: original.importWizardName
    }));
    expect(draft.predictorData[0]).toEqual(expect.objectContaining({
      id: existingReading.id,
      guid: existingReading.guid,
      predictorId: weather.guid,
      amount: 18,
      weatherOverride: true,
      weatherDataWarning: false,
      weatherDataChanged: false
    }));
    expect(draft.skipExistingPredictorIds).toEqual([weather.guid]);
    expect(draft.excludedPredictorReadingIds).toEqual([`${existingReading.id}:0`]);
  });

  it('preserves an automatically matched Weather predictor and treats workbook values as overrides', () => {
    const weather = predictor({
      id: 7, guid: 'weather-a', name: 'HDD 60', predictorType: 'Weather', weatherStationId: 'KORD',
      weatherStationName: 'Chicago O’Hare', heatingBaseTemperature: 60
    });
    const existingReading = predictorReading({
      id: 42, guid: 'existing-reading', predictorId: weather.guid, year: 2026, month: 1, amount: 10,
      weatherSourceEvidence: { longestGapMinutes: 1440, missingSource: true }
    });
    const draftService = new SpreadsheetImportDraftService(
      {
        account: () => ({ guid: 'account-a' }),
        predictors: () => [weather],
        predictorData: () => [existingReading]
      } as any,
      {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any
    );
    const draft = importDraft('general-workbook', {
      importFacilities: [{ guid: 'facility-a', accountId: 'account-a', name: 'Plant' } as any],
      columnGroups: [{
        id: 'date-group', groupLabel: 'Date', groupItems: [{ id: 'date-column', index: 0, value: 'Date' }]
      }],
      predictorFacilityGroups: [{
        facilityId: 'facility-a', facilityName: 'Plant', color: '',
        groupItems: [{ id: 'predictor-column', index: 1, value: 'HDD 60' }]
      }],
      headerMap: [{ Date: '2026-01-01T12:00:00', 'HDD 60': 18 }]
    });

    draftService.materializeGeneralPredictors(draft);

    expect(draft.predictors[0]).toEqual(expect.objectContaining({
      guid: weather.guid,
      predictorType: 'Weather',
      importWizardName: 'HDD 60'
    }));
    expect(draft.predictorData[0]).toEqual(expect.objectContaining({
      id: existingReading.id,
      guid: existingReading.guid,
      amount: 18,
      weatherOverride: true,
      weatherDataWarning: false,
      weatherDataChanged: false
    }));
    expect(draft.predictorData[0]).not.toHaveProperty('weatherSourceEvidence');
    expect(existingReading.weatherSourceEvidence).toEqual({ longestGapMinutes: 1440, missingSource: true });
  });
});

function importDraft(kind: ExistingImportDraft['kind'], values: Partial<ExistingImportDraft> = {}): ExistingImportDraft {
  return {
    ...getEmptyFileReference(),
    id: 'draft-1',
    name: 'test.xlsx',
    workbook: XLSX.utils.book_new(),
    kind,
    status: 'ready',
    findings: [],
    completedSteps: [],
    invalidMeterReadingsAcknowledged: false,
    excludedMeterReadingIds: [],
    skipExistingPredictorIds: [],
    invalidPredictorReadingsAcknowledged: false,
    excludedPredictorReadingIds: [],
    ...values
  };
}

function predictor(overrides: Partial<IdbPredictor> = {}): IdbPredictor {
  return {
    guid: 'predictor-a', accountId: 'account-a', facilityId: 'facility-a', name: 'Production', unit: 'tons',
    description: '', importWizardName: 'Production', production: false, productionInAnalysis: false,
    predictorType: 'Standard', weatherDataType: 'HDD', weatherStationId: '', weatherStationName: '',
    ...overrides
  } as IdbPredictor;
}

function predictorReading(overrides: Partial<IdbPredictorData> = {}): IdbPredictorData {
  return {
    guid: 'predictor-reading-a', accountId: 'account-a', facilityId: 'facility-a', predictorId: 'predictor-a',
    year: 2026, month: 1, amount: 10, weatherOverride: false, weatherDataWarning: true,
    weatherDataChanged: true, ...overrides
  } as IdbPredictorData;
}
