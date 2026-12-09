import { Component, DestroyRef, computed, effect, inject, input, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { orderFacilities } from '@app/v1/shared/facilities/facility-order';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { WorkspaceWriteError } from '@data/account-workspace/workspace-commands.models';
import {
  PortfolioWeatherUpdatePreview,
  WeatherUpdateFacility,
  WeatherUpdateStation,
  WeatherUpdateSummary,
  weatherRangeFromInputs,
  weatherUpdateRangeForm,
  weatherUpdateStationLabel
} from '../../models/weather-readings-update.models';
import { validateWeatherMonthRange, weatherFutureMonthCount, weatherLastTwoYearsRange } from '../../models/weather-range.models';
import { buildWeatherStationIdentities } from '../../models/weather-station-group.models';
import { PredictorWeatherWorkflowService } from '../../predictor-weather-workflow.service';
import { PredictorWorkspaceActionsService } from '../../predictor-workspace-actions.service';
import { WeatherPredictorActionsService } from '../../weather-predictor-actions.service';
import { WeatherReadingsUpdateSlideoutComponent } from '../../shared/weather-readings-update-slideout/weather-readings-update-slideout.component';

@Component({
  selector: 'app-portfolio-weather-readings-update', standalone: true,
  templateUrl: './portfolio-weather-readings-update.component.html',
  imports: [WeatherReadingsUpdateSlideoutComponent],
  providers: [PredictorWeatherWorkflowService, PredictorWorkspaceActionsService, WeatherPredictorActionsService]
})
export class PortfolioWeatherReadingsUpdateComponent {
  private readonly destroy = inject(DestroyRef);
  private readonly workspace = inject(AccountWorkspaceStore);
  private readonly workflow = inject(PredictorWeatherWorkflowService);
  private readonly accountGuid = this.workspace.account()?.guid;
  readonly initialFacilityGuid = input<string>();
  readonly closed = output<void>();
  readonly rangeForm = weatherUpdateRangeForm(weatherLastTwoYearsRange());
  private readonly dateValues = toSignal(this.rangeForm.valueChanges, { initialValue: this.rangeForm.getRawValue() });
  readonly rangeLabel = computed(() => `${this.dateValues().startMonth} through ${this.dateValues().endMonth}`);
  private readonly range = computed(() => weatherRangeFromInputs(this.dateValues().startMonth ?? '', this.dateValues().endMonth ?? ''));
  readonly validationError = computed(() => {
    const range = this.range();
    return range ? validateWeatherMonthRange(range) : 'Enter a valid start and end month.';
  });
  readonly futureMonths = computed(() => {
    const range = this.range();
    return range && !this.validationError() ? weatherFutureMonthCount(range) : 0;
  });
  private readonly preview = signal<PortfolioWeatherUpdatePreview | undefined>(undefined);
  readonly summary = computed<WeatherUpdateSummary | undefined>(() => {
    const preview = this.preview();
    if (!preview) return undefined;
    const stations = preview.stations.map(station => ({
      ...station.target, added: station.add.length, updated: station.update.length, removed: 0, warningMonths: station.warningMonths
    }));
    return {
      stations, removed: 0, added: stations.reduce((total, station) => total + station.added, 0),
      updated: stations.reduce((total, station) => total + station.updated, 0),
      warningMonths: stations.reduce((total, station) => total + station.warningMonths, 0)
    };
  });
  readonly completed = signal(false);
  readonly busy = signal(false);
  readonly progress = computed(() => this.workflow.state().message);
  readonly error = signal<string | undefined>(undefined);
  readonly canAct = computed(() => this.workspace.account()?.guid === this.accountGuid && this.workspace.canWrite()
    && !this.workspace.hasPending() && !this.busy());
  readonly canReview = computed(() => this.canAct() && !this.validationError());
  readonly facilities = computed<readonly WeatherUpdateFacility[]>(() => {
    const account = this.workspace.account();
    if (!account || account.guid !== this.accountGuid) return [];
    const facilities = orderFacilities(this.workspace.facilities().filter(item => item.accountId === account.guid), account.portfolioFacilityOrder);
    const predictors = this.workspace.predictors().filter(item => item.accountId === account.guid);
    return facilities.map(facility => {
      const name = facility.name || 'Unnamed facility';
      const stations = buildWeatherStationIdentities(predictors.filter(item => item.facilityId === facility.guid))
        .flatMap(station => station.stationId?.trim() ? [{
          key: JSON.stringify([facility.guid, station.stationId]), facilityGuid: facility.guid, facilityName: name,
          stationId: station.stationId,
          stationName: weatherUpdateStationLabel(station.stationName, station.stationId, station.predictors[0]?.name)
        }] : []);
      return { guid: facility.guid, name, stations };
    }).filter(facility => facility.stations.length > 0);
  });

  constructor() {
    effect(() => {
      if (this.canAct()) this.rangeForm.enable({ emitEvent: false });
      else this.rangeForm.disable({ emitEvent: false });
    });
    effect(() => {
      const preview = this.preview();
      const revision = this.workspace.revision();
      if (preview && !this.busy() && !this.completed() && preview.workspaceRevision !== revision) this.invalidatePreview();
    });
  }

  async review(targets: readonly WeatherUpdateStation[]): Promise<void> {
    const range = this.range();
    if (!range || !this.canReview() || !targets.length) return;
    const revision = this.workspace.revision();
    this.error.set(undefined);
    this.busy.set(true);
    try {
      const preview = await this.workflow.previewPortfolioReadings(targets, range);
      if (!this.isCurrent()) return;
      if (revision !== this.workspace.revision()) this.invalidatePreview();
      else if (preview) this.preview.set(preview);
      else this.error.set(this.workflow.state().error || 'The reading update could not be prepared.');
    } catch (error) {
      if (this.isCurrent()) this.error.set(error instanceof Error ? error.message : 'The reading update could not be prepared.');
    } finally {
      if (this.isCurrent()) this.busy.set(false);
    }
  }

  edit(): void {
    if (this.busy() || this.completed()) return;
    this.preview.set(undefined);
    this.error.set(undefined);
    this.workflow.reset();
  }

  async confirm(): Promise<void> {
    const preview = this.preview();
    if (!preview || !this.canAct() || this.completed()) return;
    if (preview.workspaceRevision !== this.workspace.revision()) {
      this.invalidatePreview();
      return;
    }
    this.error.set(undefined);
    this.busy.set(true);
    try {
      await this.workflow.commitPortfolioReadings(preview);
      if (this.isCurrent()) this.completed.set(true);
    } catch (error) {
      if (this.isCurrent()) {
        if (error instanceof WorkspaceWriteError) {
          if (error.persistenceCommitted) this.completed.set(true);
          else if (error.code === 'stale-workspace') this.preview.set(undefined);
        }
        this.error.set(error instanceof Error ? error.message : 'The weather readings could not be updated.');
      }
    } finally {
      if (this.isCurrent()) this.busy.set(false);
    }
  }

  private invalidatePreview(): void {
    this.preview.set(undefined);
    this.error.set('Saved weather data changed. Review the reading update again.');
  }

  private isCurrent(): boolean {
    return !this.destroy.destroyed && this.workspace.account()?.guid === this.accountGuid;
  }
}
