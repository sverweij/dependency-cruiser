import { deepEqual, equal } from "node:assert/strict";
import {
  parseInvariants,
  parsePsTime,
  parseSteps,
  REMAINDER_STEP,
} from "../../tools/perf/parse.mjs";

const line = (pMessage, pElapsed, pRss) =>
  JSON.stringify({
    runStartTime: "now",
    message: pMessage,
    elapsedTime: pElapsed,
    elapsedUser: pElapsed,
    elapsedSystem: 0,
    rss: pRss,
    heapTotal: 0,
    heapUsed: 0,
    external: 0,
  });

describe("[U] tools/perf/parse", () => {
  it("adds up repeated steps and accounts for the remaining time", () => {
    const lSteps = parseSteps(
      [
        line("a", 1_000_000, 100),
        "some warning",
        line("b", 2_000_000, 300),
        line("a", 1_000_000, 200),
      ].join("\n"),
      4.5,
    );

    deepEqual(
      lSteps.map(({ name, real, rss, drss }) => ({ name, real, rss, drss })),
      [
        { name: "a", real: 2, rss: 200, drss: 0 },
        { name: "b", real: 2, rss: 300, drss: 200 },
        { name: REMAINDER_STEP, real: 0.5, rss: 200, drss: 0 },
      ],
    );
  });

  it("counts violations per rule from the err reporter output", () => {
    deepEqual(
      parseInvariants(`
  error no-orphans: src/a.ts
  warn no-circular: src/a.ts → 
      src/b.ts →
      src/a.ts
  warn no-circular: src/b.ts → src/a.ts

x 3 dependency violations (1 errors, 2 warnings). 10 modules, 20 dependencies cruised.
‼ 4 known violations ignored. Run with --no-ignore-known to see them.
`),
      {
        modules: 10,
        dependencies: 20,
        known: 4,
        violations: { "no-circular": 2, "no-orphans": 1 },
      },
    );
  });

  it("parses the time formats of ps", () => {
    equal(parsePsTime("1:02.50"), 62.5);
    equal(parsePsTime("01:02:03"), 3723);
    equal(parsePsTime("1-00:00:01"), 86_401);
  });
});
