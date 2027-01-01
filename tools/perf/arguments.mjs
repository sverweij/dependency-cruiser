import { SCENARIOS } from "./scenarios.mjs";

/**
 * Validate parsed performance-run options before setup starts.
 *
 * @param {object} pValues - Values returned by node:util parseArgs
 * @returns {object} Parsed options with numeric values converted
 * @throws {Error} When an option is invalid
 */
export function validateArguments(pValues) {
  if (!Object.hasOwn(SCENARIOS, pValues.scenario)) {
    throw new Error(`Unknown scenario '${pValues.scenario}'`);
  }

  const lPairs = Number(pValues.pairs);
  if (!Number.isSafeInteger(lPairs) || lPairs < 1) {
    throw new Error("--pairs must be a positive integer");
  }

  const lTimeBudget = Number(pValues["time-budget"]);
  const lTimeBudgetMs = lTimeBudget * 60_000;
  if (!Number.isFinite(lTimeBudgetMs) || lTimeBudgetMs <= 0) {
    throw new Error(
      "--time-budget must be a finite positive number of minutes",
    );
  }

  const lConfidence = Number(pValues.confidence);
  if (!Number.isFinite(lConfidence) || lConfidence <= 0 || lConfidence >= 1) {
    throw new Error("--confidence must be greater than 0 and less than 1");
  }

  return {
    ...pValues,
    pairs: pValues.quick ? 3 : lPairs,
    timeBudget: lTimeBudgetMs,
    confidence: lConfidence,
  };
}
