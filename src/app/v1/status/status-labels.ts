import type { StatusItem } from './status.models';

export function statusDisplayName(name: string | undefined, guid: string, fallback: string): string {
  const label = name?.trim();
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
