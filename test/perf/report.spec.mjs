import { deepEqual, equal } from "node:assert/strict";
import { toMarkdown } from "../../tools/perf/report.mjs";

const META = {
  scenario: "test",
  reference: "reference",
  candidate: "candidate",
  machine: "test machine",
  warnings: [],
};
const SIDE = { median: 22.86, cv: 0.01, mad: 0.1, drift: 0, outliers: 12 };
const SUMMARY = {
  verdict: "pass",
  pairs: 1,
  confidence: 0.95,
  invariants: { modules: 1, dependencies: 2 },
  gates: {
    wall: {
      reference: SIDE,
      candidate: { ...SIDE, median: 16.85 },
      ratio: 0.9,
      low: 0.8,
      high: 1,
      p: 0.05,
      threshold: 0.05,
      verdict: "pass",
      detectable: 0.1,
    },
  },
  totals: {
    wall: { reference: 22.86, candidate: 16.85 },
    cpu: { reference: 32.41, candidate: 26.18 },
    longMetricName: { reference: 1000, candidate: 2 },
  },
  steps: [],
};

describe("[U] tools/perf/report", () => {
  it("aligns every markdown table, including numeric cells and empty tables", () => {
    const lMarkdown = toMarkdown(SUMMARY, META);
    const lTables = lMarkdown.match(/^\|.*(?:\n\|.*)*/gm);

    equal(lTables.length, 4);
    for (const lTable of lTables) {
      const lRows = lTable.split("\n").map((pRow) => pRow.split("|"));
      const lWidths = lRows[0].map((pCell) => pCell.length);
      for (const lRow of lRows) {
        deepEqual(
          lRow.map((pCell) => pCell.length),
          lWidths,
        );
      }
      for (const lCell of lRows[1].slice(1, -1)) {
        equal(/^ -{3,} $/.test(lCell), true);
      }
    }
    equal(
      lTables[2],
      [
        "| metric         | reference | candidate |",
        "| -------------- | --------- | --------- |",
        "| wall           | 22.86 s   | 16.85 s   |",
        "| cpu            | 32.41 s   | 26.18 s   |",
        "| longMetricName | 1000.00 s | 2.00 s    |",
      ].join("\n"),
    );
  });
});
