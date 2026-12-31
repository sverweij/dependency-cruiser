/** Turns samples into a summary, markdown and a self contained html page */
import { MEMORY_METRICS, TIME_METRICS } from "./parse.mjs";
import { compare, median } from "./stats.mjs";

export const THRESHOLDS = { wall: 0.05, cpu: 0.05, maxRss: 0.1 };
const SIDES = ["reference", "candidate"];
// steps smaller than this fraction of the total get grouped in the charts
const SMALL_STEP = 0.005;
const MEBIBYTE = 2 ** 20;
const COLORS = [
  "#0969da",
  "#bc4c00",
  "#1a7f37",
  "#8250df",
  "#cf222e",
  "#9a6700",
  "#1b7c83",
  "#bf3989",
  "#4d2d00",
  "#54aeff",
  "#033d8b",
  "#4ac26b",
  "#fb8f44",
];

const bySide = (pSamples, pSide) =>
  pSamples
    .filter(({ side }) => side === pSide)
    .sort((pA, pB) => pA.pair - pB.pair);

function summarizeSteps(pSamples) {
  const lNames = [
    ...new Set(pSamples.flatMap(({ steps }) => steps.map(({ name }) => name))),
  ];
  const lMetrics = [
    ...TIME_METRICS,
    ...MEMORY_METRICS,
    ...MEMORY_METRICS.map((pMetric) => `d${pMetric}`),
  ];

  return lNames.map((pName) => {
    const lStep = { name: pName };

    for (const lSide of SIDES) {
      const lSteps = bySide(pSamples, lSide)
        .map(({ steps }) => steps.find(({ name }) => name === pName))
        .filter(Boolean);

      if (lSteps.length > 0) {
        lStep[lSide] = Object.fromEntries(
          lMetrics.map((pMetric) => [
            pMetric,
            median(lSteps.map((pStep) => pStep[pMetric])),
          ]),
        );
        lStep[lSide].maxRss = lSteps[0].maxRss
          ? median(lSteps.map(({ maxRss }) => maxRss))
          : null;
        lStep[lSide].realValues = lSteps.map(({ real }) => real);
      }
    }
    return lStep;
  });
}

/**
 * @param {object[]} pSamples - measurements with side & pair attributes
 * @param {{confidence: number}} pOptions
 * @returns {object}
 */
export function summarize(pSamples, { confidence }) {
  const [lReference, lCandidate] = SIDES.map((pSide) =>
    bySide(pSamples, pSide),
  );
  const lTotals = Object.fromEntries(
    Object.keys(lReference[0].totals).map((pMetric) => [
      pMetric,
      {
        reference: median(lReference.map(({ totals }) => totals[pMetric])),
        candidate: median(lCandidate.map(({ totals }) => totals[pMetric])),
      },
    ]),
  );
  const lGates = Object.fromEntries(
    Object.entries(THRESHOLDS).map(([pMetric, pThreshold]) => [
      pMetric,
      compare(
        lReference.map(({ totals }) => totals[pMetric]),
        lCandidate.map(({ totals }) => totals[pMetric]),
        { confidence, threshold: pThreshold },
      ),
    ]),
  );
  const lVerdicts = Object.values(lGates).map(({ verdict }) => verdict);
  let lVerdict = "pass";

  if (lVerdicts.includes("regression")) {
    lVerdict = "regression";
  } else if (lVerdicts.includes("inconclusive")) {
    lVerdict = "inconclusive";
  }

  return {
    verdict: lVerdict,
    confidence,
    pairs: lReference.length,
    gates: lGates,
    totals: lTotals,
    steps: summarizeSteps(pSamples),
    invariants: lCandidate[0].invariants,
  };
}

const percent = (pValue) => `${(pValue * 100).toFixed(1)}%`;
const change = (pRatio) => `${pRatio >= 1 ? "+" : ""}${percent(pRatio - 1)}`;

function formatValue(pMetric, pValue) {
  if (/rss|heap|external/i.test(pMetric)) {
    return `${(pValue / MEBIBYTE).toFixed(0)} MiB`;
  }
  if (/Count|Faults|Switches/.test(pMetric)) {
    return pValue.toFixed(0);
  }
  return `${pValue.toFixed(2)} s`;
}

function markdownTable(pHeader, pRows) {
  const lRows = [pHeader, ...pRows].map((pRow) => pRow.map(String));
  const lWidths = pHeader.map((_, pIndex) =>
    Math.max(3, ...lRows.map((pRow) => pRow[pIndex].length)),
  );
  const lSeparator = lWidths.map((pWidth) => "-".repeat(pWidth));

  return [lRows[0], lSeparator, ...lRows.slice(1)]
    .map(
      (pRow) =>
        `| ${pRow.map((pCell, pIndex) => pCell.padEnd(lWidths[pIndex])).join(" | ")} |`,
    )
    .join("\n");
}

export function toMarkdown(pSummary, pMeta) {
  const lGates = Object.entries(pSummary.gates).map(([pMetric, pGate]) => [
    pMetric,
    formatValue(pMetric, pGate.reference.median),
    formatValue(pMetric, pGate.candidate.median),
    change(pGate.ratio),
    `${change(pGate.low)} .. ${change(pGate.high)}`,
    pGate.p.toFixed(3),
    percent(pGate.threshold),
    pGate.verdict,
  ]);
  const lNoise = Object.entries(pSummary.gates).flatMap(([pMetric, pGate]) =>
    SIDES.map((pSide) => [
      pMetric,
      pSide,
      percent(pGate[pSide].cv),
      formatValue(pMetric, pGate[pSide].mad),
      change(1 + pGate[pSide].drift),
      pGate[pSide].outliers,
      `±${percent(pGate.detectable)}`,
    ]),
  );
  const lTotals = Object.entries(pSummary.totals).map(([pMetric, pValue]) => [
    pMetric,
    formatValue(pMetric, pValue.reference),
    formatValue(pMetric, pValue.candidate),
  ]);
  const lSteps = pSummary.steps.map((pStep) => {
    const lCell = (pMetric) =>
      SIDES.map((pSide) =>
        pStep[pSide] ? formatValue(pMetric, pStep[pSide][pMetric]) : "-",
      ).join(" / ");
    const lPaired =
      pStep.reference?.realValues.length === pStep.candidate?.realValues.length;

    return [
      pStep.name,
      lCell("real"),
      lCell("user"),
      lCell("system"),
      lCell("rss"),
      lCell("heapTotal"),
      lCell("heapUsed"),
      lCell("external"),
      // relative noise only means something for steps that take a while
      lPaired && pStep.reference.real > 0.1
        ? `${change(
            median(
              pStep.candidate.realValues.map(
                (pValue, pIndex) => pValue / pStep.reference.realValues[pIndex],
              ),
            ),
          )}`
        : "-",
    ];
  });

  return `# Performance report: ${pSummary.verdict}

- scenario: ${pMeta.scenario}
- reference: ${pMeta.reference}; candidate: ${pMeta.candidate}
- ${pSummary.pairs} pairs, ${percent(pSummary.confidence)} confidence
- ${pMeta.machine}
- corpus: ${pSummary.invariants.modules} modules, ${pSummary.invariants.dependencies} dependencies
${pMeta.warnings.map((pWarning) => `- WARNING: ${pWarning}`).join("\n")}

## Gates (change is candidate relative to reference)

${markdownTable(["metric", "reference", "candidate", "change", "confidence interval", "p", "threshold", "verdict"], lGates)}

## Noise

${markdownTable(["metric", "side", "cv", "mad", "drift", "outliers", "detectable change"], lNoise)}

## All totals (medians)

${markdownTable(["metric", "reference", "candidate"], lTotals)}

## Per step (medians, reference / candidate)

${markdownTable(["step", "real", "user", "system", "rss", "heapTotal", "heapUsed", "external", "real change"], lSteps)}
`;
}

const escapeXml = (pString) =>
  pString.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

// steps that are small for this metric on both sides end up in 'other'
function getSegments(pSteps, pMetric) {
  const lTotal = Math.max(
    ...SIDES.map((pSide) =>
      pSteps.reduce(
        (pSum, pStep) => pSum + Math.abs(pStep[pSide]?.[pMetric] ?? 0),
        0,
      ),
    ),
  );
  const lOther = { name: "other", reference: 0, candidate: 0 };
  const lSegments = [];

  for (const [lIndex, lStep] of pSteps.entries()) {
    const lValues = Object.fromEntries(
      SIDES.map((pSide) => [pSide, lStep[pSide]?.[pMetric] ?? 0]),
    );
    if (
      SIDES.some(
        (pSide) => Math.abs(lValues[pSide]) >= SMALL_STEP * lTotal && lTotal,
      )
    ) {
      lSegments.push({
        name: lStep.name,
        color: COLORS[lIndex % COLORS.length],
        ...lValues,
      });
    } else {
      for (const lSide of SIDES) {
        lOther[lSide] += lValues[lSide];
      }
    }
  }
  return [...lSegments, { ...lOther, color: "#d0d7de" }];
}

/**
 * One stacked bar per side, segments in pipeline order. Negative values (memory
 * that got released) stack downwards from the zero line.
 */
function stackedBar(pSteps, pMetric, pTitle = pMetric) {
  const lSegments = getSegments(pSteps, pMetric);
  const lSum = (pSide, pSign) =>
    lSegments.reduce(
      (pTotal, pSegment) => pTotal + Math.max(0, pSign * pSegment[pSide]),
      0,
    );
  const lUp = Math.max(...SIDES.map((pSide) => lSum(pSide, 1)));
  const lDown = Math.max(...SIDES.map((pSide) => lSum(pSide, -1)));
  const lScale = 300 / (lUp + lDown || 1);
  const lZero = 20 + lUp * lScale;

  const lBars = SIDES.map((pSide, pIndex) => {
    let lTop = lZero;
    let lBottom = lZero;
    const lX = 30 + pIndex * 110;
    const lRects = lSegments.map((pSegment) => {
      const lHeight = Math.abs(pSegment[pSide]) * lScale;
      let lY = lBottom;
      if (pSegment[pSide] >= 0) {
        lTop -= lHeight;
        lY = lTop;
      } else {
        lBottom += lHeight;
      }
      return `<rect x="${lX}" y="${lY}" width="80" height="${lHeight}" fill="${pSegment.color}"><title>${escapeXml(pSegment.name)}: ${formatValue(pMetric, pSegment[pSide])}</title></rect>`;
    });
    return `${lRects.join("")}<text x="${lX + 40}" y="340" text-anchor="middle">${pSide}</text>`;
  });
  const lLegend = lSegments.map(
    (pSegment, pIndex) =>
      `<rect x="260" y="${20 + pIndex * 18}" width="12" height="12" fill="${pSegment.color}"/><text x="278" y="${31 + pIndex * 18}">${escapeXml(pSegment.name)}: ${SIDES.map((pSide) => formatValue(pMetric, pSegment[pSide])).join(" / ")}</text>`,
  );

  return `<h3>${pTitle}</h3><svg width="820" height="${Math.max(350, 40 + lSegments.length * 18)}">${lBars.join("")}<line x1="20" x2="230" y1="${lZero}" y2="${lZero}" stroke="currentColor"/>${lLegend.join("")}</svg>`;
}

// so the smaller steps remain readable when one step dominates
function withoutBiggest(pSteps) {
  const lSize = (pStep) => pStep.reference?.real ?? pStep.candidate.real;
  const lBiggest = Math.max(...pSteps.map(lSize));

  return pSteps.map((pStep) =>
    lSize(pStep) === lBiggest ? { name: pStep.name } : pStep,
  );
}

function lineChart(pSteps, pMetric) {
  const lMaximum = Math.max(
    ...pSteps.flatMap((pStep) =>
      SIDES.map((pSide) => pStep[pSide]?.[pMetric] ?? 0),
    ),
  );
  const lWidth = 700;
  const lLines = SIDES.map((pSide, pIndex) => {
    const lPoints = pSteps.map((pStep, pNumber) => ({
      x: 80 + (pNumber * lWidth) / Math.max(1, pSteps.length - 1),
      y: 220 - (200 * (pStep[pSide]?.[pMetric] ?? 0)) / (lMaximum || 1),
      title: `${pSide} after ${pStep.name}: ${formatValue(pMetric, pStep[pSide]?.[pMetric] ?? 0)}`,
    }));
    return `<polyline fill="none" stroke="${COLORS[pIndex]}" points="${lPoints.map(({ x, y }) => `${x},${y}`).join(" ")}"/>${lPoints.map(({ x, y, title }) => `<circle cx="${x}" cy="${y}" r="4" fill="${COLORS[pIndex]}"><title>${escapeXml(title)}</title></circle>`).join("")}<text x="${80 + pIndex * 110}" y="240" fill="${COLORS[pIndex]}">${pSide}</text>`;
  });

  return `<h3>${pMetric}</h3><svg width="820" height="250"><text x="0" y="24">${formatValue(pMetric, lMaximum)}</text><line x1="80" x2="780" y1="220" y2="220" stroke="currentColor"/>${lLines.join("")}</svg>`;
}

export function toHtml(pSummary, pMarkdown) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Performance report</title>
<style>body{font-family:system-ui,sans-serif;margin:2rem}svg{font-size:12px;display:block}pre{overflow-x:auto}</style></head><body>
<h1>Performance report: ${pSummary.verdict}</h1>
<h2>Time per step</h2>
${TIME_METRICS.map((pMetric) => stackedBar(pSummary.steps, pMetric)).join("\n")}
${stackedBar(withoutBiggest(pSummary.steps), "real", "real, without the biggest step")}
<h2>Memory growth per step</h2>
${MEMORY_METRICS.map((pMetric) => stackedBar(pSummary.steps, `d${pMetric}`)).join("\n")}
<h2>Memory after each step</h2>
${MEMORY_METRICS.map((pMetric) => lineChart(pSummary.steps, pMetric)).join("\n")}
<h2>Numbers</h2>
<pre>${escapeXml(pMarkdown)}</pre>
</body></html>
`;
}
