/** Parses what comes out of one dependency-cruiser run */

const MICRO = 1e6;
export const REMAINDER_STEP = "after last step";
export const MEMORY_METRICS = ["rss", "heapTotal", "heapUsed", "external"];
export const TIME_METRICS = ["real", "user", "system"];

/**
 * @param {string} pStderr - output containing ndjson progress lines
 * @param {number} pUptime - total up time of the process in seconds
 * @returns {object[]} steps in order of execution. Times in seconds, memory in
 *          bytes (value at the end of the step; the d-prefixed ones growth)
 */
export function parseSteps(pStderr, pUptime) {
  const lSteps = new Map();
  const lPrevious = {};
  let lReal = 0;
  let lMaxRss = null;

  for (const lLine of pStderr.split("\n")) {
    if (lLine.startsWith('{"runStartTime"')) {
      const lRecord = JSON.parse(lLine);
      const lStep = lSteps.get(lRecord.message) ?? {
        name: lRecord.message,
        real: 0,
        user: 0,
        system: 0,
        ...Object.fromEntries(
          MEMORY_METRICS.map((pMetric) => [`d${pMetric}`, 0]),
        ),
      };

      lStep.real += lRecord.elapsedTime / MICRO;
      lStep.user += lRecord.elapsedUser / MICRO;
      lStep.system += lRecord.elapsedSystem / MICRO;
      lReal += lRecord.elapsedTime / MICRO;
      for (const lMetric of MEMORY_METRICS) {
        lStep[lMetric] = lRecord[lMetric];
        lStep[`d${lMetric}`] += lRecord[lMetric] - (lPrevious[lMetric] ?? 0);
        lPrevious[lMetric] = lRecord[lMetric];
      }
      // not available in older versions
      lMaxRss = lRecord.maxRss ?? null;
      lStep.maxRss = lMaxRss;
      lSteps.set(lRecord.message, lStep);
    }
  }
  const lResult = [...lSteps.values()];

  if (lResult.length > 0) {
    lResult.push({
      name: REMAINDER_STEP,
      real: Math.max(0, pUptime - lReal),
      user: 0,
      system: 0,
      ...Object.fromEntries(
        MEMORY_METRICS.flatMap((pMetric) => [
          [pMetric, lPrevious[pMetric]],
          [`d${pMetric}`, 0],
        ]),
      ),
      maxRss: lMaxRss,
    });
  }
  return lResult;
}

/**
 * @param {string} pReport - output of the err reporter (without color codes)
 * @returns {{modules: number, dependencies: number, known: number, violations: Record<string, number>}}
 * @throws {Error} when the report doesn't have a summary
 */
export function parseInvariants(pReport) {
  const lCounts = /(\d+) modules, (\d+) dependencies cruised/.exec(pReport);

  if (!lCounts) {
    throw new Error("Could not find a summary in the report");
  }
  const lViolations = {};

  for (const [, lRule] of pReport.matchAll(
    /^\s*(?:error|warn|info) ([^\s:]+):/gm,
  )) {
    lViolations[lRule] = (lViolations[lRule] ?? 0) + 1;
  }
  return {
    modules: Number(lCounts[1]),
    dependencies: Number(lCounts[2]),
    known: Number(/(\d+) known violations ignored/.exec(pReport)?.[1] ?? 0),
    violations: Object.fromEntries(Object.entries(lViolations).sort()),
  };
}

/**
 * @param {string} pCpuTime - ps' time column: [[dd-]hh:]mm:ss[.ss]
 * @returns {number} seconds
 */
export function parsePsTime(pCpuTime) {
  const [lDays, lClock] = pCpuTime.includes("-")
    ? pCpuTime.split("-")
    : ["0", pCpuTime];

  return (
    Number(lDays) * 86_400 +
    lClock.split(":").reduce((pTotal, pPart) => pTotal * 60 + Number(pPart), 0)
  );
}
