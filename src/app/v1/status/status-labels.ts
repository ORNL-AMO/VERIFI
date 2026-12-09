import type { StatusItem } from './status.models';

export function statusDisplayName(name: unknown, guid: string, fallback: string): string {
  // Older spreadsheet imports can store numeric names.
  if (typeof name === 'number' && Number.isFinite(name)) name = String(name);
  const label = typeof name === 'string' ? name.trim() : '';
  return label && label !== guid ? label : fallback;
}

export function todoContext(item: StatusItem, singleFacility: boolean, facilityNames?: ReadonlyMap<string, string>): string {
  const { kind, name, facilityGuid } = item.entity;
  if (singleFacility) return kind === 'facility' ? '' : name;
  const facility = facilityGuid && kind !== 'facility' && facilityNames
    ? statusDisplayName(facilityNames.get(facilityGuid), facilityGuid, '')
    : '';
  return facility ? `${name}, ${facility}` : name;
}
