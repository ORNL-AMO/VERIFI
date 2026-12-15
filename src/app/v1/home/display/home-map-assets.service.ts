import { Injectable, inject } from '@angular/core';
import { EGridService } from '@shared/helper-services/e-grid.service';
import { echarts } from '@app/v1/shared/charts/echarts';
import type { HomeZipCoordinate } from '@domain/home/home-maps';
export const HOME_LAND_MAP = 'verifi-home-land';
export const HOME_FACILITY_MAP = 'verifi-home-facilities';
const loadLand = () => import('../../../../assets/maps/home-land.json');

export interface HomeFacilityMapData {
  coordinates: readonly HomeZipCoordinate[];
  stateBoundaries: number[][][];
  countryBoundaries: number[][][];
  lakeNames: string[];
}

@Injectable()
export class HomeMapAssets {
  private readonly grid = inject(EGridService);
  private pending?: Promise<readonly HomeZipCoordinate[]>;
  private zipRequest?: Promise<readonly HomeZipCoordinate[]>;
  private facilityRequest?: Promise<HomeFacilityMapData>;
  load(): Promise<readonly HomeZipCoordinate[]> {
    if (this.pending) return this.pending;
    const pending = Promise.all([loadLand(), this.coordinates()])
      .then(([land, coordinates]) => {
        echarts.registerMap(HOME_LAND_MAP, land.default as unknown as Parameters<typeof echarts.registerMap>[1]);
        return coordinates;
      }).catch(error => {if (this.pending === pending) this.pending = undefined; throw error;});
    this.pending = pending; return pending;
  }

  coordinates(): Promise<readonly HomeZipCoordinate[]> {
    this.zipRequest ??= (this.grid.zipLatLong ? Promise.resolve() : this.grid.parseZipCodeLongLat()).then(() => {
      if (!Array.isArray(this.grid.zipLatLong)) throw new Error('The bundled ZIP coordinates are unavailable.');
      return this.grid.zipLatLong.map(row => ({ ...row }));
    }).catch(error => {
      this.zipRequest = undefined;
      throw error;
    });
    return this.zipRequest;
  }

  loadFacilityMap(): Promise<HomeFacilityMapData> {
    this.facilityRequest ??= Promise.all([
      loadLand(), this.coordinates(), import('../../../../assets/maps/home-us-state-lines.json'),
      import('../../../../assets/maps/home-facility-water-and-borders.json')
    ]).then(([{ default: land }, coordinates, { default: stateBoundaries }, { default: { lakes, countryBoundaries } }]) => {
      const lakeFeatures = lakes.map(lake => ({
        type: 'Feature', properties: { name: lake.name }, geometry: { type: 'Polygon', coordinates: lake.coordinates }
      }));
      const geoJson = { ...land, features: [...land.features, ...lakeFeatures] };
      echarts.registerMap(HOME_FACILITY_MAP, geoJson as unknown as Parameters<typeof echarts.registerMap>[1]);
      return { coordinates, stateBoundaries, countryBoundaries, lakeNames: lakes.map(lake => lake.name) };
    }).catch(error => {
      this.facilityRequest = undefined;
      throw error;
    });
    return this.facilityRequest;
  }
}
