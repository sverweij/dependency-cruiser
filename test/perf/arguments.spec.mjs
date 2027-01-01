import { deepEqual, throws } from "node:assert/strict";
import { validateArguments } from "../../tools/perf/arguments.mjs";

const VALUES = {
  scenario: "main",
  pairs: "20",
  "time-budget": "15",
  confidence: "0.95",
  quick: false,
};

describe("[U] tools/perf/arguments", () => {
  it("converts valid numeric options", () => {
    deepEqual(validateArguments(VALUES), {
      ...VALUES,
      pairs: 20,
      timeBudget: 900_000,
      confidence: 0.95,
    });
  });

  it("rejects invalid scenarios and pair counts", () => {
    throws(
      () => validateArguments({ ...VALUES, scenario: "missing" }),
      /Unknown scenario/,
    );
    for (const pairs of ["NaN", "Infinity", "-1", "1.5", "0"]) {
      throws(
        () => validateArguments({ ...VALUES, pairs }),
        /--pairs must be a positive integer/,
      );
    }
  });

  it("rejects invalid time budgets and confidence levels", () => {
    for (const timeBudget of ["NaN", "Infinity", "-1", "0", "1e308"]) {
      throws(
        () => validateArguments({ ...VALUES, "time-budget": timeBudget }),
        /--time-budget must be a finite positive number/,
      );
    }
    for (const confidence of ["NaN", "Infinity", "-1", "0", "1", "2"]) {
      throws(
        () => validateArguments({ ...VALUES, confidence }),
        /--confidence must be greater than 0 and less than 1/,
      );
    }
  });
});
