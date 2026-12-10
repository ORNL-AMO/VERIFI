import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { AnalysisColumnOptionsComponent } from '@app/v1/shared/analysis-results/column-options/analysis-column-options.component';
import { AnalysisResultsTableModule } from '@app/v1/shared/analysis-results/results-table/analysis-results-table.module';
import { AnalysisResultMarkerLegendComponent } from '@app/v1/shared/analysis-results/result-markers/analysis-result-marker-legend/analysis-result-marker-legend.component';
import { EChartsChartDirective } from '@app/v1/shared/charts/echarts-chart.directive';
import { PaginationComponent } from '@app/v1/shared/pagination/pagination.component';
import { SavingsColumnOptionsComponent } from './savings-column-options/savings-column-options.component';
import { SavingsDocumentComponent } from './savings-document/savings-document.component';
import { SavingsDataTableComponent } from './savings-data-table/savings-data-table.component';
import { SavingsFigureComponent } from './savings-figure/savings-figure.component';
import { SavingsResultsTableComponent } from './savings-results-table/savings-results-table.component';

@NgModule({
  declarations: [SavingsColumnOptionsComponent, SavingsDocumentComponent, SavingsDataTableComponent, SavingsFigureComponent, SavingsResultsTableComponent],
  imports: [CommonModule, ReactiveFormsModule, AnalysisColumnOptionsComponent, AnalysisResultsTableModule, AnalysisResultMarkerLegendComponent,
    EChartsChartDirective, PaginationComponent],
  exports: [SavingsColumnOptionsComponent, SavingsDocumentComponent]
})
export class SavingsReportSharedModule {}
