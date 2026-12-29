import { DecimalPipe } from '@angular/common';
import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { FormControl } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { predictorDataQualityUnit } from '@domain/calculations/data-quality/predictor-data-quality';
import { CopyTableService } from '@shared/helper-services/copy-table.service';
import { MeterResultsChartComponent } from '@app/v1/shared/charts/metric-results-chart/meter-results-chart.component';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { MonthlyPatternsChartComponent } from '@app/v1/visualizations/monthly-patterns/chart/monthly-patterns-chart.component';
import { MonthlyPatternsModule } from '@app/v1/visualizations/monthly-patterns/monthly-patterns.module';
import { FacilityPredictorsWorkspaceService } from '../../facility-predictors-workspace.service';
import { WeatherPredictorWorkbenchContextService } from '../../weather-predictor-workbench/weather-predictor-workbench-context.service';
import { PredictorWorkbenchContextService } from '../predictor-workbench-context.service';
import { predictorWorkbenchHistory, yearlyPredictorData } from './predictor-workbench-data.view';

@Component({
  selector: 'app-predictor-workbench-data',
  standalone: true,
  imports: [DecimalPipe, IconComponent, MeterResultsChartComponent, MonthlyPatternsModule, RouterLink],
  templateUrl: './predictor-workbench-data.component.html',
  styleUrls: [
    '../../../../shared/data-workbench/results-table.css',
    './predictor-workbench-data.component.css'
  ]
})
export class PredictorWorkbenchDataComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly store = inject(AccountWorkspaceStore);
  private readonly workspace = inject(FacilityPredictorsWorkspaceService);
  private readonly standardContext = inject(PredictorWorkbenchContextService, { optional: true });
  private readonly weatherContext = inject(WeatherPredictorWorkbenchContextService, { optional: true });
  private readonly params = toSignal(this.route.paramMap, { initialValue: this.route.snapshot.paramMap });
  private readonly table = viewChild<ElementRef<HTMLTableElement>>('yearlyTable');
  private readonly copyService = inject(CopyTableService);
  private readonly yearToDate = new FormControl(false, { nonNullable: true });
  private readonly sort = signal<{ column: 'year' | 'value'; direction: 'ascending' | 'descending' }>({
    column: 'year', direction: 'descending'
  });
  private readonly hiddenYears = signal<{ guid: string | undefined; years: readonly number[] }>({ guid: undefined, years: [] });
  private readonly patternsChart = viewChild(MonthlyPatternsChartComponent);

  readonly isWeather = !!this.weatherContext;
  readonly yearly = this.route.snapshot.data['predictorTab'] === 'yearly';
  readonly yearLabel = computed(() => this.workspace.facility()?.fiscalYear === 'nonCalendarYear' ? 'Fiscal year' : 'Year');
  readonly ytd = toSignal(this.yearToDate.valueChanges, { initialValue: false });
  readonly predictor = computed(() => this.weatherContext
    ? this.weatherContext.predictors().find(predictor => predictor.guid === this.params().get('predictorGuid'))
    : this.standardContext?.predictor());
  readonly metrics = computed(() => {
    const predictor = this.predictor();
    return predictor ? [{
      id: 'value',
      label: predictor.name || 'Predictor value',
      unit: predictorDataQualityUnit(predictor),
      showOriginalValue: !this.yearly
    }] : [];
  });
  readonly history = computed(() => {
    const snapshot = this.store.snapshot(), facility = this.workspace.facility(), predictor = this.predictor();
    return snapshot && facility && predictor ? predictorWorkbenchHistory(snapshot, facility, predictor) : undefined;
  });
  readonly comparison = computed(() => {
    const history = this.history();
    if (history?.state !== 'ready') return undefined;
    const visibility = this.hiddenYears();
    return visibility.guid === this.predictor()?.guid
      ? { ...history.comparison, years: history.comparison.years.map(year => ({ ...year, visible: !visibility.years.includes(year.year) })) }
      : history.comparison;
  });
  readonly annual = computed(() => {
    const history = this.history(), facility = this.workspace.facility(), predictor = this.predictor();
    return history?.state === 'ready' && facility && predictor
      ? yearlyPredictorData(history.months, facility, predictor, this.ytd()) : undefined;
  });
  readonly sortAria = computed(() => ({ [this.sort().column]: this.sort().direction }));
  readonly sortedRows = computed(() => {
    const { column, direction } = this.sort();
    return [...(this.annual()?.rows ?? [])].sort((a, b) => {
      const aValue = column === 'year' ? a.sortValue : a.values['value'];
      const bValue = column === 'year' ? b.sortValue : b.values['value'];
      if (aValue === null) return bValue === null ? b.sortValue - a.sortValue : 1;
      if (bValue === null) return -1;
      return (direction === 'ascending' ? aValue - bValue : bValue - aValue) || b.sortValue - a.sortValue;
    });
  });

  setYearToDate(active: boolean): void {
    this.yearToDate.setValue(active);
  }

  requestSort(column: 'year' | 'value'): void {
    this.sort.update(current => ({
      column,
      direction: current.column === column && current.direction === 'descending' ? 'ascending' : 'descending'
    }));
  }

  copyTable(): void {
    this.copyService.copyTable(this.table());
  }

  setHiddenYears(years: readonly number[]): void {
    this.hiddenYears.set({ guid: this.predictor()?.guid, years });
  }

  downloadComparison(): void {
    this.patternsChart()?.downloadPng('predictor-monthly-year-comparison');
  }
}
