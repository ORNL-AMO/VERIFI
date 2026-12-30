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
import { FacilityAnalysisGroupContext } from '../../facility-analysis-group-context.service';
import { FacilityAnalysisGroupResultsService } from '../calculation/facility-analysis-group-results.service';
import { AnalysisResultsDisplayService } from '@app/v1/shared/analysis-results/display/analysis-results-display.service';
import { AnalysisResultStatusComponent } from '@app/v1/shared/analysis-results/status/analysis-result-status.component';
import { AnalysisResultColumnChooserComponent } from '@app/v1/shared/analysis-results/column-chooser/analysis-result-column-chooser.component';
import { AnalysisResultMarkerLegendComponent } from '@app/v1/shared/analysis-results/result-markers/analysis-result-marker-legend/analysis-result-marker-legend.component';
import { monthlyResultMarkers, orderedUniqueResultMarkers } from '@app/v1/shared/analysis-results/result-markers/analysis-result-markers';
import { AnalysisResultsMonthlyTablePage, showMonthlyFiscalYear } from '@app/v1/shared/analysis-results/results-table/analysis-results-monthly-table-page';
import { monthlyModelPredictors, visibleTablePredictors } from '../../../results/presentation/facility-analysis-table-columns';

@Component({
  selector: 'app-facility-analysis-group-monthly-table',
  standalone: true,
  imports: [AnalysisResultsTableModule, CommonModule, ReactiveFormsModule, PaginationComponent, IconComponent, AnalysisResultStatusComponent, AnalysisResultColumnChooserComponent, AnalysisResultMarkerLegendComponent],
  templateUrl: './facility-analysis-group-monthly-table.component.html',
  styleUrls: ['./facility-analysis-group-monthly-table.component.css']
})
export class FacilityAnalysisGroupMonthlyTableComponent {
  private readonly copyTableService = inject(CopyTableService);
  readonly groupContext = inject(FacilityAnalysisGroupContext);
  readonly results = inject(FacilityAnalysisGroupResultsService);
  readonly displaySettings = inject(AnalysisResultsDisplayService);
  readonly rows = computed(() => {
    const state = this.results.state();
    return state.state === 'ready' ? state.monthly : [];
  });
  readonly rowViews = computed(() => this.rows().map(row => ({
    row,
    markers: monthlyResultMarkers(row, this.groupContext.group())
  })));
  readonly legendMarkers = computed(() => orderedUniqueResultMarkers(this.rowViews().flatMap(view => view.markers)));
  readonly showFiscalYear = computed(() => showMonthlyFiscalYear(this.groupContext.workbench.facility()));
  readonly copyingTable = signal(false);
  readonly hasMissingValues = computed(() => this.rows().some(row => row.missingValueWarning));
  readonly hasBanking = computed(() => this.groupContext.autosave.draft()?.hasBanking === true);
  readonly profile = computed(() => {
    const group = this.groupContext.group();
    return analysisResultTableProfile('group', 'monthly', group?.idbGroupId ?? '',
      group?.predictorVariables ?? [], new Set(monthlyModelPredictors(group)));
  });
  readonly tableView = computed(() => {
    const columns = this.displaySettings.tableColumns(this.profile());
    return analysisResultsTableView(this.rowViews(), columns, visibleTablePredictors(columns), 'monthly',
      this.hasBanking(), { showModeled: true, showFiscalYear: this.showFiscalYear() });
  });
  readonly paging = new AnalysisResultsMonthlyTablePage(this.tableView);
  readonly unit = computed(() => {
    const analysis = this.groupContext.autosave.draft();
    return analysis?.analysisCategory === 'water' ? analysis.waterUnit : analysis?.energyUnit;
  });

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
