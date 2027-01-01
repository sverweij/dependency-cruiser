# Performance non-regression test

Compares the working tree with a git ref on a synthetic code base. Both sides
run alternately on the same machine, so no baseline numbers need to be stored.

```sh
node --run=perf              # compare with the merge base of HEAD and main
node --run=perf -- --ref v18.8.0
node --run=perf:aa           # working tree against itself: noise level check
node --run=perf -- --help
```

The ref must be v18.8.0 or later: older versions don't support the native
typescript compiler the scenarios use. Only one run at a time: runs share
`.perf/`. A lock prevents concurrent runs, including when its owner cannot be
identified. After an interrupted run, SIGINT, SIGTERM and SIGHUP wait for the
current operation to finish before releasing the lock. After an uncatchable
termination or crash, verify no performance run is active, then remove
`.perf/lock` manually. Never remove the lock while a run is active.

`--scenario` must name a scenario from the list below; `--pairs` must be a
positive integer; `--time-budget` must be finite and positive; and
`--confidence` must be strictly between 0 and 1. Invalid arguments exit with
code 2 before setup begins.

The first run installs dependencies and the native typescript compiler for both
sides (into `.perf/`, needs network or a filled npm cache); after that it works
off line as long as `package-lock.json` doesn't change.

Plug in the power adapter and close other programs while measuring. A default
run takes about 12 minutes.

## Outcome

In `.perf/results/<timestamp>/`:

- `report.html`: stacked bar charts per step, memory charts
- `summary.md`: verdict, noise and numbers
- `samples.ndjson`: all raw measurements

Exit code: `0` pass, `1` regression, `2` inconclusive or invalid. `node --run`
reports any failure as `1`; call `node tools/perf/run.mjs` directly to tell them
apart (e.g. on CI).

### Gates

Only totals decide. Per step numbers are for finding where time and memory go.

| metric | what                                       | threshold |
| ------ | ------------------------------------------ | --------- |
| wall   | elapsed time of the process                | +5%       |
| cpu    | user + system, including the compiler      | +5%       |
| maxRss | peak resident set size of the node process | +10%      |

For each, the median of the candidate/reference ratios of the pairs gets a
bootstrap confidence interval (default 95%) and a Wilcoxon signed rank p value.

- **regression**: the whole interval is above 0% and the median above threshold
- **improvement**: the whole interval is below 0%
- **pass**: the whole interval is below the threshold
- **inconclusive**: anything else (or fewer than 6 pairs)

_Noise_ shows per side the coefficient of variation, median absolute deviation,
drift between the first and second half, outliers and the change the run could
detect (half the width of the confidence interval).

### Good to know

- Per step user and system time are those of the node process only. The native
  typescript compiler runs in a child process; its cpu time and memory are
  sampled with `ps` (not on windows) into `compilerCpu` and `compilerMaxRss`.
  Samples already in progress are awaited before totals are returned, but `ps`
  cannot report compiler processes that exited between samples; these metrics
  can therefore undercount CPU and peak RSS, especially for short-lived processes.
- Steps and their metrics come from `--progress ndjson`. Older refs don't report
  their last step; its time shows as `after last step`.
- Runs where the output (modules, dependencies, violations per rule) differs
  from `corpus/manifest.json` are invalid. When the change in output is
  intended, or an older ref behaves differently, use `--allow-output-change`.
  Mind that the sides then don't necessarily do the same work.

## Corpus and scenarios

The code base gets generated from the parameters in `scenarios.mjs` (~90%
TypeScript, rules in `corpus/rules.cjs`, baseline of 100 known violations).
The manifest has a hash of the generated files, so it can't change unnoticed.

After changing the generator, rules or parameters, run for each scenario:

```sh
node --run=perf -- --scenario <name> --update-corpus
```

- `main`: 17k modules, 100k dependencies, many small cycle clusters
- `cycle-stress`: 4k modules with cycle clusters of 300 modules

## Not (yet) covered

Dirty and clean content cache, `swc` and classic typescript, `focus`/`reaches`,
CPU and memory profiling, leak detection, running on CI.
