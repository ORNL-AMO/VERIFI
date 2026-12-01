export const EMISSIONS_SECTION_OPTIONS = [
  { key: 'includePortfolioInformation', label: 'Portfolio Information' },
  { key: 'includeAbsoluteEmissions', label: 'Absolute Emissions' },
  { key: 'includeGHGEmissionsReductions', label: 'GHG Emissions Reductions' },
  { key: 'includePortfolioEnergyUse', label: 'Portfolio Energy Use' },
  { key: 'includeStationaryEnergyUse', label: 'Stationary Energy Use' },
  { key: 'includeVehicleEnergyUse', label: 'Vehicle Energy Use' },
  { key: 'includeFacilitySummaries', label: 'Facility Summaries' }
] as const;

export const EMISSIONS_TABLE_OPTIONS = [
  { key: 'includeEmissionsInTables', label: 'Include emissions' },
  { key: 'includePercentReductionsInTables', label: 'Include % reduction' },
  { key: 'includePercentContributionsInTables', label: 'Include % contribution' },
  { key: 'skipIntermediateYears', label: 'Only show baseline and last two years in tables' }
] as const;

