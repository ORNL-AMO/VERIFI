export interface SustainabilityQuestions {
    /** Missing off confirmations leave the owner's decision unknown when the corresponding goal is off. */
    energyReductionGoal: boolean,
    energyGoalOffConfirmed?: boolean,
    energyReductionPercent: number,
    energyReductionBaselineYear: number,
    energyReductionTargetYear: number,
    energyIsAbsolute: boolean,
    //greenhouse reductions goals are used
    //by the better climate report that is currently
    //hidden.
    greenhouseReductionGoal: boolean,
    greenhouseReductionPercent: number,
    greenhouseReductionBaselineYear: number,
    greenhouseReductionTargetYear: number,
    greenhouseIsAbsolute: boolean,
    waterReductionGoal: boolean,
    waterGoalOffConfirmed?: boolean,
    waterReductionPercent: number,
    waterReductionBaselineYear: number,
    waterReductionTargetYear: number,
    waterIsAbsolute: boolean
  }

/** Copies goal values while keeping off confirmations with the destination owner. */
export function copySustainabilityQuestionsForOwner(
  source: SustainabilityQuestions,
  destination: SustainabilityQuestions | undefined
): SustainabilityQuestions {
  const copied = { ...source };
  delete copied.energyGoalOffConfirmed;
  delete copied.waterGoalOffConfirmed;
  if (copied.energyReductionGoal === false && destination?.energyGoalOffConfirmed) copied.energyGoalOffConfirmed = true;
  if (copied.waterReductionGoal === false && destination?.waterGoalOffConfirmed) copied.waterGoalOffConfirmed = true;
  return copied;
}
