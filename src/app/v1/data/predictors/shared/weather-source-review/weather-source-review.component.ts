import { Component, ElementRef, Injector, OnChanges, afterNextRender, computed, inject, input, signal, viewChild } from '@angular/core';
import { PredictorDataQualityReport } from '@domain/calculations/data-quality/predictor-data-quality';
import { WeatherMonth } from '@platform/weather/hourly-weather-data.models';
import { weatherMonthKey } from '../../models';
import { WeatherSourceReadingsSlideoutComponent } from '../weather-source-readings/weather-source-readings-slideout.component';

@Component({
  selector: 'app-weather-source-review',
  standalone: true,
  imports: [WeatherSourceReadingsSlideoutComponent],
  templateUrl: './weather-source-review.component.html',
  styleUrl: './weather-source-review.component.css'
})
export class WeatherSourceReviewComponent implements OnChanges {
  readonly report = input.required<PredictorDataQualityReport>();
  readonly gapHours = input<number | null>();
  readonly headingLevel = input(3);
  readonly chartMarkersAvailable = input(false);
  private readonly monthKey = signal<string | undefined>(undefined);
  readonly months = computed(() => {
    const report = this.report();
    if (report.predictor.predictorType !== 'Weather') return [];
    return [...new Map([...report.weatherWarningMonths, ...report.weatherChangedMonths]
      .map(month => [month.key, month])).values()].sort((a, b) => b.sortValue - a.sortValue);
  });
  readonly hasStation = computed(() => !!this.report().predictor.weatherStationId?.trim());
  readonly selectedMonth = computed(() => this.months().find(month => month.key === this.monthKey()));
  private readonly detailHeading = viewChild<ElementRef<HTMLElement>>('detailHeading');
  private readonly injector = inject(Injector);

  private owner?: string;

  ngOnChanges(): void {
    const { accountId, facilityId, guid, weatherStationId } = this.report().predictor;
    const owner = JSON.stringify([accountId, facilityId, guid, weatherStationId]);
    if (owner !== this.owner || !this.selectedMonth()) this.monthKey.set(undefined);
    this.owner = owner;
  }

  inspectMonth(month: WeatherMonth): void {
    const key = weatherMonthKey(month.year, month.month);
    if (!this.hasStation() || !this.months().some(choice => choice.key === key)) return;
    this.monthKey.set(key);
    afterNextRender(() => this.detailHeading()?.nativeElement.focus(), { injector: this.injector });
  }

  toggleMonth(key: string): void {
    this.monthKey.update(current => current === key ? undefined : key);
  }
}
