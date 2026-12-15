import { AccountWorkspaceQueryService } from '@data/account-workspace/account-workspace-query.service';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { Injectable, inject } from '@angular/core';
import * as ExcelJS from 'exceljs';
import * as _ from 'lodash';
import { LoadingService } from 'src/app/core-components/loading/loading.service';
import { getIsEnergyUnit } from '@shared/sharedHelperFunctions';
import { AgreementType, AgreementTypes } from '@data/models/agreementType';
import { VehicleTypes } from '@shared/vehicle-data/vehicleType';
import { GlobalWarmingPotential, GlobalWarmingPotentials } from '@data/models/globalWarmingPotentials';
import { IdbAccount } from '@data/models/idbModels/account';
import { IdbFacility } from '@data/models/idbModels/facility';
import { IdbUtilityMeter, MeterCharge, MeterReadingDataApplication } from '@data/models/idbModels/utilityMeter';
import { IdbUtilityMeterData } from '@data/models/idbModels/utilityMeterData';
import { IdbUtilityMeterGroup } from '@data/models/idbModels/utilityMeterGroup';
import { IdbPredictor } from '@data/models/idbModels/predictor';
import { IdbPredictorData } from '@data/models/idbModels/predictorData';
import { checkSameMonthPredictorData } from '@shared/meter-date-helpers';
import { FirstNaicsList, NAICS, SecondNaicsList } from '@shared/form-data/naics-data';
import { ChargesTypes } from '@data/models/meter-charges-options';
import { getDateFromMeterData } from '@shared/dateHelperFunctions';
import { Countries, Country } from '@shared/form-data/countries';
import { States, State } from '@shared/form-data/states';

const TEMPLATE_URL = 'assets/csv_templates/VERIFI-Import-Data.xlsx';
const WORKBOOK_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

@Injectable({
  providedIn: 'root'
})
export class ExportToExcelTemplateV3Service {
  private readonly accountWorkspaceQuery = inject(AccountWorkspaceQueryService);
  private readonly accountWorkspaceStore = inject(AccountWorkspaceStore);

  exportBlob: Blob;
  exportFileName: string;

  constructor(
    private loadingService: LoadingService
  ) { }

  exportFacilityData(includeWeatherData: boolean, facilityId?: string) {
    let workbook = new ExcelJS.Workbook();
    var request = new XMLHttpRequest();
    request.open('GET', TEMPLATE_URL, true);
    request.responseType = 'blob';
    request.onload = () => {
      workbook.xlsx.load(request.response).then(async () => {
        await this.fillWorkbook(workbook, includeWeatherData, facilityId);
        workbook.calcProperties.fullCalcOnLoad = true;
        workbook.xlsx.writeBuffer().then(excelData => {
          this.exportBlob = new Blob([excelData], { type: WORKBOOK_MIME_TYPE });
          let date = new Date();
          let month: string = (date.getMonth() + 1).toString().padStart(2, '0');
          let day: string = date.getDate().toString().padStart(2, '0');
          let formatedDate: string = month + '-' + day + '-' + date.getFullYear();
          let account: IdbAccount = this.accountWorkspaceStore.account();
          let accountName: string = account.name;
          accountName = accountName.replaceAll(' ', '-');
          accountName = accountName.replaceAll('.', '_');
          this.exportFileName = accountName + "-" + formatedDate + ".xlsx";
          this.loadingService.isLoadingComplete.next(true);
        }).catch(error => {
          console.error('Error exporting to Excel:', error);
          this.loadingService.isLoadingComplete.next(true);
        });
      });
    };
    request.send();
  }

  async createExport(includeWeatherData: boolean, facilityId: string | undefined, signal: AbortSignal): Promise<{ blob: Blob; fileName: string }> {
    const store = this.accountWorkspaceStore;
    const snapshot = store.snapshot();
    const checkWorkspace = () => {
      signal.throwIfAborted();
      if (!store.isReady() || store.hasPending() || !snapshot || store.snapshot() !== snapshot) {
        throw new Error('Saved workspace data changed. Try exporting again.');
      }
    };
    checkWorkspace();
    const facility = snapshot.facilities.find(item => item.guid === facilityId && item.accountId === snapshot.account.guid);
    if (facilityId && !facility) throw new Error('This facility is no longer available.');

    const template = await new Promise<ArrayBuffer>((resolve, reject) => {
      const request = new XMLHttpRequest();
      const abort = () => request.abort();
      const unavailable = () => reject(new Error('The Excel template could not be loaded. Try again.'));
      request.open('GET', TEMPLATE_URL, true);
      request.responseType = 'arraybuffer';
      request.timeout = 30000;
      request.onload = () => (request.status === 0 || (request.status >= 200 && request.status < 300)) && request.response?.byteLength
        ? resolve(request.response) : unavailable();
      request.onerror = request.ontimeout = unavailable;
      request.onabort = () => reject(signal.reason);
      request.onloadend = () => signal.removeEventListener('abort', abort);
      signal.addEventListener('abort', abort, { once: true });
      request.send();
    });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(template);
    // The shared worksheet methods read live committed data. Check its identity before each sheet.
    await this.fillWorkbook(workbook, includeWeatherData, facilityId, checkWorkspace);
    workbook.calcProperties.fullCalcOnLoad = true;
    const bytes = await workbook.xlsx.writeBuffer();
    checkWorkspace();
    const date = new Date();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const name = (facility?.name ?? snapshot.account.name).replaceAll(' ', '-').replaceAll('.', '_');
    const fileName = `${name}-${month}-${day}-${date.getFullYear()}.xlsx`;
    return { blob: new Blob([bytes], { type: WORKBOOK_MIME_TYPE }), fileName };
  }

  triggerExportDownload() {
    if (this.exportBlob && this.exportFileName) {
      let a = document.createElement("a");
      let url = window.URL.createObjectURL(this.exportBlob);
      a.href = url;
      a.download = this.exportFileName;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      this.exportBlob = null;
      this.exportFileName = null;
    }
  }

  setExportFacilityDataMessages() {
    this.loadingService.addLoadingMessage('Exporting to .xlsx template');
    this.loadingService.addLoadingMessage('Adding Facility Details');
    this.loadingService.addLoadingMessage('Adding Electricity Meters');
    this.loadingService.addLoadingMessage('Adding Electricity Data');
    this.loadingService.addLoadingMessage('Adding Stationary Meters');
    this.loadingService.addLoadingMessage('Adding Stationary Data');
    this.loadingService.addLoadingMessage('Adding Mobile Meters');
    this.loadingService.addLoadingMessage('Adding Mobile Data');
    this.loadingService.addLoadingMessage('Adding Other Energy Meters');
    this.loadingService.addLoadingMessage('Adding Other Energy Data');
    this.loadingService.addLoadingMessage('Adding Other Emissions Meters');
    this.loadingService.addLoadingMessage('Adding Other Emissions Data');
    this.loadingService.addLoadingMessage('Adding Water Meters');
    this.loadingService.addLoadingMessage('Adding Water Data');
    this.loadingService.addLoadingMessage('Adding Predictors');
    this.loadingService.addLoadingMessage('Adding Predictor Data');
    this.loadingService.addLoadingMessage('Finishing up');
  }

  async fillWorkbook(workbook: ExcelJS.Workbook, includeWeatherData: boolean, facilityId?: string,
    beforeStep = (index: number) => this.loadingService.setCurrentLoadingIndex(index)): Promise<ExcelJS.Workbook> {
    beforeStep(1);
    this.setFacilityWorksheet(workbook, facilityId);
    await new Promise(resolve => setTimeout(resolve, 0));

    beforeStep(2);
    this.setElectricityMetersWorksheet(workbook, facilityId);
    await new Promise(resolve => setTimeout(resolve, 0));

    beforeStep(3);
    this.setElectricityDataWorksheet(workbook, facilityId);
    await new Promise(resolve => setTimeout(resolve, 0));

    beforeStep(4);
    this.setStationaryMetersWorksheet(workbook, facilityId);
    await new Promise(resolve => setTimeout(resolve, 0));

    beforeStep(5);
    this.setStationaryDataWorksheet(workbook, facilityId);
    await new Promise(resolve => setTimeout(resolve, 0));

    beforeStep(6);
    this.setMobileMetersWorksheet(workbook, facilityId);
    await new Promise(resolve => setTimeout(resolve, 0));

    beforeStep(7);
    this.setMobileDataWorksheet(workbook, facilityId);
    await new Promise(resolve => setTimeout(resolve, 0));

    beforeStep(8);
    this.setOtherEnergyMetersWorksheet(workbook, facilityId);
    await new Promise(resolve => setTimeout(resolve, 0));

    beforeStep(9);
    this.setOtherEnergyDataWorksheet(workbook, facilityId);
    await new Promise(resolve => setTimeout(resolve, 0));

    beforeStep(10);
    this.setOtherEmissionsWorksheet(workbook, facilityId);
    await new Promise(resolve => setTimeout(resolve, 0));

    beforeStep(11);
    this.setOtherEmissionsDataWorksheet(workbook, facilityId);
    await new Promise(resolve => setTimeout(resolve, 0));

    beforeStep(12);
    this.setWaterMetersWorksheet(workbook, facilityId);
    await new Promise(resolve => setTimeout(resolve, 0));

    beforeStep(13);
    this.setWaterDataWorksheet(workbook, facilityId);
    await new Promise(resolve => setTimeout(resolve, 0));

    beforeStep(14);
    this.setPredictorsWorksheet(workbook, includeWeatherData, facilityId);
    await new Promise(resolve => setTimeout(resolve, 0));

    beforeStep(15);
    this.setPredictorDataWorksheet(workbook, includeWeatherData, facilityId);
    await new Promise(resolve => setTimeout(resolve, 0));

    beforeStep(16);

    return workbook;
  }

  //===== Facility Worksheet =====//
  setFacilityWorksheet(workbook: ExcelJS.Workbook, facilityId?: string): ExcelJS.Worksheet {
    let worksheet: ExcelJS.Worksheet = workbook.getWorksheet('Facilities');
    let accountFacilities: Array<IdbFacility> = [...this.accountWorkspaceStore.facilities()];
    if (facilityId) {
      accountFacilities = accountFacilities.filter(facility => { return facility.guid == facilityId });
    }
    let index: number = 3;
    accountFacilities.forEach(facility => {
      //A: Facility Name
      worksheet.getCell('A' + index).value = facility.name;
      //B: Address
      worksheet.getCell('B' + index).value = facility.address;
      //C: Country
      worksheet.getCell('C' + index).value = this.getCountry(facility);
      //D: State
      worksheet.getCell('D' + index).value = this.getState(facility);
      //E: City
      worksheet.getCell('E' + index).value = facility.city;
      //F: Zip
      worksheet.getCell('F' + index).value = facility.zip;
      //G: NAICS Code 2 Digit
      let firstNaics: NAICS = FirstNaicsList.find(listNaics => {
        return listNaics.code == facility.naics1;
      });
      if (firstNaics) {
        worksheet.getCell('G' + index).value = firstNaics.matchNum + ' - ' + firstNaics.industryType;
      }
      //H: NAICS Code 3 Digit
      let secondNaics = SecondNaicsList.find(listNaics => {
        return listNaics.code == facility.naics2;
      });
      if (secondNaics) {
        worksheet.getCell('H' + index).value = secondNaics.matchNum + ' - ' + secondNaics.industryType;
      }
      //I: Contact Name
      worksheet.getCell('I' + index).value = facility.contactName;
      //J: Contact Phone
      worksheet.getCell('J' + index).value = facility.contactPhone;
      //K: Contact Email
      worksheet.getCell('K' + index).value = facility.contactEmail;
      index++;
    })
    return worksheet;
  }

  getCountry(facility: IdbFacility): string {
    if (facility.country) {
      let countryClean: string = facility.country.toString().trim().toLocaleLowerCase();
      let country: Country = Countries.find(countryOption => {
        return countryOption.code.toLocaleLowerCase() == countryClean
          || countryOption.code3.toLocaleLowerCase() == countryClean
          || countryOption.name.toLocaleLowerCase() == countryClean;
      });
      if (country) {
        return country.name;
      }
      return facility.country;
    } else if (facility.state) {
      return 'United States of America (the)';
    };
    return;
  }

  getState(facility: IdbFacility): string {
    if (facility.state) {
      let stateClean: string = facility.state.toString().trim().toLocaleLowerCase();
      let state: State = States.find(stateOption => {
        return stateOption.abbreviation.toLocaleLowerCase() == stateClean
          || stateOption.name.toLocaleLowerCase() == stateClean;
      });
      if (state) {
        return state.name;
      }
      return facility.state;
    }
    return;
  }

  //===== Electricity Meters =====//
  setElectricityMetersWorksheet(workbook: ExcelJS.Workbook, facilityId?: string): ExcelJS.Worksheet {
    let worksheet: ExcelJS.Worksheet = workbook.getWorksheet('Electricity Meters');
    let facilityMeters: Array<IdbUtilityMeter> = this.accountWorkspaceQuery.getMetersForExport();
    if (facilityId) {
      facilityMeters = facilityMeters.filter(meter => { return meter.facilityId == facilityId });
    }
    let accountFacilities: Array<IdbFacility> = [...this.accountWorkspaceStore.facilities()];
    let electricityMeters: Array<IdbUtilityMeter> = facilityMeters.filter(meter => { return meter.source == 'Electricity' });
    let index: number = 3;
    electricityMeters.forEach(meter => {
      let facilityName: string = accountFacilities.find(facility => { return facility.guid == meter.facilityId }).name;
      //A: Facility name
      worksheet.getCell('A' + index).value = facilityName;
      //B: Metter Number (unique)
      worksheet.getCell('B' + index).value = meter.meterNumber;
      //C: Meter Name
      worksheet.getCell('C' + index).value = meter.name;
      //D: Meter Group
      worksheet.getCell('D' + index).value = this.getGroupName(meter.groupId);
      //E: Calendarize Readings?
      worksheet.getCell('E' + index).value = this.getCalanderizeDataOption(meter.meterReadingDataApplication);
      //F: Unit (USAGE)
      worksheet.getCell('F' + index).value = meter.startingUnit;
      //G: Unit (DEMAND)
      worksheet.getCell('G' + index).value = meter.demandUnit;
      //H: Site to source
      worksheet.getCell('H' + index).value = meter.siteToSource;
      //I: Agreement Type
      let selectedType: AgreementType = AgreementTypes.find(type => { return meter.agreementType == type.value });
      if (selectedType) {
        worksheet.getCell('I' + index).value = selectedType.typeLabel;
      }
      //J: Retain RECs?
      worksheet.getCell('J' + index).value = meter.retainRECs ? 'Yes' : 'No';
      //K: Account #
      worksheet.getCell('K' + index).value = meter.accountNumber;
      //L: Supplier
      worksheet.getCell('L' + index).value = meter.supplier;
      //M: Location
      worksheet.getCell('M' + index).value = meter.location;
      //N: Notes
      worksheet.getCell('N' + index).value = meter.notes;
      //Charges
      this.addChargesToWorksheet(worksheet, 'O', index, meter);
      index++;
    });
    return worksheet;
  }

  setElectricityDataWorksheet(workbook: ExcelJS.Workbook, facilityId?: string): ExcelJS.Worksheet {
    let worksheet: ExcelJS.Worksheet = workbook.getWorksheet('Electricity');
    let facilityMeters: Array<IdbUtilityMeter> = this.accountWorkspaceQuery.getMetersForExport();
    if (facilityId) {
      facilityMeters = facilityMeters.filter(meter => { return meter.facilityId == facilityId });
    }
    let electricityMeters: Array<IdbUtilityMeter> = facilityMeters.filter(meter => { return meter.source == 'Electricity' });
    let index: number = 3;
    electricityMeters.forEach(meter => {
      let meterData: Array<IdbUtilityMeterData> = this.accountWorkspaceQuery.getMeterData(meter.guid);
      meterData = _.orderBy(meterData, (meterData: IdbUtilityMeterData) => { return getDateFromMeterData(meterData) });
      meterData.forEach(dataReading => {
        //A: Meter Number
        worksheet.getCell('A' + index).value = meter.meterNumber;
        //B: Read Date
        worksheet.getCell('B' + index).value = this.getFormatedDate(dataReading);
        //C: Total Consumption
        worksheet.getCell('C' + index).value = dataReading.totalEnergyUse;
        //D: Total Real Demand
        worksheet.getCell('D' + index).value = dataReading.totalRealDemand;
        //E: Power Factor
        worksheet.getCell('E' + index).value = dataReading.powerFactor;
        //F: Total Cost
        worksheet.getCell('F' + index).value = dataReading.totalCost;
        //add charges
        this.addChargeReadingsToWorksheet(worksheet, 'G', index, meter, dataReading);
        index++;
      })
    })
    return worksheet;
  }

  //===== Stationary Meters =====//
  setStationaryMetersWorksheet(workbook: ExcelJS.Workbook, facilityId?: string): ExcelJS.Worksheet {
    let worksheet: ExcelJS.Worksheet = workbook.getWorksheet('Stationary Fuel Meters');
    let facilityMeters: Array<IdbUtilityMeter> = this.accountWorkspaceQuery.getMetersForExport();
    if (facilityId) {
      facilityMeters = facilityMeters.filter(meter => { return meter.facilityId == facilityId });
    }
    let stationaryMeters: Array<IdbUtilityMeter> = facilityMeters.filter(meter => { return meter.source == 'Natural Gas' || (meter.source == 'Other Fuels' && meter.scope != 2) });
    let accountFacilities: Array<IdbFacility> = [...this.accountWorkspaceStore.facilities()];
    let index: number = 3;
    stationaryMeters.forEach(meter => {
      let facilityName: string = accountFacilities.find(facility => { return facility.guid == meter.facilityId }).name;
      //A: Facility name
      worksheet.getCell('A' + index).value = facilityName;
      //B: Metter Number (unique)
      worksheet.getCell('B' + index).value = meter.meterNumber;
      //C: Meter Name
      worksheet.getCell('C' + index).value = meter.name;
      //D: Meter Group
      worksheet.getCell('D' + index).value = this.getGroupName(meter.groupId);
      //E: Calendarize Readings?
      worksheet.getCell('E' + index).value = this.getCalanderizeDataOption(meter.meterReadingDataApplication);
      //F: Phase
      worksheet.getCell('F' + index).value = meter.phase;
      //G: Fuel
      if (meter.source == 'Natural Gas') {
        worksheet.getCell('G' + index).value = 'Natural Gas';
      } else {
        worksheet.getCell('G' + index).value = meter.fuel;
      }
      //H: collection unit
      worksheet.getCell('H' + index).value = meter.startingUnit;
      //I: site to source
      worksheet.getCell('I' + index).value = meter.siteToSource;
      //J: energy factor
      worksheet.getCell('J' + index).value = meter.heatCapacity;
      //K: energy unit
      worksheet.getCell('K' + index).value = meter.energyUnit;
      //L: account number
      worksheet.getCell('L' + index).value = meter.accountNumber;
      //M: Supplier
      worksheet.getCell('M' + index).value = meter.supplier;
      //N: Location
      worksheet.getCell('N' + index).value = meter.location;
      //O: Notes
      worksheet.getCell('O' + index).value = meter.notes;
      //Charges
      this.addChargesToWorksheet(worksheet, 'P', index, meter);
      index++;
    });
    return worksheet;
  }

  setStationaryDataWorksheet(workbook: ExcelJS.Workbook, facilityId?: string): ExcelJS.Worksheet {
    let worksheet: ExcelJS.Worksheet = workbook.getWorksheet('Stationary Fuel');
    let facilityMeters: Array<IdbUtilityMeter> = this.accountWorkspaceQuery.getMetersForExport();
    if (facilityId) {
      facilityMeters = facilityMeters.filter(meter => { return meter.facilityId == facilityId });
    }
    let electricityMeters: Array<IdbUtilityMeter> = facilityMeters.filter(meter => { return meter.source == 'Natural Gas' || (meter.source == 'Other Fuels' && meter.scope != 2) });
    let index: number = 3;
    electricityMeters.forEach(meter => {
      let meterData: Array<IdbUtilityMeterData> = this.accountWorkspaceQuery.getMeterData(meter.guid);
      meterData = _.orderBy(meterData, (meterData: IdbUtilityMeterData) => { return getDateFromMeterData(meterData) });
      meterData.forEach(dataReading => {
        //A: Meter Number
        worksheet.getCell('A' + index).value = meter.meterNumber;
        //B: Read Date
        worksheet.getCell('B' + index).value = this.getFormatedDate(dataReading);
        //C: Total Consumption
        if (getIsEnergyUnit(meter.startingUnit)) {
          worksheet.getCell('C' + index).value = dataReading.totalEnergyUse;
        } else {
          worksheet.getCell('C' + index).value = dataReading.totalVolume;
        }
        //D: Total Cost
        worksheet.getCell('D' + index).value = dataReading.totalCost;
        //E: Higher Heating Value
        worksheet.getCell('E' + index).value = dataReading.heatCapacity;
        //add charges
        this.addChargeReadingsToWorksheet(worksheet, 'F', index, meter, dataReading);
        index++;
      })
    })
    return worksheet;
  }

  //===== Mobile Meters =====//
  setMobileMetersWorksheet(workbook: ExcelJS.Workbook, facilityId?: string): ExcelJS.Worksheet {
    let worksheet: ExcelJS.Worksheet = workbook.getWorksheet('Mobile Fuel Meters');
    let facilityMeters: Array<IdbUtilityMeter> = this.accountWorkspaceQuery.getMetersForExport();
    if (facilityId) {
      facilityMeters = facilityMeters.filter(meter => { return meter.facilityId == facilityId });
    }
    let mobileMeters: Array<IdbUtilityMeter> = facilityMeters.filter(meter => { return meter.source == 'Other Fuels' && meter.scope == 2 });
    if (mobileMeters.length == 0) {
      return worksheet;
    }
    worksheet.state = 'visible';

    let accountFacilities: Array<IdbFacility> = [...this.accountWorkspaceStore.facilities()];
    let index: number = 3;
    mobileMeters.forEach(meter => {
      let facilityName: string = accountFacilities.find(facility => { return facility.guid == meter.facilityId }).name;
      //A: Facility name
      worksheet.getCell('A' + index).value = facilityName;
      //B: Metter Number (unique)
      worksheet.getCell('B' + index).value = meter.meterNumber;
      //C: Meter Name
      worksheet.getCell('C' + index).value = meter.name;
      //D: Meter Group
      worksheet.getCell('D' + index).value = this.getGroupName(meter.groupId);
      //E: Calendarize Readings?
      worksheet.getCell('E' + index).value = this.getCalanderizeDataOption(meter.meterReadingDataApplication);
      //F: Vehicle Type
      worksheet.getCell('F' + index).value = this.getVehicleType(meter);
      //G: Fuel
      worksheet.getCell('G' + index).value = meter.vehicleFuel;
      //H: collection unit
      worksheet.getCell('H' + index).value = meter.vehicleCollectionUnit;
      //I: unit distance
      worksheet.getCell('I' + index).value = meter.vehicleDistanceUnit;
      //J: fuel efficiency
      worksheet.getCell('J' + index).value = meter.vehicleFuelEfficiency;
      //K: vehicle collection type
      worksheet.getCell('K' + index).value = meter.vehicleCollectionType == 1 ? 'Fuel' : 'Mileage';
      //L: site to source
      worksheet.getCell('L' + index).value = meter.siteToSource;
      //M: include with energy
      worksheet.getCell('M' + index).value = meter.includeInEnergy ? 'Yes' : 'No';
      //N: account #
      worksheet.getCell('N' + index).value = meter.accountNumber;
      //O: supplier
      worksheet.getCell('O' + index).value = meter.supplier;
      //P: Location
      worksheet.getCell('P' + index).value = meter.location;
      //Q: Notes
      worksheet.getCell('Q' + index).value = meter.notes;
      //Charges
      this.addChargesToWorksheet(worksheet, 'R', index, meter);
      index++;
    });
    return worksheet;
  }

  setMobileDataWorksheet(workbook: ExcelJS.Workbook, facilityId?: string): ExcelJS.Worksheet {
    let worksheet: ExcelJS.Worksheet = workbook.getWorksheet('Mobile Fuel');
    let facilityMeters: Array<IdbUtilityMeter> = this.accountWorkspaceQuery.getMetersForExport();
    if (facilityId) {
      facilityMeters = facilityMeters.filter(meter => { return meter.facilityId == facilityId });
    }
    let mobileMeters: Array<IdbUtilityMeter> = facilityMeters.filter(meter => { return meter.source == 'Other Fuels' && meter.scope == 2 });
    if (mobileMeters.length == 0) {
      return worksheet;
    }
    worksheet.state = 'visible';
    let index: number = 3;
    mobileMeters.forEach(meter => {
      let meterData: Array<IdbUtilityMeterData> = this.accountWorkspaceQuery.getMeterData(meter.guid);
      meterData = _.orderBy(meterData, (meterData: IdbUtilityMeterData) => { return getDateFromMeterData(meterData) });
      meterData.forEach(dataReading => {
        //A: Meter Number
        worksheet.getCell('A' + index).value = meter.meterNumber;
        //B: Read Date
        worksheet.getCell('B' + index).value = this.getFormatedDate(dataReading);
        //C: Total Consumption
        worksheet.getCell('C' + index).value = dataReading.totalVolume;
        //D: Higher Heating Value
        worksheet.getCell('D' + index).value = dataReading.vehicleFuelEfficiency;
        //E: Total Cost
        worksheet.getCell('F' + index).value = dataReading.totalCost;
        //add charges
        this.addChargeReadingsToWorksheet(worksheet, 'G', index, meter, dataReading);
        index++;
      })
    })
    return worksheet;
  }

  getVehicleType(meter: IdbUtilityMeter): string {
    if (meter.vehicleCategory == 1) {
      return "Material Transport Onsite";
    }
    let vehicleType = VehicleTypes.find(vType => {
      return vType.value == meter.vehicleType
    });
    if (vehicleType) {
      if (meter.vehicleCategory == 2) {
        if (vehicleType.label == 'Passenger Cars') {
          return 'On-Road Vehicle, Passenger Cars';
        } else if (vehicleType.label == "Light-Duty Trucks (Vans, Pickups, SUV's)") {
          return 'On-Road Vehicle, Light-Duty Trucks';
        } else if (vehicleType.label == 'Bus') {
          return 'On-Road Vehicle, Bus';
        } else if (vehicleType.label == 'Heavy-Duty Vehicles') {
          return 'On-Road Vehicle, Heavy-Duty Trucks';
        } else if (vehicleType.label == 'Motorcycles') {
          return 'On-Road Vehicle, Motorcycles';
        }
      } else if (meter.vehicleCategory == 3) {
        if (vehicleType.label == 'Agricultural Equipment & Trucks') {
          return 'Off-Road Vehicle, Ag. Equipment & Trucks';
        } else if (vehicleType.label == "Construction/Mining Equipment & Trucks") {
          return 'Off-Road Vehicle, Construction/Mine Equipment & Trucks';
        } else if (vehicleType.label == "Construction/Mining Equipment & Trucks") {
          return 'Off-Road Vehicle, Construction/Mine Equipment & Trucks';
        }
      } else if (meter.vehicleCategory == 4) {
        if (vehicleType.label == 'Aircraft') {
          return 'Non-Road Vehicle, Aircraft';
        } else if (vehicleType.label == "Rail") {
          return 'Non-Road Vehicle, Rail';
        } else if (vehicleType.label == "Water Transport") {
          return ' Non-Road Vehicle, Water Transport';
        }
      }
    }
    return;
  }

  //===== Other Energy Meters =====//
  setOtherEnergyMetersWorksheet(workbook: ExcelJS.Workbook, facilityId?: string): ExcelJS.Worksheet {
    let worksheet: ExcelJS.Worksheet = workbook.getWorksheet('Other Energy Meters');
    let facilityMeters: Array<IdbUtilityMeter> = this.accountWorkspaceQuery.getMetersForExport();
    if (facilityId) {
      facilityMeters = facilityMeters.filter(meter => { return meter.facilityId == facilityId });
    }
    let otherEnergyMeters: Array<IdbUtilityMeter> = facilityMeters.filter(meter => { return meter.source == 'Other Energy' });
    if (otherEnergyMeters.length == 0) {
      return worksheet;
    }
    worksheet.state = 'visible';

    let accountFacilities: Array<IdbFacility> = [...this.accountWorkspaceStore.facilities()];
    let index: number = 3;
    otherEnergyMeters.forEach(meter => {
      let facilityName: string = accountFacilities.find(facility => { return facility.guid == meter.facilityId }).name;
      //A: Facility name
      worksheet.getCell('A' + index).value = facilityName;
      //B: Metter Number (unique)
      worksheet.getCell('B' + index).value = meter.meterNumber;
      //C: Meter Name
      worksheet.getCell('C' + index).value = meter.name;
      //D: Meter Group
      worksheet.getCell('D' + index).value = this.getGroupName(meter.groupId);
      //E: Calendarize Readings?
      worksheet.getCell('E' + index).value = this.getCalanderizeDataOption(meter.meterReadingDataApplication);
      //F: Type
      worksheet.getCell('F' + index).value = meter.fuel;
      //G: Unit collection
      worksheet.getCell('G' + index).value = meter.startingUnit;
      //H: site to source
      worksheet.getCell('H' + index).value = meter.siteToSource;
      //I: energy factor
      worksheet.getCell('I' + index).value = meter.heatCapacity;
      //J: energy unit
      worksheet.getCell('J' + index).value = meter.energyUnit;
      //K: account #
      worksheet.getCell('K' + index).value = meter.accountNumber;
      //L: supplier
      worksheet.getCell('L' + index).value = meter.supplier;
      //M: Location
      worksheet.getCell('M' + index).value = meter.location;
      //N: Notes
      worksheet.getCell('N' + index).value = meter.notes;
      //Charges
      this.addChargesToWorksheet(worksheet, 'O', index, meter);
      index++;
    });
    return worksheet;
  }

  setOtherEnergyDataWorksheet(workbook: ExcelJS.Workbook, facilityId?: string): ExcelJS.Worksheet {
    let worksheet: ExcelJS.Worksheet = workbook.getWorksheet('Other Energy');
    let facilityMeters: Array<IdbUtilityMeter> = this.accountWorkspaceQuery.getMetersForExport();
    if (facilityId) {
      facilityMeters = facilityMeters.filter(meter => { return meter.facilityId == facilityId });
    }
    let otherEnergyMeters: Array<IdbUtilityMeter> = facilityMeters.filter(meter => { return meter.source == 'Other Energy' });
    if (otherEnergyMeters.length == 0) {
      return worksheet;
    }
    worksheet.state = 'visible';
    let index: number = 3;
    otherEnergyMeters.forEach(meter => {
      let meterData: Array<IdbUtilityMeterData> = this.accountWorkspaceQuery.getMeterData(meter.guid);
      meterData = _.orderBy(meterData, (meterData: IdbUtilityMeterData) => { return getDateFromMeterData(meterData) });
      meterData.forEach(dataReading => {
        //A: Meter Number
        worksheet.getCell('A' + index).value = meter.meterNumber;
        //B: Read Date
        worksheet.getCell('B' + index).value = this.getFormatedDate(dataReading);
        //C: Total Consumption
        worksheet.getCell('C' + index).value = dataReading.totalVolume;
        //D: Energy factor
        worksheet.getCell('D' + index).value = dataReading.heatCapacity;
        //E: Total Cost
        worksheet.getCell('E' + index).value = dataReading.totalCost;
        //add charges
        this.addChargeReadingsToWorksheet(worksheet, 'F', index, meter, dataReading);
        index++;
      })
    })
    return worksheet;
  }

  //===== Other Emissions Meters =====//
  setOtherEmissionsWorksheet(workbook: ExcelJS.Workbook, facilityId?: string): ExcelJS.Worksheet {
    let worksheet: ExcelJS.Worksheet = workbook.getWorksheet('Other Emission Meters');
    let facilityMeters: Array<IdbUtilityMeter> = this.accountWorkspaceQuery.getMetersForExport();
    if (facilityId) {
      facilityMeters = facilityMeters.filter(meter => { return meter.facilityId == facilityId });
    }
    let otherMeters: Array<IdbUtilityMeter> = facilityMeters.filter(meter => { return meter.source == 'Other' });
    if (otherMeters.length == 0) {
      return worksheet;
    }
    worksheet.state = 'visible';
    let accountFacilities: Array<IdbFacility> = [...this.accountWorkspaceStore.facilities()];
    let index: number = 3;
    otherMeters.forEach(meter => {
      let facilityName: string = accountFacilities.find(facility => { return facility.guid == meter.facilityId }).name;
      //A: Facility name
      worksheet.getCell('A' + index).value = facilityName;
      //B: Metter Number (unique)
      worksheet.getCell('B' + index).value = meter.meterNumber;
      //C: Meter Name
      worksheet.getCell('C' + index).value = meter.name;
      //D: Meter Group
      worksheet.getCell('D' + index).value = this.getGroupName(meter.groupId);
      //E: Calendarize Readings?
      worksheet.getCell('E' + index).value = this.getCalanderizeDataOption(meter.meterReadingDataApplication);
      //F: Type
      if (meter.scope == 5) {
        worksheet.getCell('F' + index).value = 'Scope 1: Fugitive';
      } else if (meter.scope == 6) {
        worksheet.getCell('F' + index).value = 'Scope 1: Process';
      } else {
        worksheet.getCell('F' + index).value = 'Other';
      }
      //G: greenhoue gas
      let gwpOption: GlobalWarmingPotential = GlobalWarmingPotentials.find(gwpOption => {
        return gwpOption.value == meter.globalWarmingPotentialOption;
      });
      worksheet.getCell('G' + index).value = gwpOption?.label;
      //H: Unit collection
      worksheet.getCell('H' + index).value = meter.startingUnit;
      //I: Location
      worksheet.getCell('I' + index).value = meter.location;
      //J: Notes
      worksheet.getCell('J' + index).value = meter.notes;
      //Charges
      this.addChargesToWorksheet(worksheet, 'K', index, meter);
      index++;
    });
    return worksheet;
  }

  setOtherEmissionsDataWorksheet(workbook: ExcelJS.Workbook, facilityId?: string): ExcelJS.Worksheet {
    let worksheet: ExcelJS.Worksheet = workbook.getWorksheet('Other Emissions');
    let facilityMeters: Array<IdbUtilityMeter> = this.accountWorkspaceQuery.getMetersForExport();
    if (facilityId) {
      facilityMeters = facilityMeters.filter(meter => { return meter.facilityId == facilityId });
    }
    let otherMeters: Array<IdbUtilityMeter> = facilityMeters.filter(meter => { return meter.source == 'Other' });
    if (otherMeters.length == 0) {
      return worksheet;
    }
    worksheet.state = 'visible';
    let index: number = 3;
    otherMeters.forEach(meter => {
      let meterData: Array<IdbUtilityMeterData> = this.accountWorkspaceQuery.getMeterData(meter.guid);
      meterData = _.orderBy(meterData, (meterData: IdbUtilityMeterData) => { return getDateFromMeterData(meterData) });
      meterData.forEach(dataReading => {
        //A: Meter Number
        worksheet.getCell('A' + index).value = meter.meterNumber;
        //B: Read Date
        worksheet.getCell('B' + index).value = this.getFormatedDate(dataReading);
        //C: Total Consumption
        worksheet.getCell('C' + index).value = dataReading.totalVolume;
        //D: Total Cost
        worksheet.getCell('D' + index).value = dataReading.totalCost;
        //add charges
        this.addChargeReadingsToWorksheet(worksheet, 'E', index, meter, dataReading);
        index++;
      })
    })
    return worksheet;
  }


  //===== Water Meters =====//
  setWaterMetersWorksheet(workbook: ExcelJS.Workbook, facilityId?: string): ExcelJS.Worksheet {
    let worksheet: ExcelJS.Worksheet = workbook.getWorksheet('Water Meters');
    let facilityMeters: Array<IdbUtilityMeter> = this.accountWorkspaceQuery.getMetersForExport();
    if (facilityId) {
      facilityMeters = facilityMeters.filter(meter => { return meter.facilityId == facilityId });
    }
    let waterMeters: Array<IdbUtilityMeter> = facilityMeters.filter(meter => { return meter.source == 'Water Intake' || meter.source == 'Water Discharge' });
    if (waterMeters.length == 0) {
      return worksheet;
    }
    worksheet.state = 'visible';
    let accountFacilities: Array<IdbFacility> = [...this.accountWorkspaceStore.facilities()];
    let index: number = 3;
    waterMeters.forEach(meter => {
      let facilityName: string = accountFacilities.find(facility => { return facility.guid == meter.facilityId }).name;
      //A: Facility name
      worksheet.getCell('A' + index).value = facilityName;
      //B: Metter Number (unique)
      worksheet.getCell('B' + index).value = meter.meterNumber;
      //C: Meter Name
      worksheet.getCell('C' + index).value = meter.name;
      //D: Meter Group
      worksheet.getCell('D' + index).value = this.getGroupName(meter.groupId);
      //E: Calendarize Readings?
      worksheet.getCell('E' + index).value = this.getCalanderizeDataOption(meter.meterReadingDataApplication);

      if (meter.source == 'Water Discharge') {
        //F: Flow Type
        worksheet.getCell('F' + index).value = 'Discharge'
        //G: Type
        worksheet.getCell('G' + index).value = meter.waterDischargeType;
      } else {
        //F: Flow Type
        worksheet.getCell('F' + index).value = 'Intake'
        //G: Type
        worksheet.getCell('G' + index).value = meter.waterIntakeType;
      }

      //H: Unit collection
      worksheet.getCell('H' + index).value = meter.startingUnit;
      //I: account #
      worksheet.getCell('I' + index).value = meter.accountNumber;
      //J: supplier
      worksheet.getCell('J' + index).value = meter.supplier;
      //K: Location
      worksheet.getCell('K' + index).value = meter.location;
      //L: Notes
      worksheet.getCell('L' + index).value = meter.notes;
      //Charges
      this.addChargesToWorksheet(worksheet, 'M', index, meter);
      index++;
    });
    return worksheet;
  }

  setWaterDataWorksheet(workbook: ExcelJS.Workbook, facilityId?: string): ExcelJS.Worksheet {
    let worksheet: ExcelJS.Worksheet = workbook.getWorksheet('Water');
    let facilityMeters: Array<IdbUtilityMeter> = this.accountWorkspaceQuery.getMetersForExport();
    if (facilityId) {
      facilityMeters = facilityMeters.filter(meter => { return meter.facilityId == facilityId });
    }
    let waterMeters: Array<IdbUtilityMeter> = facilityMeters.filter(meter => { return meter.source == 'Water Intake' || meter.source == 'Water Discharge' });
    if (waterMeters.length == 0) {
      return worksheet;
    }
    worksheet.state = 'visible';
    let index: number = 3;
    waterMeters.forEach(meter => {
      let meterData: Array<IdbUtilityMeterData> = this.accountWorkspaceQuery.getMeterData(meter.guid);
      meterData = _.orderBy(meterData, (meterData: IdbUtilityMeterData) => { return getDateFromMeterData(meterData) });
      meterData.forEach(dataReading => {
        //A: Meter Number
        worksheet.getCell('A' + index).value = meter.meterNumber;
        //B: Read Date
        worksheet.getCell('B' + index).value = this.getFormatedDate(dataReading);
        //C: Total Consumption
        worksheet.getCell('C' + index).value = dataReading.totalVolume;
        //D: Total Cost
        worksheet.getCell('D' + index).value = dataReading.totalCost;
        //add charges
        this.addChargeReadingsToWorksheet(worksheet, 'E', index, meter, dataReading);
        index++;
      })
    })
    return worksheet;
  }

  //===== Charges =====//
  addChargesToWorksheet(worksheet: ExcelJS.Worksheet, alpha: string, rowIndex: number, meter: IdbUtilityMeter) {
    if (meter.charges) {
      meter.charges.forEach(charge => {
        worksheet.getCell(alpha + rowIndex).value = charge.name;
        alpha = this.getNextAlpha(alpha);
        worksheet.getCell(alpha + rowIndex).value = ChargesTypes.find(type => { return type.value == charge.chargeType })?.label;
        alpha = this.getNextAlpha(alpha);
      })
    }
    rowIndex++;
  }

  addChargeReadingsToWorksheet(worksheet: ExcelJS.Worksheet, alpha: string, rowIndex: number, meter: IdbUtilityMeter, meterData: IdbUtilityMeterData) {
    if (meterData.charges) {
      meterData.charges.forEach(mDataCharge => {
        let charge: MeterCharge = meter.charges.find(charge => { return charge.guid == mDataCharge.chargeGuid });
        worksheet.getCell(alpha + rowIndex).value = charge.name;
        alpha = this.getNextAlpha(alpha);
        worksheet.getCell(alpha + rowIndex).value = mDataCharge.chargeUsage;
        alpha = this.getNextAlpha(alpha);
        worksheet.getCell(alpha + rowIndex).value = mDataCharge.chargeAmount;
        alpha = this.getNextAlpha(alpha);
      });
    }
    rowIndex++;
  }

  getNextAlpha(alpha: string): string {
    return this.getColumnLabel(this.getColumnNumber(alpha) + 1);
  }

  private getColumnNumber(alpha: string): number {
    return alpha
      .toUpperCase()
      .split('')
      .reduce((columnNumber, character) => {
        return (columnNumber * 26) + (character.charCodeAt(0) - 64);
      }, 0);
  }

  private getColumnLabel(columnNumber: number): string {
    let label: string = '';
    while (columnNumber > 0) {
      let remainder: number = (columnNumber - 1) % 26;
      label = String.fromCharCode(65 + remainder) + label;
      columnNumber = Math.floor((columnNumber - 1) / 26);
    }
    return label;
  }

  //===== Predictors =====//
  setPredictorsWorksheet(workbook: ExcelJS.Workbook, includeWeatherData: boolean, facilityId?: string): ExcelJS.Worksheet {
    let worksheet: ExcelJS.Worksheet = workbook.getWorksheet('Predictor Setup');
    let facilities: Array<IdbFacility> = [...this.accountWorkspaceStore.facilities()];
    if (facilityId) {
      facilities = facilities.filter(facility => { return facility.guid == facilityId });
    }
    let predictors: Array<IdbPredictor> = [...this.accountWorkspaceStore.predictors()];
    if (facilityId) {
      predictors = predictors.filter(predictor => { return predictor.facilityId == facilityId });
    }
    if (!includeWeatherData) {
      predictors = predictors.filter(predictor => { return predictor.predictorType != 'Weather' });
    }
    let accountFacilities: Array<IdbFacility> = [...this.accountWorkspaceStore.facilities()];

    let index: number = 3;
    predictors.forEach(predictor => {
      let facilityName: string = accountFacilities.find(facility => { return facility.guid == predictor.facilityId }).name;
      //A: Facility name
      worksheet.getCell('A' + index).value = facilityName;
      //B: predictor name
      worksheet.getCell('B' + index).value = predictor.name;
      //C: calanderize readings?
      worksheet.getCell('C' + index).value = 'No';
      //D: is Production?
      worksheet.getCell('D' + index).value = predictor.production ? 'Yes' : 'No';
      //E: Units
      worksheet.getCell('E' + index).value = predictor.unit;
      //F: notes
      worksheet.getCell('F' + index).value = predictor.description;
      index++;
    });
    return worksheet;
  }

  setPredictorDataWorksheet(workbook: ExcelJS.Workbook, includeWeatherData: boolean, facilityId?: string): ExcelJS.Worksheet {
    let worksheet: ExcelJS.Worksheet = workbook.getWorksheet('Predictors');
    let facilities: Array<IdbFacility> = [...this.accountWorkspaceStore.facilities()];
    if (facilityId) {
      facilities = facilities.filter(facility => { return facility.guid == facilityId });
    }
    let accountPredictorData: Array<IdbPredictorData> = [...this.accountWorkspaceStore.predictorData()];
    let accountPredictors: Array<IdbPredictor> = [...this.accountWorkspaceStore.predictors()];
    let rowIndex: number = 3;
    facilities.forEach(facility => {
      let facilityPredictorData: Array<IdbPredictorData> = accountPredictorData.filter(pData => { return pData.facilityId == facility.guid });
      let predictorDates: Array<{
        month: number,
        year: number
      }> = facilityPredictorData.flatMap(pData => {
        return {
          month: pData.month,
          year: pData.year
        }
      });
      predictorDates = _.uniqBy(predictorDates, (pDate: { month: number, year: number }) => {
        return pDate.month + '-' + pDate.year
      });
      predictorDates = _.orderBy(predictorDates, ['year', 'month']);
      let facilityPredictors: Array<IdbPredictor> = accountPredictors.filter(predictor => {
        return predictor.facilityId == facility.guid;
      });

      if (!includeWeatherData) {
        facilityPredictors = facilityPredictors.filter(predictor => { return predictor.predictorType != 'Weather' });
      }

      predictorDates.forEach(pDate => {
        worksheet.getCell('A' + rowIndex).value = facility.name;
        worksheet.getCell('B' + rowIndex).value = pDate.year + '-' + (pDate.month).toString().padStart(2, '0') + '-01';
        let alpha: string = 'C';
        facilityPredictors.forEach(predictor => {
          alpha = this.getNextAlpha(alpha);
          let reading: IdbPredictorData = facilityPredictorData.find(pData => {
            return checkSameMonthPredictorData(pData, new Date(pDate.year, pDate.month - 1, 1)) && pData.predictorId == predictor.guid;
          });
          if (reading) {
            worksheet.getCell(alpha + rowIndex).value = reading.amount;
          }
          alpha = this.getNextAlpha(alpha);
        });
        rowIndex++;
      });
    })

    return worksheet;
  }


  //===== Helper functions =====//
  getGroupName(groupId: string): string {
    let groups: Array<IdbUtilityMeterGroup> = [...this.accountWorkspaceStore.meterGroups()];
    let group: IdbUtilityMeterGroup = groups.find(group => { return group.guid == groupId });
    if (group) {
      return group.name;
    }
    return '';
  }

  getCalanderizeDataOption(meterReadingDataApplication: MeterReadingDataApplication): 'Yes' | 'No' | 'Evenly Distribute' {
    if (meterReadingDataApplication == 'backward') {
      return 'Yes';
    } else if (meterReadingDataApplication == 'fullMonth') {
      return 'No';
    } else if (meterReadingDataApplication == 'fullYear') {
      return 'Evenly Distribute';
    };
  }

  getFormatedDate(readingData: IdbUtilityMeterData): string {
    let month: string = (readingData.month).toString().padStart(2, '0');
    let day: string = (readingData.day).toString().padStart(2, '0');
    return readingData.year + '-' + month + '-' + day;
  }
}
