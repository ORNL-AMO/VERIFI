import { AccountWorkspaceQueryService } from '@data/account-workspace/account-workspace-query.service';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { Component, inject } from '@angular/core';
import { FormGroup } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { from, map, Observable, of, switchAll, take } from 'rxjs';
import { LoadingService } from '@app/core-components/loading/loading.service';
import { ToastNotificationsService } from '@shared/notifications/toast-notifications.service';
import { DetailDegreeDay } from '@data/models/degreeDays';
import { IdbFacility } from '@data/models/idbModels/facility';
import { IdbPredictor } from '@data/models/idbModels/predictor';
import { getNewIdbPredictorData, IdbPredictorData } from '@data/models/idbModels/predictorData';
// import { DegreeDaysService } from '@shared/helper-services/degree-days.service';
import { PredictorDataHelperService } from '@shared/helper-services/predictor-data-helper.service';
import { EditPredictorFormService } from '@v0/shared/shared-predictors-content/edit-predictor-form.service';
import { getDegreeDayAmount } from '@shared/sharedHelperFunctions';
import { checkSameMonthPredictorData } from '@data/import/upload-helper-functions';
import { WeatherDataReading, WeatherDataService } from '@v0/weather-data/weather-data.service';
import { getDetailedDataForMonth, hasWeatherDataWarning } from '@v0/weather-data/weatherDataCalculations';
import { getDateFromPredictorData } from '@shared/dateHelperFunctions';
import { Month, Months } from '@shared/form-data/months';
import { RouterGuardService } from '@shared/shared-router-guard-modal/router-guard-service';
import { WorkspaceCommandBoundary } from '@data/account-workspace/workspace-command-boundary.service';
import { PredictorCommandHandler } from '@data/account-workspace/handlers/predictor-command-handler.service';
import { AnalysisCommandHandler } from '@data/account-workspace/handlers/analysis-command-handler.service';
import { DataManagementService } from '@v0/data-management/data-management.service';
import { WeatherPredictorCreationService } from '@v0/shared/shared-predictors-content/weather-predictor-creation.service';

@Component({
  selector: 'app-facility-predictor',
  templateUrl: './facility-predictor.component.html',
  styleUrl: './facility-predictor.component.css',
  standalone: false,
  host: {
    '(window:keydown)': 'handleKeyDown($event)'
  }
})
export class FacilityPredictorComponent {
  private readonly accountWorkspaceQuery = inject(AccountWorkspaceQueryService);
  private readonly accountWorkspaceStore = inject(AccountWorkspaceStore);

  predictor: IdbPredictor;
  predictorForm: FormGroup;
  facility: IdbFacility;
  destroyed: boolean = false;
  latestMeterReading: Date;
  firstMeterReading: Date;
  addOrEdit: 'add' | 'edit' = 'edit';

  showDeletePredictor: boolean = false;

  async handleKeyDown(event: KeyboardEvent) {
    if ((event.ctrlKey || event.metaKey) && event.key === 's') {
      event.preventDefault();
      if (!this.predictorForm.invalid && !this.predictorForm.pristine) {
        await this.saveChanges();
      }
    }
  }

  constructor(
    private activatedRoute: ActivatedRoute,
    private commandBoundary: WorkspaceCommandBoundary,
    private predictorHandler: PredictorCommandHandler,
    private analysisHandler: AnalysisCommandHandler,
    private toastNotificationService: ToastNotificationsService,
    private router: Router,
    private editPredictorFormService: EditPredictorFormService,
    private loadingService: LoadingService,
    private predictorDataHelperService: PredictorDataHelperService,
    private weatherDataService: WeatherDataService,
    private routerGuardService: RouterGuardService,
    private dataManagementService: DataManagementService,
    private weatherPredictorCreationService: WeatherPredictorCreationService
  ) {
  }

  ngOnInit() {
    this.facility = this.accountWorkspaceStore.selectedFacility();
    this.activatedRoute.params.subscribe(params => {
      let predictorId: string = params['id'];
      if (predictorId) {
        this.setPredictor(predictorId);
        const hasDraftMarker = this.dataManagementService.isPredictorDraft(predictorId);
        const isValidDraft = hasDraftMarker
          && this.predictor?.guid === predictorId
          && this.predictor.accountId === this.facility.accountId
          && this.predictor.facilityId === this.facility.guid;
        this.addOrEdit = isValidDraft ? 'add' : 'edit';
        if (hasDraftMarker && !isValidDraft) {
          this.dataManagementService.completePredictorDraft(predictorId);
        }
        this.setLastMeterReading();
      } else {
        //route to manage predictors
      }
    });
  }

  ngOnDestroy() {
    this.destroyed = true;
  }

  setPredictor(predictorId: string) {
    let predictor: IdbPredictor = this.accountWorkspaceQuery.getPredictorByGuid(predictorId);
    if (predictor) {
      this.predictor = JSON.parse(JSON.stringify(predictor));
      this.setPredictorForm();
    } else {
      this.toastNotificationService.showToast('Predictor Not Found', undefined, 2000, false, 'alert-danger');
      this.goToManagePredictors();
    }
  }

  setPredictorForm() {
    this.predictorForm = this.editPredictorFormService.getFormFromPredictor(this.predictor);
  }

  goToManagePredictors() {
    this.router.navigateByUrl('data-management/' + this.facility.accountId + '/facilities/' + this.facility.guid + '/predictors')
  }

  async saveChanges() {
    this.loadingService.setLoadingMessage('Updating Predictors...');
    this.loadingService.setLoadingStatus(true);
    let needsWeatherDataUpdate: boolean = this.editPredictorFormService.setPredictorDataFromForm(this.predictor, this.predictorForm);
    const accountGuid = this.accountWorkspaceStore.account()?.guid;
    const predictor = this.predictor;
    const isDraft = this.addOrEdit === 'add';

    try {
      if (isDraft && predictor.predictorType === 'Weather') {
        await this.commandBoundary.execute(
          { entityKind: 'predictor', changeKind: 'bulk', entityGuid: predictor.guid, label: 'Create Weather Predictors' },
          () => this.weatherPredictorCreationService.createFromForm({
            predictorForm: this.predictorForm,
            facility: this.facility,
            activeAccountGuid: accountGuid,
            weatherStationName: predictor.weatherStationName,
            existingPredictor: predictor,
            shouldStop: () => this.destroyed
          })
        );
      } else {
        await this.commandBoundary.execute(
          { entityKind: 'predictor', changeKind: 'update', entityGuid: predictor.guid, label: 'Update Predictor' },
          async () => {
            await this.predictorHandler.updatePredictor(predictor, accountGuid);
            if (predictor.predictorType == 'Weather' && needsWeatherDataUpdate) {
              await this.updateWeatherData();
            }
            await this.analysisHandler.updateAnalysisPredictor(predictor);
          }
        );
      }
    } catch (error) {
      this.loadingService.setLoadingStatus(false);
      throw error;
    }

    this.predictorForm.markAsPristine();
    if (isDraft) {
      this.dataManagementService.completePredictorDraft(predictor.guid);
    }
    this.loadingService.setLoadingStatus(false);
    this.toastNotificationService.showToast(
      isDraft && predictor.predictorType === 'Weather' ? 'Weather Predictors Created!' : 'Predictor Entries Updated!',
      undefined,
      undefined,
      false,
      'alert-success'
    );
    if (isDraft) {
      this.goToManagePredictors();
    }
  }

  setLastMeterReading() {
    this.latestMeterReading = this.predictorDataHelperService.getLastMeterDate(this.facility);
    this.firstMeterReading = this.predictorDataHelperService.getFirstMeterDate(this.facility);
  }

  async updateWeatherData() {
    let predictorData: Array<IdbPredictorData> = this.accountWorkspaceQuery.getPredictorData(this.predictor.guid);
    if (this.latestMeterReading && this.firstMeterReading) {
      let startDate: Date = new Date(this.firstMeterReading);
      let endDate: Date = new Date(this.latestMeterReading);
      let parsedData: Array<WeatherDataReading> | 'error' = await this.weatherDataService.getHourlyData(this.predictor.weatherStationId, startDate, endDate, []);
      if (parsedData != 'error') {
        while (startDate <= endDate) {
          if (this.destroyed) {
            break;
          }
          let newDate: Date = new Date(startDate);
          let month: Month = Months.find(m => m.monthNumValue == newDate.getMonth());
          let dateString = month.abbreviation + ', ' + newDate.getFullYear();
          this.loadingService.setLoadingMessage('Adding Weather Predictors: ' + dateString);
          let degreeDays: Array<DetailDegreeDay> = getDetailedDataForMonth(parsedData, newDate.getMonth(), newDate.getFullYear(), this.predictor.heatingBaseTemperature, this.predictor.coolingBaseTemperature, this.predictor.weatherStationId, this.predictor.weatherStationName);
          let predictorExists: IdbPredictorData = predictorData.find(pData => { return checkSameMonthPredictorData(pData, newDate) });
          if (!predictorExists) {
            let newPredictorData: IdbPredictorData = getNewIdbPredictorData(this.predictor);
            newPredictorData.month = newDate.getMonth() + 1;
            newPredictorData.year = newDate.getFullYear();
            newPredictorData.amount = getDegreeDayAmount(degreeDays, this.predictor.weatherDataType);
            newPredictorData.weatherDataWarning = hasWeatherDataWarning(degreeDays, this.predictor.weatherDataType);
            await this.predictorHandler.addPredictorData(newPredictorData, this.accountWorkspaceStore.account()?.guid);
          } else {
            predictorExists.month = newDate.getMonth() + 1;
            predictorExists.year = newDate.getFullYear();
            predictorExists.amount = getDegreeDayAmount(degreeDays, this.predictor.weatherDataType);
            predictorExists.weatherDataWarning = hasWeatherDataWarning(degreeDays, this.predictor.weatherDataType);
            delete predictorExists.weatherSourceEvidence;
            predictorExists.weatherDataChanged = false;
            const accountGuid = this.accountWorkspaceStore.account()?.guid;
            await this.predictorHandler.updatePredictorData(predictorExists, accountGuid);
          }
          startDate.setMonth(startDate.getMonth() + 1);
        }
      } else {
        this.toastNotificationService.weatherDataErrorToast();
      }
      //remove data outside of start/end date for meters
      let startDateFilter: Date = new Date(this.firstMeterReading);
      let endDateFilter: Date = new Date(this.latestMeterReading);
      let filterData: Array<IdbPredictorData> = predictorData.filter(pData => {
        let pDataDate: Date = getDateFromPredictorData(pData);
        return (pDataDate.getTime() < startDateFilter.getTime() || pDataDate.getTime() > endDateFilter.getTime());
      });
      for (let i = 0; i < filterData.length; i++) {
        await this.predictorHandler.deletePredictorData(filterData[i].id)
      }
    }
  }

  canDeactivate(): Observable<boolean> {
    const isDraft = !!this.predictor && this.dataManagementService.isPredictorDraft(this.predictor.guid);
    if (this.predictorForm && (this.predictorForm.dirty || isDraft)) {
      this.routerGuardService.setShowSave(true);
      this.routerGuardService.setShowModal(true);
      return this.routerGuardService.getModalAction().pipe(map(action => {
        if (action == 'save') {
          return from(this.saveChanges()).pipe(map(() => true));
        } else if (action == 'discard') {
          if (isDraft) {
            return from(this.discardDraft());
          }
          return of(true);
        }
        return of(false);
      }),
        take(1), switchAll());
    }
    return of(true);
  }

  showDelete() {
    this.showDeletePredictor = true;
  }

  cancelDelete() {
    this.showDeletePredictor = false;
  }

  private async discardDraft(): Promise<boolean> {
    this.loadingService.setLoadingMessage('Discarding Predictor...');
    this.loadingService.setLoadingStatus(true);
    try {
      await this.deletePredictorAndReferences('Discard Predictor Draft');
      this.predictorForm.markAsPristine();
      return true;
    } catch {
      this.toastNotificationService.showToast(
        'Unable to discard predictor',
        'The draft predictor was not fully removed. Please try again.',
        10000,
        false,
        'alert-danger'
      );
      return false;
    } finally {
      this.loadingService.setLoadingStatus(false);
    }
  }

  private async deletePredictorAndReferences(label: string): Promise<void> {
    const predictor = this.predictor;
    const accountGuid = this.accountWorkspaceStore.account()?.guid;
    const predictorData: Array<IdbPredictorData> = this.accountWorkspaceQuery.getPredictorData(predictor.guid);
    await this.commandBoundary.execute(
      { entityKind: 'predictor', changeKind: 'delete', entityGuid: predictor.guid, label },
      async () => {
        await this.predictorHandler.deletePredictor(predictor, accountGuid);
        for (const data of predictorData) {
          await this.predictorHandler.deletePredictorData(data.id);
        }
        await this.analysisHandler.deleteAnalysisPredictor(predictor);
      }
    );
    this.dataManagementService.completePredictorDraft(predictor.guid);
  }

  async confirmDelete() {
    this.showDeletePredictor = false;
    this.loadingService.setLoadingMessage('Deleting Predictor Data...');
    this.loadingService.setLoadingStatus(true);
    const predictor = this.predictor;
    await this.deletePredictorAndReferences('Delete Predictor');
    this.loadingService.setLoadingStatus(false);
    this.toastNotificationService.showToast('Predictor Deleted', undefined, 1000, false, 'alert-success');
    this.goToManagePredictors();
  }

}
