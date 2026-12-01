import { AccountWorkspaceQueryService } from '@data/account-workspace/account-workspace-query.service';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { Component, Input, inject, computed, Injector, Signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { defer, Observable, of, Subscription, switchMap, take } from 'rxjs';
import { RouterGuardService } from '@shared/shared-router-guard-modal/router-guard-service';
import { LoadingService } from 'src/app/core-components/loading/loading.service';
import { ToastNotificationsService } from '@shared/notifications/toast-notifications.service';
import { WorkspaceCommandBoundary } from '@data/account-workspace/workspace-command-boundary.service';
import { PredictorCommandHandler, PredictorDataBatchChanges } from '@data/account-workspace/handlers/predictor-command-handler.service';
import { DetailDegreeDay } from '@data/models/degreeDays';
import { IdbPredictor } from '@data/models/idbModels/predictor';
import { getNewIdbPredictorData, IdbPredictorData } from '@data/models/idbModels/predictorData';
// import { DegreeDaysService } from '@shared/helper-services/degree-days.service';
import { SharedDataService } from '@shared/helper-services/shared-data.service';
import * as _ from 'lodash';
import { IdbFacility } from '@data/models/idbModels/facility';
import { getDegreeDayAmount } from '@shared/sharedHelperFunctions';
import { PredictorDataHelperService } from '@shared/helper-services/predictor-data-helper.service';
import { WeatherDataService } from '@v0/weather-data/weather-data.service';
import { getDateFromPredictorData } from '@shared/dateHelperFunctions';
import { Month, Months } from '@shared/form-data/months';
import { hasWeatherDataWarning } from '@v0/weather-data/weatherDataCalculations';
import { PredictorStatusCheck } from '@app/domain/calculations/status-check-calculations/predictorStatusCheck';
import { FacilityStatusCheck } from '@app/domain/calculations/status-check-calculations/facilityStatusCheck';
import { AccountStatusCheckService } from '@app/shared/helper-services/account-status-check.service';

@Component({
  selector: 'app-calculated-predictor-data-update',
  templateUrl: './calculated-predictor-data-update.component.html',
  styleUrl: './calculated-predictor-data-update.component.css',
  standalone: false
})
export class CalculatedPredictorDataUpdateComponent {
  private readonly accountWorkspaceQuery = inject(AccountWorkspaceQueryService);
  private readonly accountWorkspaceStore = inject(AccountWorkspaceStore);
  private readonly routerGuardService = inject(RouterGuardService);
  private accountStatusCheckService: AccountStatusCheckService = inject(AccountStatusCheckService);
  private facilityStatusCheck: Signal<FacilityStatusCheck> = toSignal(this.accountStatusCheckService.selectedFacilityStatusCheck$);

  @Input()
  predictor: IdbPredictor;

  predictorStatusCheck(): PredictorStatusCheck | undefined {
    const facilityStatusCheck = this.facilityStatusCheck();
    if (!this.predictor || !facilityStatusCheck) {
      return undefined;
    }
    return facilityStatusCheck.predictorsStatusChecks.find(check => check.predictorId === this.predictor.guid);
  }

  itemsPerPage: number;
  itemsPerPageSub: Subscription;
  predictorDataSub: Subscription;

  predictorData: Array<CalculatedPredictorTableItem> = [];
  orderDataField: string = 'date';
  orderByDirection: string = 'desc';
  currentPageNumber: number = 1;
  calculatingData: boolean = false;
  savingData: boolean = false;
  savedForNavigation: boolean = false;
  destroyed: boolean = false;
  paramsSub: Subscription;

  startDate: Date;
  endDate: Date;

  dataSummary: {
    newEntries: number,
    deletedEntries: number,
    changedEntries: number
  } = {
      newEntries: 0,
      deletedEntries: 0,
      changedEntries: 0
    };
  calculationDate: Date;
  latestMeterReading: Date;
  firstMeterReading: Date;

  displayUpdatesModal: boolean = false;
  checkForUpdates: boolean = false;

  months: Array<Month> = Months;
  today: Date = new Date();
  yearOptions: Array<number> = Array.from(
    { length: new Date().getFullYear() - 1999 },
    (_, i) => new Date().getFullYear() - i
  );
  constructor(
    private activatedRoute: ActivatedRoute,
    private commandBoundary: WorkspaceCommandBoundary,
    private predictorHandler: PredictorCommandHandler,
    private sharedDataService: SharedDataService,
    private router: Router,
    private loadingService: LoadingService,
    private toastNotificationService: ToastNotificationsService,
    private predictorDataHelperService: PredictorDataHelperService,
    private weatherDataService: WeatherDataService,
    private injector: Injector
  ) { }

  ngOnInit() {
    this.setLastMeterReading();
    this.predictorDataSub = toObservable(computed(() => [...this.accountWorkspaceStore.facilityPredictorData()]), { injector: this.injector }).subscribe(() => {
      this.setPredictorData();
    });

    if (!this.predictor) {
      this.paramsSub = this.activatedRoute.parent.params.subscribe(params => {
        let predictorId: string = params['id'];
        this.predictor = this.accountWorkspaceQuery.getPredictorByGuid(predictorId);
        this.setPredictorData();
      });
    }

    this.itemsPerPageSub = this.sharedDataService.itemsPerPage.subscribe(val => {
      this.itemsPerPage = val;
    });
  }

  ngOnDestroy() {
    this.itemsPerPageSub?.unsubscribe();
    this.predictorDataSub?.unsubscribe();
    this.paramsSub?.unsubscribe();
    this.destroyed = true;
  }

  setLastMeterReading() {
    let facility: IdbFacility = this.accountWorkspaceStore.selectedFacility();
    this.latestMeterReading = this.predictorDataHelperService.getLastMeterDate(facility);
    this.firstMeterReading = this.predictorDataHelperService.getFirstMeterDate(facility);
  }


  setPredictorData() {
    if (this.predictor && !this.calculatingData && !this.savingData && !this.savedForNavigation) {
      let predictorData: Array<IdbPredictorData> = this.accountWorkspaceQuery.getPredictorData(this.predictor.guid);
      this.predictorData = predictorData.map(pData => {
        return {
          ...pData,
          updatedAmount: undefined,
          changeAmount: undefined,
          deleted: false,
          added: false
        }
      });
      this.predictorData = _.orderBy(this.predictorData, (pData: CalculatedPredictorTableItem) => {
        return getDateFromPredictorData(pData).getTime();
      });
      if (this.predictorData.length > 0) {
        this.startDate = getDateFromPredictorData(this.predictorData[0]);
        this.endDate = getDateFromPredictorData(this.predictorData[this.predictorData.length - 1]);
        if (this.endDate < this.latestMeterReading) {
          this.endDate = new Date(this.latestMeterReading);
          this.updateDataDateChange();
        }
      }
    }
  }

  async setUpdatedAmount(updateAll: boolean) {
    if (this.calculatingData || this.savingData) {
      return;
    }
    this.savedForNavigation = false;
    this.checkForUpdates = true;
    this.closeCheckForUpdatesModal();
    this.calculatingData = true;
    try {
      let predictorStart: number = 0;

      const predictorStatusCheck = this.predictorStatusCheck();
      const monthKeys = new Set(this.predictorData.map(data => `${data.year}-${data.month}`));
      const missingMonths = predictorStatusCheck?.missingEntryMonths?.filter(({ month, year }) => {
        return !monthKeys.has(`${year}-${month}`);
      }) ?? [];

      let existingPredictorIndex: Array<number> = this.predictorData.map((p, idx) => {
        if (p.id && p.updatedAmount == undefined) {
          return idx
        };
        return undefined;
      });
      existingPredictorIndex = existingPredictorIndex.filter(idx => {
        return idx != undefined;
      });
      if (existingPredictorIndex.length > 6 && !updateAll) {
        predictorStart = (existingPredictorIndex.length - 6);
      }
      for (let i = predictorStart; i < existingPredictorIndex.length; i++) {
        if (this.destroyed) {
          break;
        }
        let predictorIndex: number = existingPredictorIndex[i];
        if (!this.predictorData[predictorIndex].weatherOverride && !this.predictorData[predictorIndex].updatedAmount) {
          let entryDate: Date = getDateFromPredictorData(this.predictorData[predictorIndex]);
          let degreeDays: Array<DetailDegreeDay> | 'error' = await this.weatherDataService.getDegreeDaysForMonth(entryDate, this.predictor.weatherStationId, this.predictor.weatherStationName, this.predictor.heatingBaseTemperature, this.predictor.coolingBaseTemperature);
          // let degreeDays: 'error' | Array<DetailDegreeDay> = await this.degreeDaysService.getDailyDataFromMonth(entryDate.getMonth(), entryDate.getFullYear(), this.predictor.heatingBaseTemperature, this.predictor.coolingBaseTemperature, stationId);
          if (degreeDays != 'error') {
            this.predictorData[predictorIndex].updatedAmount = getDegreeDayAmount(degreeDays, this.predictor.weatherDataType);
            this.predictorData[predictorIndex].changeAmount = Math.abs(this.predictorData[predictorIndex].amount - this.predictorData[predictorIndex].updatedAmount)
            this.predictorData[predictorIndex].weatherDataWarning = hasWeatherDataWarning(degreeDays, this.predictor.weatherDataType);
            delete this.predictorData[predictorIndex].weatherSourceEvidence;
          } else {
            this.toastNotificationService.weatherDataErrorToast();
          }
        }
      }
      await this.addMissingMonths(missingMonths);
      this.predictorData = _.orderBy(this.predictorData, (data: CalculatedPredictorTableItem) =>
        getDateFromPredictorData(data).getTime()
      );
      this.setDataSummary();
    } finally {
      this.calculatingData = false;
    }
  }

  async addMissingMonths(missingMonths: Array<{ month: number, year: number }>) {
    for (const missingMonth of missingMonths) {
      if (this.destroyed) {
        break;
      }
      const entryDate: Date = new Date(missingMonth.year, missingMonth.month - 1, 1);
      this.calculationDate = new Date(entryDate);
      const degreeDays: Array<DetailDegreeDay> | 'error' = await this.weatherDataService.getDegreeDaysForMonth(
        entryDate,
        this.predictor.weatherStationId,
        this.predictor.weatherStationName,
        this.predictor.heatingBaseTemperature,
        this.predictor.coolingBaseTemperature
      );
      if (degreeDays == 'error') {
        this.toastNotificationService.weatherDataErrorToast();
        continue;
      }
      const newPredictorData: IdbPredictorData = getNewIdbPredictorData(this.predictor);
      newPredictorData.year = missingMonth.year;
      newPredictorData.month = missingMonth.month;
      newPredictorData.amount = getDegreeDayAmount(degreeDays, this.predictor.weatherDataType);
      newPredictorData.weatherDataWarning = hasWeatherDataWarning(degreeDays, this.predictor.weatherDataType);
      this.predictorData.push({
        ...newPredictorData,
        updatedAmount: newPredictorData.amount,
        changeAmount: 0,
        deleted: false,
        added: true
      });
    }
  }


  async updateDataDateChange() {
    if (this.calculatingData || this.savingData) {
      return;
    }
    this.savedForNavigation = false;
    this.calculatingData = true;
    try {
      if (this.endDate && this.startDate) {
        let endDate: Date = new Date(this.endDate);
        let startDate: Date = new Date(this.startDate);
        let orderedData: Array<CalculatedPredictorTableItem> = _.orderBy(this.predictorData, (pData: CalculatedPredictorTableItem) => {
          return getDateFromPredictorData(pData).getTime();
        });

        if (orderedData.length > 0) {
          let dataEndDate: Date = getDateFromPredictorData(orderedData[orderedData.length - 1]);
          dataEndDate.setMonth(dataEndDate.getMonth() + 1);
          if (dataEndDate <= endDate) {
            await this.addDegreeDays(dataEndDate, endDate);
          }
          let dataStartDate: Date = getDateFromPredictorData(orderedData[0]);
          dataStartDate.setMonth(dataStartDate.getMonth() - 1);
          if (startDate <= dataStartDate) {
            await this.addDegreeDays(startDate, dataStartDate);
          }

          let testStartDate: Date = new Date(this.startDate);
          let testEndDate: Date = new Date(this.endDate);
          if (dataEndDate > testEndDate || dataStartDate > testStartDate) {
            this.predictorData = this.predictorData.filter(pData => {
              return pData.id || ((getDateFromPredictorData(pData).getTime() <= testEndDate.getTime()) && (getDateFromPredictorData(pData).getTime() >= testStartDate.getTime()));
            });
            this.predictorData = this.predictorData.map(pData => {
              if (getDateFromPredictorData(pData).getTime() > testEndDate.getTime() || getDateFromPredictorData(pData).getTime() < testStartDate.getTime()) {
                pData.deleted = true
              } else {
                pData.deleted = false;
              }
              return pData;
            });
          }
        } else {
          let dataEndDate: Date = new Date(endDate);
          // dataEndDate.setMonth(dataEndDate.getMonth() + 1);
          await this.addDegreeDays(startDate, dataEndDate);
        }



        this.setDataSummary();
      }
    } finally {
      this.calculatingData = false;
    }
  }

  async addDegreeDays(startDate: Date, endDate: Date) {
    while (startDate <= endDate) {
      if (this.destroyed) {
        break;
      }
      this.calculatingData = true;
      let newDate: Date = new Date(startDate)
      this.calculationDate = new Date(newDate);
      let degreeDays: Array<DetailDegreeDay> | 'error' = await this.weatherDataService.getDegreeDaysForMonth(newDate, this.predictor.weatherStationId, this.predictor.weatherStationName, this.predictor.heatingBaseTemperature, this.predictor.coolingBaseTemperature);
      // let degreeDays: 'error' | Array<DetailDegreeDay> = await this.degreeDaysService.getDailyDataFromMonth(newDate.getMonth(), newDate.getFullYear(), this.predictor.heatingBaseTemperature, this.predictor.coolingBaseTemperature, this.predictor.weatherStationId);
      if (degreeDays != 'error') {
        let newPredictorData: IdbPredictorData = getNewIdbPredictorData(this.predictor);
        newPredictorData.year = newDate.getFullYear();
        newPredictorData.month = newDate.getMonth() + 1;
        newPredictorData.amount = getDegreeDayAmount(degreeDays, this.predictor.weatherDataType);
        newPredictorData.weatherDataWarning = hasWeatherDataWarning(degreeDays, this.predictor.weatherDataType);
        let tableItem: CalculatedPredictorTableItem = {
          ...newPredictorData,
          updatedAmount: newPredictorData.amount,
          changeAmount: 0,
          deleted: false,
          added: true
        };
        const monthExists = this.predictorData.some(pData => pData.year === tableItem.year && pData.month === tableItem.month);
        if (!monthExists) {
          this.predictorData.push(tableItem);
        }
      } else {
        this.toastNotificationService.weatherDataErrorToast();
      }
      startDate.setMonth(startDate.getMonth() + 1);
    }
  }

  setDataSummary() {
    this.dataSummary = {
      changedEntries: 0,
      deletedEntries: 0,
      newEntries: 0
    }
    this.predictorData.forEach(pData => {
      if (pData.added) {
        this.dataSummary.newEntries++;
      } else if (pData.deleted) {
        this.dataSummary.deletedEntries++;
      } else if (pData.changeAmount != 0 && pData.changeAmount != undefined) {
        this.dataSummary.changedEntries++
      }
    })
  };


  setOrderDataField(str: string) {
    if (str == this.orderDataField) {
      if (this.orderByDirection == 'desc') {
        this.orderByDirection = 'asc';
      } else {
        this.orderByDirection = 'desc';
      }
    } else {
      this.orderDataField = str;
    }
  }

  cancel() {
    if (this.router.url.includes('data-management')) {
      this.router.navigateByUrl('/data-management/' + this.predictor.accountId + '/facilities/' + this.predictor.facilityId + '/predictors/' + this.predictor.guid + '/predictor-data')
    } else {
      let selectedFacility: IdbFacility = this.accountWorkspaceStore.selectedFacility();
      this.router.navigateByUrl('/data-evaluation/facility/' + selectedFacility.guid + '/utility/predictors/predictor/' + this.predictor.guid)
    }
  }

  async updateEntries() {
    if (await this.saveEntries()) {
      this.cancel();
    }
  }

  canDeactivate(): Observable<boolean> {
    if (this.calculatingData || this.savingData) {
      return of(false);
    }
    const changes = this.getPredictorDataChanges();
    if (this.savedForNavigation || !(changes.add.length || changes.update.length || changes.delete.length)) {
      return of(true);
    }
    this.routerGuardService.setShowSave(true);
    this.routerGuardService.setShowModal(true);
    return this.routerGuardService.getModalAction().pipe(
      take(1),
      switchMap(action => {
        if (action === 'save') {
          return defer(() => this.saveEntries());
        }
        return of(action === 'discard');
      })
    );
  }

  async saveEntries(): Promise<boolean> {
    if (this.calculatingData || this.savingData) {
      return false;
    }
    this.savingData = true;
    this.loadingService.setLoadingMessage('Updating Entries...');
    this.loadingService.setLoadingStatus(true);
    try {
      const accountGuid = this.accountWorkspaceStore.account()?.guid;
      const changes = this.getPredictorDataChanges();
      await this.commandBoundary.execute(
        { entityKind: 'predictorData', changeKind: 'bulk', label: 'Update Predictor Entries' },
        () => this.predictorHandler.reconcilePredictorData(this.predictor.guid, changes, accountGuid)
      );
      this.savedForNavigation = true;
      this.toastNotificationService.showToast('Predictors Updated!', undefined, undefined, false, 'alert-success');
      return true;
    } catch {
      this.toastNotificationService.showToast('Unable to Update Predictor Entries.', 'Your changes have not been saved. Please try again.', undefined, false, 'alert-danger');
      return false;
    } finally {
      this.savingData = false;
      this.loadingService.setLoadingStatus(false);
    }
  }

  private getPredictorDataChanges(): PredictorDataBatchChanges {
    const changes: {
      add: IdbPredictorData[];
      update: IdbPredictorData[];
      delete: IdbPredictorData[];
    } = {
      add: [],
      update: [],
      delete: []
    };

    for (const predictorData of this.predictorData) {
      if (predictorData.added) {
        changes.add.push(this.toPredictorDataRecord(predictorData));
        continue;
      }
      if (predictorData.deleted) {
        changes.delete.push(this.toPredictorDataRecord(predictorData));
        continue;
      }
      if (predictorData.changeAmount) {
        const record = this.toPredictorDataRecord(predictorData, predictorData.updatedAmount);
        changes.update.push({ ...record, weatherDataChanged: false });
      }
    }

    return changes;
  }

  private toPredictorDataRecord(
    predictorData: CalculatedPredictorTableItem,
    amount = predictorData.amount
  ): IdbPredictorData {
    const { updatedAmount, changeAmount, deleted, added, ...record } = predictorData;
    return {
      ...record,
      amount
    };
  }

  async setEndDate(eventData: string) {
    //eventData format = yyyy-mm = 2022-06
    let yearMonth: Array<string> = eventData.split('-');
    //-1 on month
    this.endDate = new Date(Number(yearMonth[0]), Number(yearMonth[1]) - 1, 1);
    await this.updateDataDateChange();
  }

  async setStartDate(eventData: string) {
    //eventData format = yyyy-mm = 2022-06
    let yearMonth: Array<string> = eventData.split('-');
    //-1 on month
    this.startDate = new Date(Number(yearMonth[0]), Number(yearMonth[1]) - 1, 1);
    await this.updateDataDateChange();
  }

  async onStartMonthChange(month: number) {
    if (month != null) {
      const year = this.startDate?.getFullYear() ?? this.today.getFullYear();
      this.startDate = new Date(year, month, 1);
      await this.updateDataDateChange();
    }
  }

  async onStartYearChange(year: number) {
    if (year != null) {
      const month = this.startDate?.getMonth() ?? this.today.getMonth();
      this.startDate = new Date(year, month, 1);
      await this.updateDataDateChange();
    }
  }

  async onEndMonthChange(month: number) {
    if (month != null) {
      const year = this.endDate?.getFullYear() ?? this.today.getFullYear();
      this.endDate = new Date(year, month, 1);
      await this.updateDataDateChange();
    }
  }

  async onEndYearChange(year: number) {
    if (year != null) {
      const month = this.endDate?.getMonth() ?? this.today.getMonth();
      this.endDate = new Date(year, month, 1);
      await this.updateDataDateChange();
    }
  }

  openCheckForUpdatesModal() {
    this.displayUpdatesModal = true;
  }

  closeCheckForUpdatesModal() {
    this.displayUpdatesModal = false;
  }
}

export interface CalculatedPredictorTableItem extends IdbPredictorData {
  updatedAmount: number,
  changeAmount: number,
  deleted: boolean,
  added: boolean
}
