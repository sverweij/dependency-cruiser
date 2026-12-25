import { deepEqual, equal, ok } from "node:assert/strict";
import analyze from "#analyze/index.mjs";

describe("[I] analyze - known folder violations", () => {
  const lKnownViolation = {
    type: "folder",
    from: "src/a",
    to: "src/b",
    rule: { name: "no-a-to-b", severity: "error" },
  };

  for (const { title, knownViolations, ignoreKnown, expectedSeverity } of [
    {
      title: "ignores a matching folder baseline by default",
      knownViolations: [lKnownViolation],
      expectedSeverity: "ignore",
    },
    {
      title: "ignores a matching folder baseline when explicitly enabled",
      knownViolations: [lKnownViolation],
      ignoreKnown: true,
      expectedSeverity: "ignore",
    },
    {
      title: "keeps a matching folder violation when ignoring is disabled",
      knownViolations: [lKnownViolation],
      ignoreKnown: false,
      expectedSeverity: "error",
    },
    {
      title: "does not ignore a folder violation absent from the baseline",
      knownViolations: [{ ...lKnownViolation, to: "src/other" }],
      expectedSeverity: "error",
    },
  ]) {
    it(title, () => {
      const lResult = analyze(
        [
          {
            source: "src/a/index.js",
            dependencies: [
              {
                resolved: "src/b/index.js",
                module: "../b/index.js",
                dependencyTypes: ["local"],
              },
            ],
          },
          { source: "src/b/index.js", dependencies: [] },
        ],
        {
          metrics: true,
          ruleSet: {
            forbidden: [
              {
                name: "no-a-to-b",
                severity: "error",
                scope: "folder",
                from: { path: "^src/a$" },
                to: { path: "^src/b$" },
              },
            ],
          },
          knownViolations,
          ignoreKnown,
        },
        ["src"],
      );

      const lFolder = lResult.folders.find(({ name }) => name === "src/a");
      ok(lFolder);
      const lDependency = lFolder.dependencies.find(
        ({ name }) => name === "src/b",
      );
      ok(lDependency);
      equal(lDependency.valid, false);
      deepEqual(lDependency.rules, [
        { name: "no-a-to-b", severity: expectedSeverity },
      ]);
      deepEqual(lResult.summary.violations, [
        {
          ...lKnownViolation,
          rule: { name: "no-a-to-b", severity: expectedSeverity },
        },
      ]);
      equal(lResult.summary.ignore, expectedSeverity === "ignore" ? 1 : 0);
      equal(lResult.summary.error, expectedSeverity === "error" ? 1 : 0);
      equal(
        lResult.summary.advisedExitCode,
        expectedSeverity === "error" ? 1 : 0,
      );
    });
  }
});
