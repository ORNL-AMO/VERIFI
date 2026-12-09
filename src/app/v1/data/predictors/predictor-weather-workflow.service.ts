import { Injectable, OnDestroy, computed, effect, inject, signal, untracked } from '@angular/core';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { effectiveWeatherGapHours } from '@shared/settings-forms/data-validation-settings';
import {
  buildFacilityAnalysesWithoutPredictors,
  buildFacilityAnalysisPredictorUpdates,
  buildFacilityAnalysesWithPredictors
} from '@data/account-workspace/handlers/analysis-command-handler.service';
import { IdbPredictor } from '@data/models/idbModels/predictor';
import { IdbPredictorData } from '@data/models/idbModels/predictorData';
import { WeatherStation } from '@data/models/degreeDays';
import { HourlyWeatherDataService } from '@platform/weather/hourly-weather-data.service';
import { HourlyWeatherReading, WeatherMonth, WeatherMonthRange, weatherMonthValue } from '@platform/weather/hourly-weather-data.models';
import { Subject, firstValueFrom, takeUntil, timer } from 'rxjs';
import {
  PredictorWeatherWorkflowState,
  WeatherMaintenancePreview,
  WeatherMaintenanceRequest,
  WeatherPredictorGenerationDraft,
  WeatherPredictorGenerationPreview,
  WeatherPredictorDefinition,
  WeatherStationSelectionPreview,
  WeatherStationGroupDraft,
  WeatherStationGroupPreview,
  WeatherStationMonthCalculationValue,
  changedAnalysesByGuid,
  buildWeatherStationMonthCalculation,
  buildWeatherGenerationPreview,
  buildWeatherMaintenancePreview,
  buildWeatherStationGroupPreview,
  weatherSourceRangeThroughPresent,
  weatherRangeForReadings
} from './models';
import { WeatherPredictorActionsService } from './weather-predictor-actions.service';
import { weatherStationSelectionPreviewSteps } from './models/weather-generation.models';
import { weatherStationDefinitionNeedsReadings } from './models/weather-reconciliation.models';
import type { PortfolioWeatherUpdatePreview, WeatherUpdateStation } from './models/weather-readings-update.models';
import { validateWeatherMonthRange } from './models/weather-range.models';

const STATION_PREVIEW_MONTHS_PER_BATCH = 6;

export interface WeatherStationSelectionResult {
  readonly preview: WeatherStationSelectionPreview;
  readonly hourlyReadings: readonly HourlyWeatherReading[];
  readonly gapHours: number | null;
}

@Injectable()
export class PredictorWeatherWorkflowService implements OnDestroy {
  private readonly workspace = inject(AccountWorkspaceStore);
  private readonly hourlyWeather = inject(HourlyWeatherDataService);
  private readonly actions = inject(WeatherPredictorActionsService);

  readonly state = signal<PredictorWeatherWorkflowState>({ status: 'idle', message: '' });
  readonly busy = computed(() => ['loading', 'calculating', 'committing'].includes(this.state().status));
  readonly gapHours = computed(() => effectiveWeatherGapHours(this.workspace.account(), this.workspace.selectedFacility()));

  private requestToken = 0;
  private cancellation?: Subject<void>;
  private destroyed = false;
  private observedScope = this.scopeFingerprint();
  private observedOwner = this.scopeFingerprint(false);
  private readonly scopeEffect = effect(() => {
    const scope = this.scopeFingerprint();
    const owner = this.scopeFingerprint(false);
    untracked(() => {
      if (scope !== this.observedScope && this.cancellation) this.cancel();
      if (owner !== this.observedOwner && this.state().status === 'committing') {
        this.requestToken++;
        this.state.set({ status: 'idle', message: '' });
      }
      this.observedScope = scope;
      this.observedOwner = owner;
    });
  });

  ngOnDestroy(): void {
    this.destroyed = true;
    this.cancelActiveRequest();
    this.requestToken++;
  }

  async previewGeneration(
    draft: WeatherPredictorGenerationDraft
  ): Promise<WeatherPredictorGenerationPreview | undefined> {
    const account = this.workspace.account();
    const facility = this.workspace.selectedFacility();
    if (!account || !facility) {
      this.fail('Select an account and facility before generating weather predictors.');
      return undefined;
    }
    return this.loadPreview(
      draft.station.ID,
      draft.range,
      'Loading hourly weather data…',
      hourly => buildWeatherGenerationPreview(
        draft,
        hourly,
        account.guid,
        facility.guid,
        this.workspace.revision(),
        this.gapHours()
      )
    );
  }

  async previewMaintenance(
    predictor: IdbPredictor,
    readings: readonly IdbPredictorData[],
    request: WeatherMaintenanceRequest
  ): Promise<WeatherMaintenancePreview | undefined> {
    return this.loadPreview(
      predictor.weatherStationId,
      request.range,
      'Loading weather data for the requested range…',
      hourly => buildWeatherMaintenancePreview(
        predictor,
        readings,
        request,
        hourly,
        this.workspace.revision(),
        'maintenance',
        predictor,
        this.gapHours()
      )
    );
  }

  async previewStationGroup(
    draft: WeatherStationGroupDraft,
    currentPredictors: readonly IdbPredictor[] = [],
    currentReadings: readonly IdbPredictorData[] = []
  ): Promise<WeatherStationGroupPreview | undefined> {
    const account = this.workspace.account();
    const facility = this.workspace.selectedFacility();
    if (!account || !facility) {
      this.fail('Select an account and facility before managing weather predictors.');
      return undefined;
    }
    const currentByGuid = new Map(currentPredictors.map(predictor => [predictor.guid, predictor]));
    const conflict = this.workspace.facilityPredictors().find(predictor =>
      predictor.predictorType === 'Weather'
      && predictor.weatherStationId === draft.station.ID
      && !currentByGuid.has(predictor.guid));
    if (conflict) {
      this.fail('That weather station already has a workbench. Open the existing station instead.');
      return undefined;
    }
    if (!draft.definitions.some(definition => weatherStationDefinitionNeedsReadings(draft, definition, currentByGuid.get(definition.predictorGuid ?? '')))) {
      return this.withReviewedAnalyses(buildWeatherStationGroupPreview(
        draft,
        currentPredictors,
        currentReadings,
        [],
        account.guid,
        facility.guid,
        this.workspace.revision(),
        this.gapHours()
      ));
    }
    return this.loadPreview(
      draft.station.ID,
      draft.range,
      'Loading hourly weather data for this station…',
      hourly => this.withReviewedAnalyses(buildWeatherStationGroupPreview(
        draft,
        currentPredictors,
        currentReadings,
        hourly,
        account.guid,
        facility.guid,
        this.workspace.revision(),
        this.gapHours()
      ))
    );
  }

  async previewPortfolioReadings(targets: readonly WeatherUpdateStation[], range: WeatherMonthRange): Promise<PortfolioWeatherUpdatePreview | undefined> {
    const account = this.workspace.account();
    const revision = this.workspace.revision();
    const rangeError = validateWeatherMonthRange(range);
    if (!account || !targets.length || rangeError) {
      this.fail(rangeError || 'Select at least one weather station in this account.');
      return undefined;
    }
    const facilities = new Map(this.workspace.facilities().filter(facility => facility.accountId === account.guid)
      .map(facility => [facility.guid, facility]));
    const predictors = this.workspace.predictors().filter(predictor => predictor.accountId === account.guid && predictor.predictorType === 'Weather');
    const readings = this.workspace.predictorData().filter(reading => reading.accountId === account.guid
      && weatherMonthValue(reading) >= weatherMonthValue(range.start) && weatherMonthValue(reading) <= weatherMonthValue(range.end));
    const targetsByStation = new Map<string, WeatherUpdateStation[]>();
    for (const target of targets) {
      if (!target.stationId.trim() || !facilities.has(target.facilityGuid)) {
        this.fail('A selected weather station is no longer available. Review your station selection.');
        return undefined;
      }
      const matches = targetsByStation.get(target.stationId) ?? [];
      matches.push(target);
      targetsByStation.set(target.stationId, matches);
    }

    const stations: PortfolioWeatherUpdatePreview['stations'][number][] = [];
    for (const [stationId, matches] of targetsByStation) {
      const preview = await this.loadPreview(stationId, range, `Loading hourly weather data for ${matches[0].stationName}…`,
        async (hourly, waitForNextBatch) => {
          const stationPreviews: PortfolioWeatherUpdatePreview['stations'][number][] = [];
          for (const target of matches) {
            const included = predictors.filter(predictor => predictor.facilityId === target.facilityGuid && predictor.weatherStationId === stationId);
            if (!included.length) throw new Error(`${target.stationName} is no longer configured at ${target.facilityName}.`);
            const gapHours = effectiveWeatherGapHours(account, facilities.get(target.facilityGuid));
            const add: IdbPredictorData[] = [];
            const update: IdbPredictorData[] = [];
            const warningMonths = new Set<string>();
            for (const predictor of included) {
              if (!await waitForNextBatch()) return undefined;
              const maintenance = buildWeatherMaintenancePreview(predictor,
                readings.filter(reading => reading.facilityId === target.facilityGuid && reading.predictorId === predictor.guid),
                { range, sourceCheck: 'all' }, hourly, revision, 'maintenance', predictor, gapHours);
              add.push(...maintenance.add);
              update.push(...maintenance.update);
              for (const row of maintenance.rows) {
                if (row.sourceWarning) warningMonths.add(row.key);
              }
            }
            stationPreviews.push({ target, predictorGuids: included.map(predictor => predictor.guid), add, update, warningMonths: warningMonths.size });
          }
          return stationPreviews;
        });
      if (!preview) {
        const error = this.state().error;
        if (error) this.fail(`${matches[0].stationName}. ${error}`);
        return undefined;
      }
      if (this.destroyed || this.workspace.account()?.guid !== account.guid || this.workspace.revision() !== revision) return undefined;
      stations.push(...preview);
    }
    return { accountGuid: account.guid, workspaceRevision: revision, range, stations };
  }

  async previewStationSelection(
    station: WeatherStation,
    range: WeatherMonthRange,
    definitions: readonly WeatherPredictorDefinition[]
  ): Promise<WeatherStationSelectionResult | undefined> {
    return this.loadPreview(
      station.ID,
      range,
      'Loading hourly weather data for this station…',
      async (hourly, waitForNextBatch, sourceDate) => {
        const gapHours = this.gapHours();
        const steps = weatherStationSelectionPreviewSteps(station, range, definitions, hourly, gapHours, sourceDate);
        let step = steps.next();
        for (let completedMonths = 1; !step.done; completedMonths++) {
          if (completedMonths % STATION_PREVIEW_MONTHS_PER_BATCH === 0 && !await waitForNextBatch()) {
            return undefined;
          }
          step = steps.next();
        }
        return { preview: step.value, hourlyReadings: hourly, gapHours };
      }
    );
  }

  async calculateStationMonth(
    predictors: readonly IdbPredictor[],
    month: WeatherMonth
  ): Promise<{ values: readonly WeatherStationMonthCalculationValue[]; hourlyReadings: readonly HourlyWeatherReading[] } | undefined> {
    const stationId = predictors[0]?.weatherStationId?.trim();
    if (!stationId) {
      this.fail('This weather station is unavailable. Choose a station in Setup to calculate its readings.');
      return undefined;
    }
    return this.loadPreview(
      stationId,
      { start: month, end: month },
      'Calculating values from station data…',
      hourly => ({
        values: buildWeatherStationMonthCalculation(predictors, month, hourly, this.gapHours()),
        hourlyReadings: hourly
      })
    );
  }

  async previewSettingsChange(
    currentPredictor: IdbPredictor,
    proposedPredictor: IdbPredictor,
    readings: readonly IdbPredictorData[]
  ): Promise<WeatherMaintenancePreview | undefined> {
    const range = weatherRangeForReadings(readings);
    if (!range) {
      this.fail('Calculated settings can be saved directly when no readings exist.');
      return undefined;
    }
    return this.loadPreview(
      proposedPredictor.weatherStationId,
      range,
      'Loading weather data for the proposed settings…',
      hourly => buildWeatherMaintenancePreview(
        currentPredictor,
        readings,
        { range, sourceCheck: 'all' },
        hourly,
        this.workspace.revision(),
        'settings',
        proposedPredictor,
        this.gapHours()
      )
    );
  }

  async previewRestore(
    predictor: IdbPredictor,
    reading: IdbPredictorData
  ): Promise<WeatherMaintenancePreview | undefined> {
    const range: WeatherMonthRange = {
      start: { year: reading.year, month: reading.month },
      end: { year: reading.year, month: reading.month }
    };
    return this.loadPreview(
      predictor.weatherStationId,
      range,
      'Loading weather data for the manual override…',
      hourly => buildWeatherMaintenancePreview(
        predictor,
        [reading],
        { range, sourceCheck: 'all' },
        hourly,
        this.workspace.revision(),
        'restore',
        predictor,
        this.gapHours()
      )
    );
  }

  async commitGeneration(preview: WeatherPredictorGenerationPreview): Promise<readonly IdbPredictor[]> {
    return this.commit('Creating weather predictors…', async () => {
      await this.actions.createWeatherPredictors(preview);
      return preview.predictors;
    });
  }

  async commitMaintenance(preview: WeatherMaintenancePreview): Promise<void> {
    await this.commit('Applying calculated reading changes…', () => this.actions.applyWeatherMaintenance(preview));
  }

  async commitStationGroup(preview: WeatherStationGroupPreview): Promise<void> {
    await this.commit('Saving weather station predictors…', () => this.actions.applyWeatherStationGroup(preview));
  }

  async commitPortfolioReadings(preview: PortfolioWeatherUpdatePreview): Promise<void> {
    await this.commit('Saving weather readings…', () => this.actions.applyPortfolioWeatherReadings(preview));
  }

  async commitSettings(preview: WeatherMaintenancePreview): Promise<void> {
    await this.commit('Saving settings and recalculated readings…', () => this.actions.applyWeatherSettings(preview));
  }

  cancel(): void {
    this.requestToken++;
    this.cancellation?.next();
    this.cancellation?.complete();
    this.cancellation = undefined;
    this.state.set({ status: 'cancelled', message: 'Weather operation cancelled.' });
  }

  reset(): void {
    if (this.busy()) this.cancel();
    this.state.set({ status: 'idle', message: '' });
  }

  private async loadPreview<T>(
    stationId: string,
    range: WeatherMonthRange,
    loadingMessage: string,
    build: (
      hourly: readonly HourlyWeatherReading[],
      waitForNextBatch: () => Promise<boolean>,
      sourceDate: Date
    ) => T | Promise<T | undefined>
  ): Promise<T | undefined> {
    this.cancelActiveRequest();
    const token = ++this.requestToken;
    const scope = this.scopeFingerprint();
    const cancellation = new Subject<void>();
    this.cancellation = cancellation;
    this.state.set({ status: 'loading', message: loadingMessage });
    try {
      const sourceDate = new Date();
      const sourceRange = weatherSourceRangeThroughPresent(range, sourceDate);
      const hourly = sourceRange
        ? await firstValueFrom(
          this.hourlyWeather.load({ stationId, range: sourceRange }).pipe(takeUntil(cancellation)),
          { defaultValue: undefined }
        )
        : [];
      if (!this.acceptRequest(token, scope) || !hourly) return undefined;
      if (sourceRange && hourly.length === 0) throw new Error('No hourly weather data is available for the requested range.');
      this.state.set({ status: 'calculating', message: 'Calculating monthly weather values…' });
      const waitForNextBatch = async () => {
        await firstValueFrom(timer(0).pipe(takeUntil(cancellation)), { defaultValue: undefined });
        return this.acceptRequest(token, scope);
      };
      if (!await waitForNextBatch()) return undefined;
      const preview = await build(hourly, waitForNextBatch, sourceDate);
      if (preview === undefined || !this.acceptRequest(token, scope)) return undefined;
      this.state.set({ status: 'preview-ready', message: 'Review the calculated changes before applying them.' });
      return preview;
    } catch (error) {
      if (!this.acceptRequest(token, scope)) return undefined;
      this.fail(error instanceof Error ? error.message : 'Weather data could not be loaded.');
      return undefined;
    } finally {
      if (token === this.requestToken) this.cancellation = undefined;
      cancellation.complete();
    }
  }

  private async commit<T>(message: string, operation: () => Promise<T>): Promise<T> {
    const token = ++this.requestToken;
    const owner = this.scopeFingerprint(false);
    this.state.set({ status: 'committing', message });
    try {
      const result = await operation();
      if (!this.destroyed && token === this.requestToken && owner === this.scopeFingerprint(false)) this.state.set({ status: 'idle', message: 'Weather changes saved.' });
      return result;
    } catch (error) {
      if (!this.destroyed && token === this.requestToken && owner === this.scopeFingerprint(false)) this.fail(error instanceof Error ? error.message : 'Weather changes could not be saved.');
      throw error;
    }
  }

  private withReviewedAnalyses(preview: WeatherStationGroupPreview): WeatherStationGroupPreview {
    const facility = this.workspace.selectedFacility();
    if (!facility) return preview;
    const current = this.workspace.facilityAnalyses()
      .filter(analysis => analysis.facilityId === facility.guid);
    let proposed = buildFacilityAnalysesWithoutPredictors(
      current,
      new Set(preview.deletePredictors.map(predictor => predictor.guid))
    );
    for (const predictor of preview.updatePredictors) {
      proposed = buildFacilityAnalysisPredictorUpdates(proposed, predictor);
    }
    proposed = buildFacilityAnalysesWithPredictors(proposed, preview.addPredictors);
    return {
      ...preview,
      facilityAnalyses: changedAnalysesByGuid(current, proposed)
    };
  }

  private cancelActiveRequest(): void {
    if (!this.cancellation) return;
    this.requestToken++;
    this.cancellation.next();
    this.cancellation.complete();
    this.cancellation = undefined;
  }

  private fail(message: string): void {
    this.state.set({ status: 'error', message, error: message });
  }

  private scopeFingerprint(includeRevision = true): string {
    return JSON.stringify([this.workspace.account()?.guid, this.workspace.selectedFacility()?.guid,
      includeRevision ? this.workspace.revision() : undefined]);
  }

  private acceptRequest(token: number, scope: string): boolean {
    if (!this.destroyed && token === this.requestToken && scope !== this.scopeFingerprint()) this.cancel();
    return !this.destroyed && token === this.requestToken && scope === this.scopeFingerprint();
  }
}
