import { WeatherStation } from '@data/models/degreeDays';
import { getNewIdbPredictor, IdbPredictor, WeatherDataType } from '@data/models/idbModels/predictor';
import { getNewIdbPredictorData, IdbPredictorData, WeatherSourceEvidence } from '@data/models/idbModels/predictorData';
import { getDetailedDataForMonth, getWeatherSourceEvidence, hasWeatherDataWarning } from '@domain/calculations/weather/weather-data-calculations';
import { DEFAULT_WEATHER_GAP_HOURS, hasWeatherSourceWarning } from '@domain/calculations/weather/weather-gap-warnings';
import {
  HourlyWeatherReading,
  WeatherMonth,
  WeatherMonthRange,
  enumerateWeatherMonths,
  weatherMonthValue
} from '@platform/weather/hourly-weather-data.models';
import { getDegreeDayAmount } from '@shared/sharedHelperFunctions';
import { weatherPredictorUnit } from './predictor-settings.models';
import {
  currentWeatherMonthValue,
  formatWeatherMonth,
  validateWeatherMonthRange,
  weatherMonthKey
} from './weather-range.models';

export interface WeatherPredictorDefinition {
  readonly weatherDataType: WeatherDataType;
  readonly name: string;
  readonly baseTemperature?: number;
  readonly unit?: string;
}

export interface WeatherPredictorGenerationDraft {
  readonly production: boolean;
  readonly station: WeatherStation;
  readonly range: WeatherMonthRange;
  readonly definitions: readonly WeatherPredictorDefinition[];
}

export interface WeatherPredictorGenerationPreview {
  readonly workspaceRevision: number;
  readonly range: WeatherMonthRange;
  readonly predictors: readonly IdbPredictor[];
  readonly readings: readonly IdbPredictorData[];
  readonly warningMonths: readonly WeatherMonth[];
}

export interface WeatherStationSelectionPreviewPoint {
  readonly month: WeatherMonth;
  readonly monthLabel: string;
  readonly amount: number;
  readonly warning: boolean;
  readonly weatherSourceEvidence?: WeatherSourceEvidence;
}

export interface WeatherStationSelectionPreviewSeries {
  readonly key: string;
  readonly name: string;
  readonly weatherDataType: WeatherDataType;
  readonly unit: string;
  readonly points: readonly WeatherStationSelectionPreviewPoint[];
}

export interface WeatherStationSelectionPreview {
  readonly station: WeatherStation;
  readonly range: WeatherMonthRange;
  readonly series: readonly WeatherStationSelectionPreviewSeries[];
  readonly warningMonths: readonly WeatherMonth[];
}

export interface WeatherStationMonthCalculationValue {
  readonly predictorGuid: string;
  readonly amount: number;
  readonly weatherDataWarning: boolean;
  readonly weatherSourceEvidence?: WeatherSourceEvidence;
}

export function buildWeatherGenerationPreview(
  draft: WeatherPredictorGenerationDraft,
  hourlyData: readonly HourlyWeatherReading[],
  accountGuid: string,
  facilityGuid: string,
  workspaceRevision: number,
  gapHours: number | null = DEFAULT_WEATHER_GAP_HOURS
): WeatherPredictorGenerationPreview {
  const rangeError = validateWeatherMonthRange(draft.range);
  if (rangeError) throw new Error(rangeError);
  if (draft.definitions.length === 0) throw new Error('Select at least one weather data type.');
  const seenTypes = new Set<WeatherDataType>();
  const predictors = draft.definitions.map(definition => {
    if (seenTypes.has(definition.weatherDataType)) {
      throw new Error('Each weather data type can only be selected once.');
    }
    seenTypes.add(definition.weatherDataType);
    return createWeatherPredictor(definition, draft, accountGuid, facilityGuid);
  });
  const readings = predictors.flatMap(predictor =>
    calculateWeatherReadings(predictor, draft.range, hourlyData));
  const warningKeys = new Set(readings
    .filter(reading => hasWeatherSourceWarning(reading, gapHours))
    .map(reading => weatherMonthKey(reading.year, reading.month)));
  return {
    workspaceRevision,
    range: draft.range,
    predictors,
    readings,
    warningMonths: enumerateWeatherMonths(draft.range)
      .filter(month => warningKeys.has(weatherMonthKey(month.year, month.month)))
  };
}

export function buildWeatherStationSelectionPreview(
  station: WeatherStation,
  range: WeatherMonthRange,
  definitions: readonly WeatherPredictorDefinition[],
  hourlyData: readonly HourlyWeatherReading[],
  gapHours: number | null = DEFAULT_WEATHER_GAP_HOURS
): WeatherStationSelectionPreview {
  const steps = weatherStationSelectionPreviewSteps(station, range, definitions, hourlyData, gapHours);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/** Yields between predictor-month calculations so the workflow can process cancellation. */
export function* weatherStationSelectionPreviewSteps(
  station: WeatherStation,
  range: WeatherMonthRange,
  definitions: readonly WeatherPredictorDefinition[],
  hourlyData: readonly HourlyWeatherReading[],
  gapHours: number | null = DEFAULT_WEATHER_GAP_HOURS,
  sourceDate = new Date()
): Generator<void, WeatherStationSelectionPreview> {
  const rangeError = validateWeatherMonthRange(range);
  if (rangeError) throw new Error(rangeError);
  if (definitions.length === 0) {
    throw new Error('Add at least one weather predictor before selecting a station.');
  }
  const currentMonth = currentWeatherMonthValue(sourceDate);
  const series: WeatherStationSelectionPreviewSeries[] = [];
  const warningKeys = new Set<string>();
  for (const [index, definition] of definitions.entries()) {
    validateWeatherDefinition(definition);
    const points: WeatherStationSelectionPreviewPoint[] = [];
    for (const point of calculateWeatherDefinitionMonths(definition, station, range, hourlyData, gapHours, currentMonth)) {
      points.push(point);
      if (point.warning) warningKeys.add(weatherMonthKey(point.month.year, point.month.month));
      yield;
    }
    series.push({
      key: `${index}:${definition.weatherDataType}:${definition.name}`,
      name: definition.name.trim(),
      weatherDataType: definition.weatherDataType,
      unit: weatherPredictorUnit(definition.weatherDataType),
      points
    });
  }
  return {
    station,
    range,
    series,
    warningMonths: enumerateWeatherMonths(range)
      .filter(month => warningKeys.has(weatherMonthKey(month.year, month.month)))
  };
}

export function buildWeatherStationMonthCalculation(
  predictors: readonly IdbPredictor[],
  month: WeatherMonth,
  hourlyData: readonly HourlyWeatherReading[],
  gapHours: number | null = DEFAULT_WEATHER_GAP_HOURS
): readonly WeatherStationMonthCalculationValue[] {
  const range = { start: month, end: month };
  const rangeError = validateWeatherMonthRange(range);
  if (rangeError) throw new Error(rangeError);
  if (predictors.length === 0) throw new Error('This weather station has no predictors to calculate.');
  const stationId = predictors[0].weatherStationId?.trim();
  if (!stationId || predictors.some(predictor => predictor.weatherStationId?.trim() !== stationId)) {
    throw new Error('The weather predictors must belong to the same available station.');
  }
  return predictors.map(predictor => {
    const reading = calculateWeatherReadings(predictor, range, hourlyData)[0];
    if (!reading || !Number.isFinite(reading.amount)) {
      throw new Error(`A calculated value is not available for ${predictor.name}.`);
    }
    return {
      predictorGuid: predictor.guid,
      amount: reading.amount,
      weatherDataWarning: hasWeatherSourceWarning(reading, gapHours),
      weatherSourceEvidence: reading.weatherSourceEvidence
    };
  });
}

/** Internal reconciliation helper; not part of the public models barrel. */
export function weatherPredictorFromDefinition(
  current: IdbPredictor,
  definition: WeatherPredictorDefinition & { readonly production: boolean },
  station: WeatherStation
): IdbPredictor {
  validateWeatherDefinition(definition);
  const proposed = structuredClone(current);
  proposed.name = definition.name.trim();
  proposed.production = definition.production;
  proposed.productionInAnalysis = definition.production;
  proposed.unit = weatherPredictorUnit(definition.weatherDataType);
  proposed.weatherDataType = definition.weatherDataType;
  proposed.weatherStationId = station.ID;
  proposed.weatherStationName = station.name;
  proposed.heatingBaseTemperature = definition.weatherDataType === 'HDD'
    ? definition.baseTemperature : undefined;
  proposed.coolingBaseTemperature = definition.weatherDataType === 'CDD'
    ? definition.baseTemperature : undefined;
  return proposed;
}

/** Internal reconciliation helper; not part of the public models barrel. */
export function calculateWeatherReadings(
  predictor: IdbPredictor,
  range: WeatherMonthRange,
  hourlyData: readonly HourlyWeatherReading[]
): IdbPredictorData[] {
  const definition: WeatherPredictorDefinition = {
    weatherDataType: predictor.weatherDataType,
    name: predictor.name,
    baseTemperature: predictor.weatherDataType === 'HDD'
      ? predictor.heatingBaseTemperature
      : predictor.weatherDataType === 'CDD' ? predictor.coolingBaseTemperature : undefined
  };
  const station = { ID: predictor.weatherStationId, name: predictor.weatherStationName };
  return Array.from(calculateWeatherDefinitionMonths(definition, station, range, hourlyData), value => {
    const reading = getNewIdbPredictorData(predictor);
    delete reading.id;
    reading.year = value.month.year;
    reading.month = value.month.month;
    reading.amount = value.amount;
    reading.weatherDataWarning = value.legacyWarning ?? false;
    reading.weatherSourceEvidence = value.weatherSourceEvidence;
    reading.weatherOverride = false;
    reading.weatherDataChanged = false;
    return reading;
  });
}

function createWeatherPredictor(
  definition: WeatherPredictorDefinition,
  draft: WeatherPredictorGenerationDraft,
  accountGuid: string,
  facilityGuid: string
): IdbPredictor {
  validateWeatherDefinition(definition, 'generated');
  const predictor = getNewIdbPredictor(accountGuid, facilityGuid);
  predictor.name = definition.name.trim();
  predictor.production = draft.production;
  predictor.productionInAnalysis = draft.production;
  predictor.predictorType = 'Weather';
  predictor.weatherDataType = definition.weatherDataType;
  predictor.weatherStationId = draft.station.ID;
  predictor.weatherStationName = draft.station.name;
  predictor.unit = weatherPredictorUnit(definition.weatherDataType);
  predictor.canBeNegative = false;
  predictor.ignoreDateStatusChecks = false;
  predictor.noLongerInUse = false;
  if (definition.weatherDataType === 'HDD') predictor.heatingBaseTemperature = definition.baseTemperature;
  if (definition.weatherDataType === 'CDD') predictor.coolingBaseTemperature = definition.baseTemperature;
  return predictor;
}

function* calculateWeatherDefinitionMonths(
  definition: WeatherPredictorDefinition,
  station: Pick<WeatherStation, 'ID' | 'name'>,
  range: WeatherMonthRange,
  hourlyData: readonly HourlyWeatherReading[],
  gapHours: number | null = DEFAULT_WEATHER_GAP_HOURS,
  currentMonth = currentWeatherMonthValue()
): Generator<WeatherStationSelectionPreviewPoint & { legacyWarning?: boolean }> {
  const heatingBase = definition.weatherDataType === 'HDD' ? definition.baseTemperature : undefined;
  const coolingBase = definition.weatherDataType === 'CDD' ? definition.baseTemperature : undefined;
  const readingsByMonth = new Map<number, HourlyWeatherReading[]>();
  const first = weatherMonthValue(range.start);
  const last = weatherMonthValue(range.end);
  for (const reading of hourlyData) {
    const key = weatherMonthValue({ year: reading.time.getFullYear(), month: reading.time.getMonth() + 1 });
    if (!(key >= first && key <= last)) continue;
    const readings = readingsByMonth.get(key);
    if (readings) readings.push(reading);
    else readingsByMonth.set(key, [reading]);
  }
  for (const month of enumerateWeatherMonths(range)) {
    const key = weatherMonthValue(month);
    if (key > currentMonth) {
      yield { month, monthLabel: formatWeatherMonth(month), amount: 0, warning: false };
      continue;
    }
    const monthReadings = readingsByMonth.get(key) ?? [];
    const details = getDetailedDataForMonth(
      monthReadings,
      month.month - 1,
      month.year,
      heatingBase,
      coolingBase,
      station.ID,
      station.name
    );
    // The legacy evidence helper's Date constructor offsets years 1–99 by 1900.
    const evidenceReadings = month.year < 100 ? hourlyData : monthReadings;
    const weatherSourceEvidence = getWeatherSourceEvidence(evidenceReadings, month.month - 1, month.year, definition.weatherDataType);
    yield {
      month,
      monthLabel: formatWeatherMonth(month),
      amount: getDegreeDayAmount(details, definition.weatherDataType),
      warning: hasWeatherSourceWarning({ weatherDataWarning: false, weatherSourceEvidence }, gapHours),
      legacyWarning: hasWeatherDataWarning(details, definition.weatherDataType),
      weatherSourceEvidence
    };
  }
}

function validateWeatherDefinition(
  definition: WeatherPredictorDefinition,
  qualifier = 'weather'
): void {
  const name = definition.name.trim();
  if (!name || name.length > 100) {
    throw new Error(`Each ${qualifier} predictor needs a name of 100 characters or fewer.`);
  }
  if ((definition.weatherDataType === 'HDD' || definition.weatherDataType === 'CDD')
    && !Number.isFinite(definition.baseTemperature)) {
    throw new Error('Enter the applicable base temperature for each degree-day predictor.');
  }
}
