import { AccountWorkspaceQueryService } from '@data/account-workspace/account-workspace-query.service';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { Component, Input, OnInit, inject } from '@angular/core';
import * as _ from 'lodash';
import { NgbDateStruct } from '@ng-bootstrap/ng-bootstrap';
import { CalanderizationService, CalendarizationSummaryItem } from '@shared/helper-services/calanderization.service';
import { CalanderizedMeter, MonthlyData } from '@data/models/calanderization';
import { IdbFacility } from '@data/models/idbModels/facility';
import { IdbUtilityMeter } from '@data/models/idbModels/utilityMeter';
import { IdbUtilityMeterData } from '@data/models/idbModels/utilityMeterData';
import { getDateFromMeterData } from '@shared/dateHelperFunctions';
import { daysBetweenDates, getCurrentMonthsReadings } from '@domain/calculations/calanderization/calanderizationHelpers';
import { getIsEnergyMeter, getIsEnergyUnit } from '@shared/sharedHelperFunctions';
import { buildCalendarizationSummaries } from '@domain/calculations/calanderization/calendarizationExample';

@Component({
  selector: 'app-data-application-menu',
  templateUrl: './data-application-menu.component.html',
  styleUrls: ['./data-application-menu.component.css'],
  standalone: false
})
export class DataApplicationMenuComponent implements OnInit {
  private readonly accountWorkspaceQuery = inject(AccountWorkspaceQueryService);
  private readonly accountWorkspaceStore = inject(AccountWorkspaceStore);
  @Input()
  meter: IdbUtilityMeter;

  utilityMeterData: Array<IdbUtilityMeterData>;
  firstBillReadDate: Date;
  startDate: { year: number, month: number, day: number };
  secondBillReadDate: Date;
  thirdBillReadDate: Date;
  fourthBillReadDate: Date;
  monthlyData: Array<MonthlyData>;
  calanderizationSummary: Array<CalendarizationSummaryItem>;
  displayMonths: number = 4;
  hoverDataDate: Date;
  constructor(
    private calanderizationService: CalanderizationService
  ) { }

  ngOnInit(): void {
    let meterData: Array<IdbUtilityMeterData> = this.accountWorkspaceQuery.getMeterData(this.meter.guid);
    this.utilityMeterData = _.orderBy(meterData, (data: IdbUtilityMeterData) => { return getDateFromMeterData(data) }, 'asc');
    if (this.utilityMeterData.length > 2) {
      if (!this.meter.meterReadingDataApplication) {
        this.meter.meterReadingDataApplication = 'fullMonth';
      }
      this.firstBillReadDate = getDateFromMeterData(this.utilityMeterData[0]);
      this.secondBillReadDate = getDateFromMeterData(this.utilityMeterData[1]);
      this.thirdBillReadDate = getDateFromMeterData(this.utilityMeterData[2]);
      if (this.utilityMeterData.length > 3) {
        this.fourthBillReadDate = getDateFromMeterData(this.utilityMeterData[3]);
      } else {
        this.displayMonths = 3;
      }
      this.startDate = { year: this.firstBillReadDate.getFullYear(), month: this.firstBillReadDate.getMonth() + 1, day: this.firstBillReadDate.getDate() };
      this.calanderizeMeter();
    }
  }

  calanderizeMeter() {
    if (this.utilityMeterData.length > 2) {
      let selectedFacility: IdbFacility = this.accountWorkspaceStore.selectedFacility();
      let calanderizedData: Array<CalanderizedMeter> | undefined = selectedFacility
        ? this.calanderizationService.getReadyCalanderizedMetersByFacilityID(selectedFacility.guid)
        : undefined;
      const calanderizedMeter = calanderizedData?.find(item => item.meter.guid === this.meter.guid);
      if (!calanderizedMeter) {
        this.monthlyData = [];
        this.calanderizationSummary = [];
        return;
      }
      this.monthlyData = [...calanderizedMeter.monthlyData];
      if (this.meter.meterReadingDataApplication == 'backward') {
        this.monthlyData = this.monthlyData.slice(0, 2);
      } else {
        this.monthlyData = this.monthlyData.slice(0, 4);
      }
      this.calanderizationSummary = this.getCalendarizationSummary(this.meter, this.utilityMeterData);
    }
  }

  checkSameDate(firstDate: Date, secondDate: Date): boolean {
    return ((firstDate.getMonth() == secondDate.getMonth()) && (firstDate.getDate() == secondDate.getDate()))
  }

  checkSameMonth(firstDate: Date, secondDate: Date): boolean {
    return firstDate.getMonth() == secondDate.getMonth();
  }

  checkPreviousDate(firstDate: Date, secondDate: Date): boolean {
    return firstDate.getTime() > secondDate.getTime();
  }

  checkLaterDate(firstDate: Date, secondDate: Date): boolean {
    return firstDate.getTime() < secondDate.getTime();
  }

  getBackground(ngbDate: NgbDateStruct): string {
    let date: Date = new Date(ngbDate.year, ngbDate.month - 1, ngbDate.day);
    return this.getDateBackground(date)
  }

  getDateBackground(date: Date): string {
    let isSameDate: boolean = this.checkSameDate(this.firstBillReadDate, date);
    if (isSameDate) {
      return 'purple';
    } else {
      isSameDate = this.checkSameDate(this.secondBillReadDate, date);
      if (isSameDate) {
        return 'green';
      } else {
        isSameDate = this.checkSameDate(this.thirdBillReadDate, date);
        if (isSameDate) {
          return '#BA4A00';
        } else if (this.fourthBillReadDate) {
          isSameDate = this.checkSameDate(this.fourthBillReadDate, date);
          if (isSameDate) {
            return 'blue';
          }
        }
      }
    }

    if (this.meter.meterReadingDataApplication == 'fullMonth') {
      let isSameDate: boolean = this.checkSameMonth(this.firstBillReadDate, date);
      if (isSameDate) {
        return '#D2B4DE';
      } else {
        isSameDate = this.checkSameMonth(this.secondBillReadDate, date);
        if (isSameDate) {
          return 'lightgreen';
        } else {
          isSameDate = this.checkSameMonth(this.thirdBillReadDate, date);
          if (isSameDate) {
            return '#F0B27A';
          } else if (this.fourthBillReadDate) {
            isSameDate = this.checkSameMonth(this.fourthBillReadDate, date);
            if (isSameDate) {
              return 'lightblue';
            }
          }
        }
      }
    } else if (this.meter.meterReadingDataApplication == 'backward') {
      let isSameDate: boolean = this.checkPreviousDate(this.firstBillReadDate, date);
      if (isSameDate) {
        return 'lightgray';
      } else {
        isSameDate = this.checkPreviousDate(this.secondBillReadDate, date);
        if (isSameDate) {
          return 'lightgreen';
        } else {
          isSameDate = this.checkPreviousDate(this.thirdBillReadDate, date);
          if (isSameDate) {
            return '#F0B27A';
          } else if (this.fourthBillReadDate) {
            isSameDate = this.checkPreviousDate(this.fourthBillReadDate, date);
            if (isSameDate) {
              return 'lightblue';
            }
          }
        }
      }
    }
    return 'lightgray'
  }

  inspectDate(date: Date) {
    this.hoverDataDate = new Date(date);
  }

  isHoverDate(checkDate: Date): boolean {
    if (this.hoverDataDate) {
      return this.checkSameMonth(new Date(checkDate), this.hoverDataDate);
    } else {
      return false;
    }
  }

  getMonthClass(date: Date): string {
    let isSameDate: boolean = this.checkSameMonth(this.firstBillReadDate, date);
    if (isSameDate) {
      return 'month-one';
    } else {
      isSameDate = this.checkSameMonth(this.secondBillReadDate, date);
      if (isSameDate) {
        return 'month-two';
      } else {
        isSameDate = this.checkSameMonth(this.thirdBillReadDate, date);
        if (isSameDate) {
          return 'month-three';
        } else if (this.fourthBillReadDate) {
          isSameDate = this.checkSameMonth(this.fourthBillReadDate, date);
          if (isSameDate) {
            return 'month-four';
          }
        }
      }
    }
  }

  getTableCellClass(checkDate: Date, readDate: Date): Array<string> {
    let cellClass: Array<string> = [];
    let isHoverDate: boolean = this.isHoverDate(checkDate);
    if (isHoverDate) {
      cellClass.push('highlighted-date');
      let monthClass: string = this.getMonthClass(new Date(readDate));
      cellClass.push(monthClass);
    }
    return cellClass;
  }

  getBorder(ngbDate: NgbDateStruct): string {
    let date: Date = new Date(ngbDate.year, ngbDate.month - 1, ngbDate.day);
    if (this.hoverDataDate) {
      let isSameMonth: boolean = this.checkSameMonth(date, this.hoverDataDate);
      if (isSameMonth) {
        return 'solid 3px black'
      }
    }
    return '';
  }

  hoverDate(ngbDate: NgbDateStruct) {
    let date: Date = new Date(ngbDate.year, ngbDate.month - 1, ngbDate.day);
    this.inspectDate(date);
  }

  //CALANDERIZATION SUMMARIES USED BY CALANDERIZATION MODAL
  getCalendarizationSummary(meter: IdbUtilityMeter, meterData: Array<IdbUtilityMeterData>): Array<CalendarizationSummaryItem> {
    if (meter.meterReadingDataApplication == 'fullMonth' || !meter.meterReadingDataApplication) {
      //used as default
      return this.calanderizationSummaryFullMonth(meter, meterData);
    } else if (meter.meterReadingDataApplication == 'backward') {
      return this.calanderizationSummaryBackwards(meterData);
    }
  }

  calanderizationSummaryBackwards(meterData: Array<IdbUtilityMeterData>): Array<CalendarizationSummaryItem> {
    return buildCalendarizationSummaries(this.meter, meterData, 'backward', { maxMonths: 2 })
      .map(summary => ({ ...summary, monthReadingSummaries: [...summary.monthReadingSummaries] }));
  }

  calanderizationSummaryFullMonth(meter: IdbUtilityMeter, meterData: Array<IdbUtilityMeterData>): Array<CalendarizationSummaryItem> {
    let calanderizationSummary: Array<CalendarizationSummaryItem> = new Array();
    let orderedMeterData: Array<IdbUtilityMeterData> = _.orderBy(meterData, (data: IdbUtilityMeterData) => { return getDateFromMeterData(data) });
    if (orderedMeterData.length != 0) {
      let startDate: Date = getDateFromMeterData(orderedMeterData[0]);
      startDate.setMonth(startDate.getMonth() + 1);

      let endDate: Date = new Date(startDate.getFullYear(), startDate.getMonth() + 2);
      while (startDate < endDate) {
        let month: number = startDate.getMonth();
        let year: number = startDate.getFullYear();
        let monthReadingSummaries: Array<{
          readDate: Date,
          daysInBill: number,
          energyUsePerDay: number,
          daysApplied: number,
          totalEnergyFromBill: number
        }> = new Array();
        let currentMonthsReadings: Array<IdbUtilityMeterData> = getCurrentMonthsReadings(month, year, orderedMeterData);
        currentMonthsReadings.forEach(reading => {
          let totalMonthEnergyConsumption: number = 0;
          let totalMonthEnergyUse: number = 0;

          //energy use
          let isEnergyMeter: boolean = getIsEnergyMeter(meter.source);
          if (isEnergyMeter) {
            totalMonthEnergyUse = reading.totalEnergyUse;
          }
          //energy consumption (data input not as energy)
          let isEnergyUnit: boolean = getIsEnergyUnit(meter.startingUnit);
          if (!isEnergyUnit) {
            totalMonthEnergyConsumption = reading.totalVolume;
          } else {
            totalMonthEnergyConsumption = totalMonthEnergyUse;
          }
          let startOfMonth: Date = getDateFromMeterData(reading);
          startOfMonth.setDate(1);
          let nextMonth: Date = new Date(startOfMonth.getFullYear(), startOfMonth.getMonth() + 1, 1);
          let daysInMonth: number = daysBetweenDates(startOfMonth, nextMonth);
          monthReadingSummaries.push({
            readDate: getDateFromMeterData(reading),
            energyUsePerDay: totalMonthEnergyConsumption / daysInMonth,
            daysApplied: daysInMonth,
            totalEnergyFromBill: totalMonthEnergyConsumption,
            daysInBill: daysInMonth
          })

        })
        calanderizationSummary.push({
          calanderizedMonth: new Date(year, month),
          monthReadingSummaries: monthReadingSummaries,
          totalEnergyUse: _.sumBy(monthReadingSummaries, 'totalEnergyFromBill')
        });
        startDate.setMonth(startDate.getMonth() + 1);
      }
    }
    return calanderizationSummary;
  }

}
