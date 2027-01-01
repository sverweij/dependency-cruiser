import { deepEqual, equal, ok } from "node:assert/strict";
import { compare, median, noise, wilcoxon } from "../../tools/perf/stats.mjs";

const REFERENCE = [100, 101, 99, 100, 102, 98, 100, 101, 99, 100];
const OPTIONS = { confidence: 0.95, threshold: 0.05 };
const scale = (pFactor) =>
  REFERENCE.map((pValue, pIndex) => pValue * pFactor + (pIndex % 3) * 0.1);

describe("[U] tools/perf/stats", () => {
  it("calculates medians of odd and even sized samples", () => {
    equal(median([3, 1, 2]), 2);
    equal(median([4, 1, 3, 2]), 2.5);
  });

  it("reports outliers and drift", () => {
    const lNoise = noise([10, 10.1, 9.9, 10, 10.1, 20]);

    equal(lNoise.outliers, 1);
    ok(lNoise.drift > 0);
  });

  it("calls a slowdown beyond the threshold a regression", () => {
    const lResult = compare(REFERENCE, scale(1.1), OPTIONS);

    equal(lResult.verdict, "regression");
    ok(lResult.p < 0.05);
  });

  it("passes when the difference stays within the threshold", () => {
    equal(compare(REFERENCE, scale(1.001), OPTIONS).verdict, "pass");
  });

  it("calls a speed up an improvement", () => {
    equal(compare(REFERENCE, scale(0.9), OPTIONS).verdict, "improvement");
  });

  it("is inconclusive when noise is larger than the threshold", () => {
    const lNoisy = [80, 125, 90, 130, 75, 120, 85, 115, 95, 110];

    equal(compare(REFERENCE, lNoisy, OPTIONS).verdict, "inconclusive");
  });

  it("is inconclusive with too few pairs", () => {
    equal(compare([1, 1], [2, 2], OPTIONS).verdict, "inconclusive");
  });

  it("finds no significance in identical measurements", () => {
    deepEqual(wilcoxon([0, 0, 0]), 1);
  });
});
