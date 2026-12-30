import { CalanderizedMeter } from '@data/models/calanderization';
import { facilityFloorAreaInSquareFeet } from '@data/models/facility-floor-area';
import { IdbFacility } from '@data/models/idbModels/facility';
import { BetterClimateYearDetails } from '@domain/calculations/carbon-calculations/betterClimateYearsDetails';
import * as _ from 'lodash';

/** Existing emissions aggregation, independent of calendarization and UI ownership. */
export class EmissionsReportSummary {
    portfolioYearDetails: BetterClimateYearDetails[];
    annualFacilitiesSummaries: BetterClimateAnnualFacilitySummary[];
    facilityMaxMins: BetterClimateFacilityMaxMin[];

    constructor(calanderizedMeters: CalanderizedMeter[], facilities: IdbFacility[],
        public baselineYear: number, public reportYear: number,
        emissionsDisplay: 'market' | 'location', emissionsGoal: number) {
        const reportFacilities = facilities.map(facility => {
            const size = facilityFloorAreaInSquareFeet(facility.size);
            return size === facility.size ? facility : { ...facility, size };
        });
        this.setPortfolioYearDetails(calanderizedMeters, reportFacilities, emissionsDisplay, emissionsGoal);
        this.setAnnualFacilitiesSummaries(calanderizedMeters, reportFacilities, emissionsDisplay);
        this.setFacilityMaxMins();
    }

    setPortfolioYearDetails(calanderizedMeters: Array<CalanderizedMeter>, facilities: Array<IdbFacility>, emissionsDisplay: 'market' | 'location', emissionsGoal: number) {
        this.portfolioYearDetails = new Array();
        let baselineYearDetails: BetterClimateYearDetails;
        let previousYearDetails: BetterClimateYearDetails;
        for (let year = this.baselineYear; year <= this.reportYear; year++) {
            let betterClimateYearDetails: BetterClimateYearDetails = new BetterClimateYearDetails(year, calanderizedMeters, facilities, emissionsDisplay, baselineYearDetails, previousYearDetails, emissionsGoal, undefined);
            this.portfolioYearDetails.push(betterClimateYearDetails);
            previousYearDetails = betterClimateYearDetails;
            if (year == this.baselineYear) {
                baselineYearDetails = betterClimateYearDetails;
            }
        }
    }

    setAnnualFacilitiesSummaries(calanderizedMeters: Array<CalanderizedMeter>, facilities: Array<IdbFacility>, emissionsDisplay: 'market' | 'location') {
        this.annualFacilitiesSummaries = new Array();

        facilities.forEach(facility => {
            let betterClimateFacilities: Array<BetterClimateYearDetails> = new Array();
            let previousYearDetails: BetterClimateYearDetails;
            let baselineYearDetails: BetterClimateYearDetails;
            let facilityMeters: Array<CalanderizedMeter> = calanderizedMeters.filter(cMeter => { return cMeter.meter.facilityId == facility.guid });
            let emissionsGoal: number = 0;
            if (facility.sustainabilityQuestions.greenhouseReductionGoal) {
                emissionsGoal = facility.sustainabilityQuestions.greenhouseReductionPercent;
            }
            for (let year = this.baselineYear; year <= this.reportYear; year++) {
                let yearAccountDetails: BetterClimateYearDetails = this.portfolioYearDetails.find(pYearDetails => {
                    return pYearDetails.year == year;
                });
                let betterClimateFacility: BetterClimateYearDetails = new BetterClimateYearDetails(year, facilityMeters, [facility], emissionsDisplay, baselineYearDetails, previousYearDetails, emissionsGoal, yearAccountDetails);
                betterClimateFacilities.push(betterClimateFacility);
                if (year == this.baselineYear) {
                    baselineYearDetails = betterClimateFacility;
                }
                previousYearDetails = betterClimateFacility;
            }
            this.annualFacilitiesSummaries.push({
                facility: facility,
                betterClimateYearDetails: betterClimateFacilities
            })
        })
    }

    setFacilityMaxMins() {
        let allFacilityValues: Array<BetterClimateYearDetails> = this.annualFacilitiesSummaries.flatMap(summary => {
            return summary.betterClimateYearDetails;
        });
        this.facilityMaxMins = new Array();
        for (let year = this.baselineYear; year <= this.reportYear; year++) {
            let yearDetails: Array<BetterClimateYearDetails> = allFacilityValues.filter(value => {
                return value.year == year;
            });
            this.facilityMaxMins.push({
                year: year,
                scope1PercentReductions: this.getMaxMin(yearDetails, 'scope1PercentReductions'),
                scope1ReductionContributionRelative: this.getMaxMin(yearDetails, 'scope1ReductionContributionRelative'),
                scope1ReductionContributionTotal: this.getMaxMin(yearDetails, 'scope1ReductionContributionTotal'),
                scope2MarketPercentReductions: this.getMaxMin(yearDetails, 'scope2MarketPercentReductions'),
                scope2MarketReductionContributionRelative: this.getMaxMin(yearDetails, 'scope2MarketReductionContributionRelative'),
                scope2MarketReductionContributionTotal: this.getMaxMin(yearDetails, 'scope2MarketReductionContributionTotal'),
                scope2LocationPercentReductions: this.getMaxMin(yearDetails, 'scope2LocationPercentReductions'),
                scope2LocationReductionContributionRelative: this.getMaxMin(yearDetails, 'scope2LocationReductionContributionRelative'),
                scope2LocationReductionContributionTotal: this.getMaxMin(yearDetails, 'scope2LocationReductionContributionTotal'),
            })
        }
    }

    getMaxMin(yearDetails: Array<BetterClimateYearDetails>, maxMinType: MaxMinTypes): { max: number, min: number } {
        const [category, field] = FACILITY_EMISSIONS_METRICS[maxMinType];
        const maximum = _.maxBy(yearDetails, detail => detail[category][field]);
        const minimum = _.minBy(yearDetails, detail => detail[category][field]);
        return { max: maximum ? maximum[category][field] : 0, min: minimum ? minimum[category][field] : 0 };
    }

}

export interface BetterClimateAnnualFacilitySummary {
    facility: IdbFacility,
    betterClimateYearDetails: Array<BetterClimateYearDetails>
}

export interface BetterClimateFacilityMaxMin {
    year: number,
    scope1PercentReductions: {
        max: number,
        min: number
    },
    scope1ReductionContributionRelative: {
        max: number,
        min: number
    },
    scope1ReductionContributionTotal: {
        max: number,
        min: number
    },
    scope2MarketPercentReductions: {
        max: number,
        min: number
    },
    scope2MarketReductionContributionRelative: {
        max: number,
        min: number
    },
    scope2MarketReductionContributionTotal: {
        max: number,
        min: number
    },
    scope2LocationPercentReductions: {
        max: number,
        min: number
    },
    scope2LocationReductionContributionRelative: {
        max: number,
        min: number
    },
    scope2LocationReductionContributionTotal: {
        max: number,
        min: number
    },
}

export type MaxMinTypes = 'scope1PercentReductions' | 'scope1ReductionContributionRelative' | 'scope1ReductionContributionTotal' | 'scope2MarketPercentReductions' | 'scope2MarketReductionContributionRelative' | 'scope2MarketReductionContributionTotal' | 'scope2LocationPercentReductions' | 'scope2LocationReductionContributionRelative' | 'scope2LocationReductionContributionTotal';
const FACILITY_EMISSIONS_METRICS = {
    scope1PercentReductions: ['percentReductions', 'totalScope1Emissions'],
    scope1ReductionContributionRelative: ['relativeContribution', 'totalScope1Emissions'],
    scope1ReductionContributionTotal: ['totalContribution', 'totalScope1Emissions'],
    scope2MarketPercentReductions: ['percentReductions', 'scope2MarketEmissions'],
    scope2MarketReductionContributionRelative: ['relativeContribution', 'scope2MarketEmissions'],
    scope2MarketReductionContributionTotal: ['totalContribution', 'scope2MarketEmissions'],
    scope2LocationPercentReductions: ['percentReductions', 'scope2LocationEmissions'],
    scope2LocationReductionContributionRelative: ['relativeContribution', 'scope2LocationEmissions'],
    scope2LocationReductionContributionTotal: ['totalContribution', 'scope2LocationEmissions']
} as const;
