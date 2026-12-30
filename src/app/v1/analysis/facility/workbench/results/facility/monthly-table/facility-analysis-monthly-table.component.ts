import { CommonModule } from '@angular/common';
import { Component, ViewChild, computed, inject, signal } from '@angular/core';
import { AnalysisResultsTableComponent } from '@app/v1/shared/analysis-results/results-table/analysis-results-table.component';
import { AnalysisResultsTableModule } from '@app/v1/shared/analysis-results/results-table/analysis-results-table.module';
import { analysisResultsTableView } from '@app/v1/shared/analysis-results/results-table/analysis-results-table.view';
import { analysisResultTableProfile } from '@app/v1/shared/analysis-results/display/analysis-result-table-profile';
import { ReactiveFormsModule } from '@angular/forms';
import { PaginationComponent } from '@app/v1/shared/pagination/pagination.component';
import { CopyTableService } from '@shared/helper-services/copy-table.service';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { FacilityAnalysisWorkbenchContext } from '../../../facility-analysis-workbench-context.service';
import { FacilityAnalysisResultsService } from '../../calculation/facility-analysis-results.service';
import { AnalysisResultStatusComponent } from '@app/v1/shared/analysis-results/status/analysis-result-status.component';
import { AnalysisResultColumnChooserComponent } from '@app/v1/shared/analysis-results/column-chooser/analysis-result-column-chooser.component';
import { AnalysisResultsDisplayService } from '@app/v1/shared/analysis-results/display/analysis-results-display.service';
import { AnalysisResultMarkerLegendComponent } from '@app/v1/shared/analysis-results/result-markers/analysis-result-marker-legend/analysis-result-marker-legend.component';
import {
  AnalysisResultMarker,
  monthlyResultMarkers,
  orderedUniqueResultMarkers
} from '@app/v1/shared/analysis-results/result-markers/analysis-result-markers';
import { AnalysisResultsMonthlyTablePage, showMonthlyFiscalYear } from '@app/v1/shared/analysis-results/results-table/analysis-results-monthly-table-page';
import { facilityPredictorOptions, monthlyModelPredictors, visibleTablePredictors } from '../../presentation/facility-analysis-table-columns';

@Component({
  selector: 'app-facility-analysis-monthly-table',
  standalone: true,
  imports: [AnalysisResultsTableModule, CommonModule, ReactiveFormsModule, PaginationComponent, IconComponent, AnalysisResultStatusComponent, AnalysisResultColumnChooserComponent, AnalysisResultMarkerLegendComponent],
  templateUrl: './facility-analysis-monthly-table.component.html',
  styleUrls: ['./facility-analysis-monthly-table.component.css']
})
export class FacilityAnalysisMonthlyTableComponent {
  private readonly copyTableService = inject(CopyTableService);
  readonly context = inject(FacilityAnalysisWorkbenchContext);
  readonly results = inject(FacilityAnalysisResultsService);
  readonly displaySettings = inject(AnalysisResultsDisplayService);
  readonly rows = computed(() => {
    const state = this.results.state();
    return state.state === 'ready' ? state.monthly : [];
  });
  readonly hasMissingValues = computed(() => this.rows().some(row => row.missingValueWarning));
  readonly hasBanking = computed(() => this.context.analysis()?.hasBanking === true);
  readonly rowViews = computed(() => this.rows().map(row => ({
    row,
    markers: this.facilityMonthlyMarkers(row.date)
  })));
  readonly legendMarkers = computed(() => orderedUniqueResultMarkers(this.rowViews().flatMap(view => view.markers)));
  readonly showFiscalYear = computed(() => showMonthlyFiscalYear(this.context.facility()));
  readonly copyingTable = signal(false);
  readonly profile = computed(() => {
    const state = this.results.state();
    const groups = state.state === 'ready' ? state.groups ?? [] : [];
    const selected = new Set(groups.flatMap(result => monthlyModelPredictors(result.group)));
    return analysisResultTableProfile('facility', 'monthly', `facility:${this.context.analysisGuid()}`,
      facilityPredictorOptions(this.context.workspace.facilityPredictors()), selected);
  });
  readonly tableView = computed(() => {
    const columns = this.displaySettings.tableColumns(this.profile());
    return analysisResultsTableView(this.rowViews(), columns, visibleTablePredictors(columns), 'monthly',
      this.hasBanking(), { showFiscalYear: this.showFiscalYear() });
  });
  readonly paging = new AnalysisResultsMonthlyTablePage(this.tableView);
  readonly unit = computed(() => this.context.analysis()?.analysisCategory === 'water'
    ? this.context.analysis()?.waterUnit
    : this.context.analysis()?.energyUnit);

  private facilityMonthlyMarkers(date: Date): readonly AnalysisResultMarker[] {
    const state = this.results.state();
    if (state.state !== 'ready') return [];
    const target = new Date(date).getTime();
    return orderedUniqueResultMarkers((state.groups ?? []).flatMap(result => {
      const row = result.monthlyAnalysisSummaryData.find(item => new Date(item.date).getTime() === target);
      return row ? monthlyResultMarkers(row) : [];
    }));
  }

  @ViewChild(AnalysisResultsTableComponent) monthlyResultsTable?: AnalysisResultsTableComponent;

  copyTable(): void {
    if (!this.monthlyResultsTable?.table) return;
    this.copyingTable.set(true);
    setTimeout(() => {
      if (this.monthlyResultsTable?.table) this.copyTableService.copyTable(this.monthlyResultsTable.table);
      this.copyingTable.set(false);
    }, 200);
  }
}
