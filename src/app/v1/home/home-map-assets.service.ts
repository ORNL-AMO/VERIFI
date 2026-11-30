import { Injectable, inject } from '@angular/core';
import { EGridService } from '@shared/helper-services/e-grid.service';
import { echarts } from '@app/v1/shared/charts/echarts';
import type { HomeZipCoordinate } from '@domain/home/home-maps';
export const HOME_LAND_MAP = 'verifi-home-land';
@Injectable()
export class HomeMapAssets {
  private readonly grid = inject(EGridService);
  private pending?: Promise<readonly HomeZipCoordinate[]>;
  load(): Promise<readonly HomeZipCoordinate[]> {
    if (this.pending) return this.pending;
    const pending = Promise.all([import('../../../assets/maps/home-land.json'), this.grid.zipLatLong ? Promise.resolve() : this.grid.parseZipCodeLongLat()])
      .then(([land]) => {
        if (!Array.isArray(this.grid.zipLatLong)) throw new Error('The bundled ZIP coordinates are unavailable.');
        echarts.registerMap(HOME_LAND_MAP, land.default as unknown as Parameters<typeof echarts.registerMap>[1]);
        return this.grid.zipLatLong.map(row => ({...row}));
      }).catch(error => {if (this.pending === pending) this.pending = undefined; throw error;});
    this.pending = pending; return pending;
  }
}
