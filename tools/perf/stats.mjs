/** Statistics for paired (reference, candidate) measurements */
import { createRandom } from "./random.mjs";

const RESAMPLES = 10_000;
// makes the median absolute deviation comparable to a standard deviation
const MAD_SCALE = 1.4826;
export const MINIMUM_PAIRS = 6;

export function median(pValues) {
  const lSorted = pValues.toSorted((pA, pB) => pA - pB);
  const lMiddle = Math.floor(lSorted.length / 2);

  return lSorted.length % 2 === 1
    ? lSorted[lMiddle]
    : (lSorted[lMiddle - 1] + lSorted[lMiddle]) / 2;
}

/**
 * @param {number[]} pValues - in order of measurement
 * @returns {{median: number, cv: number, mad: number, outliers: number, drift: number}}
 *          cv: coefficient of variation; drift: relative change between the
 *          median of the first and the second half of the measurements
 */
export function noise(pValues) {
  const lMedian = median(pValues);
  const lMean = pValues.reduce((pA, pB) => pA + pB, 0) / pValues.length;
  const lVariance =
    pValues.reduce((pSum, pValue) => pSum + (pValue - lMean) ** 2, 0) /
    Math.max(1, pValues.length - 1);
  const lMad = median(pValues.map((pValue) => Math.abs(pValue - lMedian)));
  const lHalf = Math.floor(pValues.length / 2);

  return {
    median: lMedian,
    cv: lMean === 0 ? 0 : Math.sqrt(lVariance) / lMean,
    mad: lMad,
    outliers: pValues.filter(
      (pValue) => lMad > 0 && Math.abs(pValue - lMedian) > 3 * MAD_SCALE * lMad,
    ).length,
    drift:
      lHalf === 0
        ? 0
        : median(pValues.slice(-lHalf)) / median(pValues.slice(0, lHalf)) - 1,
  };
}

/**
 * Percentile bootstrap confidence interval of the median of pValues
 *
 * @param {number[]} pValues
 * @param {number} pConfidence - e.g. 0.95
 * @returns {[number, number]}
 */
export function bootstrapInterval(pValues, pConfidence) {
  const lRandom = createRandom(pValues.length);
  const lMedians = Array.from({ length: RESAMPLES }, () =>
    median(pValues.map(() => pValues[Math.floor(lRandom() * pValues.length)])),
  ).sort((pA, pB) => pA - pB);
  const lTail = (1 - pConfidence) / 2;

  return [
    lMedians[Math.floor(lTail * (RESAMPLES - 1))],
    lMedians[Math.ceil((1 - lTail) * (RESAMPLES - 1))],
  ];
}

// Abramowitz & Stegun 26.2.17
function normalUpperTail(pZ) {
  const lT = 1 / (1 + 0.2316419 * pZ);
  const lPolynomial =
    lT *
    (0.31938153 +
      lT *
        (-0.356563782 +
          lT * (1.781477937 + lT * (-1.821255978 + lT * 1.330274429))));

  return (Math.exp(-(pZ * pZ) / 2) / Math.sqrt(2 * Math.PI)) * lPolynomial;
}

/**
 * Two sided Wilcoxon signed rank test (normal approximation)
 *
 * @param {number[]} pDifferences - paired differences
 * @returns {number} p value
 */
export function wilcoxon(pDifferences) {
  const lSorted = pDifferences
    .filter((pValue) => pValue !== 0)
    .sort((pA, pB) => Math.abs(pA) - Math.abs(pB));
  const lCount = lSorted.length;
  let lPositive = 0;
  let lTies = 0;

  if (lCount === 0) {
    return 1;
  }
  for (let lStart = 0, lEnd = 0; lStart < lCount; lStart = lEnd) {
    while (
      lEnd < lCount &&
      Math.abs(lSorted[lEnd]) === Math.abs(lSorted[lStart])
    ) {
      lEnd++;
    }
    const lRank = (lStart + lEnd + 1) / 2;
    lTies += (lEnd - lStart) ** 3 - (lEnd - lStart);
    lPositive +=
      lRank * lSorted.slice(lStart, lEnd).filter((pValue) => pValue > 0).length;
  }
  const lMean = (lCount * (lCount + 1)) / 4;
  const lDeviation = Math.sqrt(
    (lCount * (lCount + 1) * (2 * lCount + 1)) / 24 - lTies / 48,
  );
  const lZ = Math.max(0, Math.abs(lPositive - lMean) - 0.5) / lDeviation;

  return Math.min(1, 2 * normalUpperTail(lZ));
}

/**
 * @param {number[]} pReference
 * @param {number[]} pCandidate - measurement n is paired with pReference[n]
 * @param {object} pOptions
 * @param {number} pOptions.confidence
 * @param {number} pOptions.threshold - acceptable relative increase
 * @returns {object} ratio & interval are candidate / reference
 */
export function compare(pReference, pCandidate, { confidence, threshold }) {
  const lRatios = pCandidate.map(
    (pValue, pIndex) => pValue / pReference[pIndex],
  );
  const lRatio = median(lRatios);
  const [lLow, lHigh] = bootstrapInterval(lRatios, confidence);
  let lVerdict = "inconclusive";

  if (lRatios.length >= MINIMUM_PAIRS) {
    if (lLow > 1 && lRatio > 1 + threshold) {
      lVerdict = "regression";
    } else if (lHigh < 1) {
      lVerdict = "improvement";
    } else if (lHigh < 1 + threshold) {
      lVerdict = "pass";
    }
  }
  return {
    ratio: lRatio,
    low: lLow,
    high: lHigh,
    p: wilcoxon(lRatios.map((pRatio) => Math.log(pRatio))),
    detectable: (lHigh - lLow) / 2,
    threshold,
    verdict: lVerdict,
    reference: noise(pReference),
    candidate: noise(pCandidate),
  };
}
