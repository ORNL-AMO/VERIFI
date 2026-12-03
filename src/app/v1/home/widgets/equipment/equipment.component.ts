import { HomeEquipmentData } from './home-equipment-data.service';
import { Component, computed, inject, input } from '@angular/core';
import { HomeContext } from '../../context/home-context.service';
import { HomeBrowseSession } from '../../display/home-browse-session.service';
import { HomePrintState } from '../../display/home-print-state.service';
import type { HomeWidget } from '@domain/home/home-dashboard';
import { homeEquipmentTotal } from '@domain/home/home-equipment';
import { accountPortfolioRoute, facilityEnergyUseRoute, facilitySettingsRoute } from '@app/v1/routing/workspace-route';
import type { V1EChartsOption } from '@app/v1/shared/charts/echarts';

export function equipmentValue(amount: number | null, partial = false): string {return amount === null || !Number.isFinite(amount) ? 'Unavailable' : `${amount.toLocaleString('en-US', {maximumFractionDigits: 2})}${partial ? ' (partial)' : ''}`;}
@Component({selector: 'app-home-equipment', standalone: false, templateUrl: './equipment.component.html', styleUrl: './equipment.component.css'})
export class HomeEquipmentComponent {
  readonly widget = input.required<Extract<HomeWidget, {kind: 'table'}>>();
  readonly active = input(true);
  readonly home = inject(HomeContext);
  private readonly browse = inject(HomeBrowseSession);
  private readonly printing = inject(HomePrintState);
  private readonly data = inject(HomeEquipmentData);
  readonly model = computed(() => {
    if (!this.active() && !this.printing.active()) return {state: 'paused' as const, message: 'Equipment estimates pause while editing. Print uses the committed configuration.'};
    const snapshot = this.home.workspace.snapshot(), owner = this.home.owner();
    return snapshot && owner && this.home.workspace.isReady() ? this.data.project(snapshot, owner, this.widget(), this.printing.active() ? this.home.definition()?.defaults ?? {} : this.browse.effective()) : {state: 'loading' as const, message: 'Loading owner equipment…'};
  });
  readonly rows = computed(() => {const model = this.model(); return model.state === 'ready' ? model.rows.map(row => ({...row, value: equipmentValue(row.amount, row.partial),
    route: facilityEnergyUseRoute(row.facilityGuid, row.groupGuid, row.itemGuid), settingsRoute: facilitySettingsRoute(row.facilityGuid),
    sources: row.sources.map(source => ({...source, value: equipmentValue(source.amount), original: source.originalAmount === undefined ? 'Unavailable saved amount' : `${source.originalAmount} ${source.originalUnit ?? ''}`}))})) : [];});
  readonly totals = computed(() => {const model = this.model(); return model.state === 'ready' ? model.subtotals.map(total => ({...total, value: equipmentValue(total.amount, total.partial)})) : [];});
  readonly dataRoute = computed(() => accountPortfolioRoute(this.home.workspace.account()?.guid ?? '', 'energy-uses'));
  readonly dataQuery = computed(() => this.home.owner()?.kind === 'facility' ? {facility: this.home.owner()!.guid} : {});
  readonly charts = computed(() => {
    const model = this.model(), view = this.widget().settings.presentation;
    if (model.state !== 'ready' || !['equipment-types', 'equipment-history'].includes(view ?? '')) return [];
    const history = view === 'equipment-history';
    const rows = model.rows.filter(row => !!row.period);
    return [...new Set(rows.map(row => JSON.stringify([history ? row.calendar : row.period, row.unit])))].map(id => {
      const members = rows.filter(row => JSON.stringify([history ? row.calendar : row.period, row.unit]) === id);
      const facilities = [...new Map(members.map(row => [row.facilityGuid, row.facility])).entries()];
      const keys = history ? model.years.map(String) : [...new Set(members.map(row => row.type))];
      const option: V1EChartsOption = {animation: false, tooltip: {trigger: 'axis'}, legend: {type: 'scroll'}, grid: {top: 60, bottom: 70, left: 65, right: 24},
        xAxis: {type: 'category', data: keys.map(key => history ? `FY ${key}` : key), axisLabel: {width: 110, overflow: 'truncate', rotate: 20}}, yAxis: {type: 'value', name: model.unit},
        series: facilities.map(([guid, name]) => ({id: guid, name, type: history ? 'line' : 'bar', connectNulls: false, data: keys.map(key => homeEquipmentTotal(members.filter(row => row.facilityGuid === guid && (history ? String(row.year) === key : row.type === key))).amount)}))};
      return {id, option, title: `${history ? 'Annual saved/carry-forward equipment history' : 'Estimated annual consumption by equipment type'} · ${history ? 'matching fiscal calendars; actual dates in table' : members[0].period} · ${model.unit}`};
    });
  });
}
