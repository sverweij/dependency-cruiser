import { deepEqual, equal, notEqual, ok } from "node:assert/strict";
import {
  buildCorpus,
  hashCorpus,
  LEGACY_MODULES,
  SHARED_MODULES,
} from "../../tools/perf/corpus/generate.mjs";

const PARAMETERS = {
  seed: 1,
  modules: 600,
  dependencies: 4,
  medianLines: 10,
  clusters: [[5, 3]],
};

describe("[U] tools/perf/corpus", () => {
  it("generates the same corpus for the same parameters", () => {
    equal(
      hashCorpus(buildCorpus(PARAMETERS)),
      hashCorpus(buildCorpus(PARAMETERS)),
    );
  });

  it("generates another corpus for another seed", () => {
    notEqual(
      hashCorpus(buildCorpus(PARAMETERS)),
      hashCorpus(buildCorpus({ ...PARAMETERS, seed: 2 })),
    );
  });

  it("generates the requested modules, mostly typescript", () => {
    const lSources = [...buildCorpus(PARAMETERS).keys()].filter(
      (pName) => pName.startsWith("src/") && pName !== "src/app/main.ts",
    );
    const lTypeScript = lSources.filter((pName) => /[.]tsx?$/.test(pName));

    equal(lSources.length, PARAMETERS.modules);
    ok(lTypeScript.length > 0.8 * lSources.length);
    ok(lTypeScript.length < lSources.length);
    ok(lSources.length > SHARED_MODULES + LEGACY_MODULES);
  });

  it("has cycles, a third of them build time only", () => {
    const lFiles = buildCorpus(PARAMETERS);
    // ring closing edges point from a module to one with a higher number
    const lClosing = [...lFiles].flatMap(([pName, pContent]) => {
      const lFrom = Number(/m(\d+)\D*$/.exec(pName)?.[1]);

      return pContent
        .split("\n")
        .filter((pLine) => Number(/\/m(\d+)[^/]*";$/.exec(pLine)?.[1]) > lFrom);
    });

    equal(lClosing.length, 3);
    equal(
      lClosing.filter((pLine) => pLine.startsWith("import type")).length,
      1,
    );
  });

  it("throws when the clusters don't fit", () => {
    let lError = null;
    try {
      buildCorpus({ ...PARAMETERS, clusters: [[1000, 1]] });
    } catch (pError) {
      lError = pError;
    }
    deepEqual(
      lError?.message,
      "Cycle clusters don't fit in the requested module count",
    );
  });
});
