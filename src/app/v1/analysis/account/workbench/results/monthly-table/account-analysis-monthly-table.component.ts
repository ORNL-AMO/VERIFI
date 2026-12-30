import { CommonModule } from '@angular/common';
import { Component, ViewChild, computed, inject, signal } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { PaginationComponent } from '@app/v1/shared/pagination/pagination.component';
import { CopyTableService } from '@shared/helper-services/copy-table.service';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { AnalysisResultColumnChooserComponent } from '@app/v1/shared/analysis-results/column-chooser/analysis-result-column-chooser.component';
import { AnalysisResultsDisplayService } from '@app/v1/shared/analysis-results/display/analysis-results-display.service';
import { analysisResultTableProfile } from '@app/v1/shared/analysis-results/display/analysis-result-table-profile';
import { AnalysisResultMarkerLegendComponent } from '@app/v1/shared/analysis-results/result-markers/analysis-result-marker-legend/analysis-result-marker-legend.component';
import { monthlyResultMarkers, orderedUniqueResultMarkers } from '@app/v1/shared/analysis-results/result-markers/analysis-result-markers';
import { AnalysisResultsMonthlyTablePage, showMonthlyFiscalYear } from '@app/v1/shared/analysis-results/results-table/analysis-results-monthly-table-page';
import { AnalysisResultsTableComponent } from '@app/v1/shared/analysis-results/results-table/analysis-results-table.component';
import { AnalysisResultsTableModule } from '@app/v1/shared/analysis-results/results-table/analysis-results-table.module';
import { analysisResultsTableView } from '@app/v1/shared/analysis-results/results-table/analysis-results-table.view';
import { AnalysisResultStatusComponent } from '@app/v1/shared/analysis-results/status/analysis-result-status.component';
import { AccountAnalysisWorkbenchContext } from '../../account-analysis-workbench-context.service';
import { AccountAnalysisFacilitySelectionService } from '../../select-facility-items/account-analysis-facility-selection.service';
import { AccountAnalysisResultsService } from '../calculation/account-analysis-results.service';

@Component({
  selector: 'app-account-analysis-monthly-table',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, PaginationComponent, IconComponent, AnalysisResultStatusComponent,
    AnalysisResultColumnChooserComponent, AnalysisResultsTableModule, AnalysisResultMarkerLegendComponent],
  templateUrl: './account-analysis-monthly-table.component.html',
  styleUrls: ['./account-analysis-monthly-table.component.css']
})
export class AccountAnalysisMonthlyTableComponent {
  private readonly copyTableService = inject(CopyTableService);
  readonly context = inject(AccountAnalysisWorkbenchContext);
  readonly selection = inject(AccountAnalysisFacilitySelectionService);
  readonly results = inject(AccountAnalysisResultsService);
  readonly displaySettings = inject(AnalysisResultsDisplayService);
  readonly profile = analysisResultTableProfile('account', 'monthly');
  readonly rows = computed(() => {
    const state = this.results.state();
    return state.state === 'ready' ? state.monthly : [];
  });
  readonly rowViews = computed(() => this.rows().map(row => ({ row, markers: monthlyResultMarkers(row) })));
  readonly hasMissingValues = computed(() => this.rows().some(row => row.missingValueWarning));
  readonly legendMarkers = computed(() => orderedUniqueResultMarkers(this.rowViews().flatMap(view => view.markers)));
  readonly hasBanking = computed(() => this.selection.selectionItems().some(item => item.selectedAnalysis?.hasBanking === true));
  readonly blocking = computed(() => this.context.hasBlockingErrors() || !this.selection.resultsReady());
  readonly unit = computed(() => {
    const analysis = this.context.analysis();
    return analysis?.analysisCategory === 'water' ? analysis.waterUnit : analysis?.energyUnit;
  });
  readonly paging = new AnalysisResultsMonthlyTablePage(computed(() => analysisResultsTableView(
    this.rowViews(), this.displaySettings.tableColumns(this.profile), [], 'monthly', this.hasBanking(),
    { showFiscalYear: showMonthlyFiscalYear(this.context.account()) }
  )));
  readonly copyingTable = signal(false);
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
