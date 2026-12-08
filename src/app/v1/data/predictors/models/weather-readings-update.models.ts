import { FormControl, FormGroup, Validators } from '@angular/forms';
import { IdbPredictorData } from '@data/models/idbModels/predictorData';
import { WeatherMonth, WeatherMonthRange } from '@platform/weather/hourly-weather-data.models';

export interface WeatherUpdateStation {
  readonly key: string;
  readonly facilityGuid: string;
  readonly facilityName: string;
  readonly stationId: string;
  readonly stationName: string;
}

export interface WeatherUpdateFacility {
  readonly guid: string;
  readonly name: string;
  readonly stations: readonly WeatherUpdateStation[];
}

export interface WeatherUpdateCounts {
  readonly added: number;
  readonly updated: number;
  readonly removed: number;
  readonly warningMonths: number;
}

export interface WeatherUpdateSummary extends WeatherUpdateCounts {
  readonly stations?: readonly (WeatherUpdateStation & WeatherUpdateCounts)[];
}

export interface PortfolioWeatherUpdatePreview {
  readonly accountGuid: string;
  readonly workspaceRevision: number;
  readonly range: WeatherMonthRange;
  readonly stations: readonly {
    readonly target: WeatherUpdateStation;
    readonly predictorGuids: readonly string[];
    readonly add: readonly IdbPredictorData[];
    readonly update: readonly IdbPredictorData[];
    readonly warningMonths: number;
  }[];
}

export function weatherUpdateStationLabel(stationName?: string, stationId?: string, predictorName?: string): string {
  const id = stationId?.trim();
  return [stationName, predictorName].map(name => name?.trim()).find(name => name && name !== id) || 'Weather station';
}

export function weatherUpdateRangeForm(range?: WeatherMonthRange) {
  return new FormGroup({
    startMonth: new FormControl(range ? toWeatherMonthInput(range.start) : '', { nonNullable: true, validators: Validators.required }),
    endMonth: new FormControl(range ? toWeatherMonthInput(range.end) : '', { nonNullable: true, validators: Validators.required })
  });
}

export function toWeatherMonthInput(month: WeatherMonth): string {
  return `${month.year}-${String(month.month).padStart(2, '0')}`;
}

export function weatherRangeFromInputs(start: string, end: string): WeatherMonthRange | undefined {
  const startMonth = parseMonthInput(start);
  const endMonth = parseMonthInput(end);
  return startMonth && endMonth ? { start: startMonth, end: endMonth } : undefined;
}

function parseMonthInput(value: string): WeatherMonth | undefined {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  return match ? { year: Number(match[1]), month: Number(match[2]) } : undefined;
}
