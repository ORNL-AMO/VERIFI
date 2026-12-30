import type { IdbFacility } from './idbModels/facility';

const DECIMAL_NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

/** Read canonical square feet, including numeric text saved by older facility forms. */
export function facilityFloorAreaInSquareFeet(value: unknown): number | undefined {
  const text = typeof value === 'string' ? value.trim() : '';
  const area = DECIMAL_NUMBER.test(text) ? Number(text) : value;
  return typeof area === 'number' && Number.isFinite(area) && area >= 0 ? area : undefined;
}

/** Keep unreadable historical entries available for backup and explicit replacement. */
export function normalizeFacilityFloorArea(facility: IdbFacility): IdbFacility {
  if (typeof facility?.size !== 'string') return facility;
  const size = facilityFloorAreaInSquareFeet(facility.size);
  return size === undefined ? facility : { ...facility, size };
}
