import { CalanderizedMeter } from "@data/models/calanderization";
import { IdbAccountAnalysisItem } from "@data/models/idbModels/accountAnalysisItem";

/**
 * Transient options that control an analysis calculation.
 * These values must not be persisted on an analysis database item.
 */
export interface AnalysisCalculationOptions {
    /**
     * Use this report year instead of deriving the latest complete year from data.
     */
    reportYear?: number;
}

export type FacilityAnalysisLink = IdbAccountAnalysisItem['facilityAnalysisItems'][number];

export interface AccountAnalysisCalculationOptions extends AnalysisCalculationOptions {
    /** Shared, read-only rows calendarized using the linked facility's calendar and analysis settings. */
    facilityMeters?: ReadonlyMap<FacilityAnalysisLink, Array<CalanderizedMeter>>;
}
