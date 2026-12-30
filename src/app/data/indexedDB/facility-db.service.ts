import { NgxIndexedDBService } from 'ngx-indexed-db';
import { Injectable } from '@angular/core';
import { Observable, map } from 'rxjs';
import { normalizeFacilityFloorArea } from '@data/models/facility-floor-area';
import { IdbFacility } from '@data/models/idbModels/facility';
import { IndexedDbAccessService } from './indexed-db-access.service';

@Injectable({
    providedIn: 'root'
})
export class FacilitydbService {

    constructor(private dbService: NgxIndexedDBService,
        private indexedDbAccess: IndexedDbAccessService) { }

    getAll(): Observable<Array<IdbFacility>> {
        return this.dbService.getAll<IdbFacility>('facilities').pipe(map(records => records.map(normalizeFacilityFloorArea)));
    }

    async getAllAccountFacilities(accountId: string): Promise<Array<IdbFacility>> {
        const records = await this.indexedDbAccess.getAllByIndex<IdbFacility>('facilities', 'accountId', accountId);
        return records.map(normalizeFacilityFloorArea);
    }

    getById(facilityId: number): Observable<IdbFacility> {
        return this.dbService.getByKey<IdbFacility>('facilities', facilityId).pipe(map(normalizeFacilityFloorArea));
    }

    getByIndex(indexName: string, indexValue: IDBValidKey): Observable<IdbFacility> {
        return this.dbService.getByIndex<IdbFacility>('facilities', indexName, indexValue).pipe(map(normalizeFacilityFloorArea));
    }

    async getStoredByGuid(facilityGuid: string): Promise<IdbFacility | undefined> {
        const facility = await this.indexedDbAccess.getByGuid<IdbFacility>('facilities', facilityGuid);
        return facility && normalizeFacilityFloorArea(facility);
    }

    count() {
        return this.dbService.count('facilities');
    }

    addWithObservable(facility: IdbFacility): Observable<IdbFacility> {
        facility.modifiedDate = new Date();
        return this.dbService.add('facilities', normalizeFacilityFloorArea(facility));
    }

    deleteWithObservable(facilityId: number): Observable<any> {
        return this.dbService.delete('facilities', facilityId);
    }


    updateWithObservable(values: IdbFacility): Observable<IdbFacility> {
        values.modifiedDate = new Date();
        return this.dbService.update('facilities', normalizeFacilityFloorArea(values));
    }
}
