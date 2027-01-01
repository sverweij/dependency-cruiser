/**
 * After adding or changing a scenario, run
 * `node --run=perf -- --scenario <name> --update-corpus` to record its corpus
 * hash, expected counts and baseline.
 */
export const SCENARIOS = {
  main: {
    description: "17k modules, no cache, native typescript, baseline of 100",
    corpus: {
      seed: 1,
      modules: 17_000,
      dependencies: 5.75,
      medianLines: 60,
      clusters: [
        [2, 250],
        [3, 120],
        [5, 50],
        [10, 16],
        [25, 3],
        [50, 1],
      ],
    },
    outputType: "err",
  },
  "cycle-stress": {
    description: "small corpus with large cycle clusters",
    corpus: {
      seed: 2,
      modules: 4000,
      dependencies: 5,
      medianLines: 30,
      clusters: [[300, 4]],
    },
    outputType: "err",
  },
};

export const DEFAULT_SCENARIO = "main";
