/**
 * Performance non-regression test: compares the working tree with a git ref on
 * a synthetic code base. See README.md in this folder.
 *
 * exit codes: 0 pass, 1 regression, 2 inconclusive or invalid
 */
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { availableParallelism, cpus, loadavg, totalmem } from "node:os";
import { join, resolve } from "node:path";
import { setImmediate as yieldToSignals } from "node:timers/promises";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { buildCorpus, hashCorpus, writeCorpus } from "./corpus/generate.mjs";
import { validateArguments } from "./arguments.mjs";
import { measure } from "./measure.mjs";
import { createRandom } from "./random.mjs";
import { summarize, toHtml, toMarkdown } from "./report.mjs";
import { DEFAULT_SCENARIO, SCENARIOS } from "./scenarios.mjs";
import {
  acquireLock,
  assertComparableRef,
  assertNotInterrupted,
  prepareSide,
  TYPESCRIPT_VERSION,
} from "./setup.mjs";

const ROOT = resolve(import.meta.dirname, "../..");
const PERF_DIRECTORY = join(ROOT, ".perf");
const MANIFEST = join(import.meta.dirname, "corpus", "manifest.json");
const BASELINE_SIZE = 100;
const EXIT_CODES = { pass: 0, regression: 1, inconclusive: 2 };

const HELP = `Usage: node --run=perf -- [options]

  --ref <git ref>       compare with this (default: merge base of HEAD and main)
  --aa                  compare the working tree with itself
  --scenario <name>     ${Object.keys(SCENARIOS).join(", ")} (default: ${DEFAULT_SCENARIO})
  --pairs <n>           number of measurement pairs (default: 20)
  --time-budget <min>   stop adding pairs after this long (default: 15)
  --confidence <level>  of the confidence intervals (default: 0.95)
  --quick               3 pairs, smoke test; never gives a verdict
  --allow-output-change accept differences in violations or counts
  --setup-only          prepare installs & corpus, don't measure
  --update-corpus       record hash, counts and baseline after a corpus change
`;

function getArguments() {
  const { values } = parseArgs({
    options: {
      ref: { type: "string" },
      aa: { type: "boolean", default: false },
      scenario: { type: "string", default: DEFAULT_SCENARIO },
      pairs: { type: "string", default: "20" },
      "time-budget": { type: "string", default: "15" },
      confidence: { type: "string", default: "0.95" },
      quick: { type: "boolean", default: false },
      "allow-output-change": { type: "boolean", default: false },
      "setup-only": { type: "boolean", default: false },
      "update-corpus": { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });

  if (values.help) {
    process.stdout.write(HELP);
    process.exit(0);
  }
  return validateArguments(values);
}

const git = (...pArguments) =>
  execFileSync("git", pArguments, { cwd: ROOT, encoding: "utf8" }).trim();

const log = (pMessage) => process.stderr.write(`${pMessage}\n`);

async function checkInterruption() {
  await yieldToSignals();
  assertNotInterrupted();
}

const readManifest = () =>
  existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, "utf8")) : {};

const getBaselineFile = (pName) =>
  join(import.meta.dirname, "corpus", `baseline-${pName}.json`);

function getCorpus(pName, pUpdate) {
  const lDirectory = join(PERF_DIRECTORY, "corpus", pName, "code");
  const lFiles = buildCorpus(SCENARIOS[pName].corpus);
  const lHash = hashCorpus(lFiles);
  const lExpected = readManifest()[pName];

  if (!pUpdate && lExpected?.hash !== lHash) {
    throw new Error(
      `The '${pName}' corpus doesn't match the manifest. Run with --update-corpus if the change is intentional`,
    );
  }
  writeCorpus(lFiles, lDirectory);
  if (!pUpdate) {
    writeFileSync(
      join(lDirectory, "known-violations.json"),
      readFileSync(getBaselineFile(pName)),
    );
  }
  return { directory: lDirectory, hash: lHash, expected: lExpected };
}

async function updateCorpus(pName, pCorpus, pInstall) {
  log("Recording baseline and expected counts");
  const lAll = join(pCorpus.directory, "all-violations.json");

  execFileSync(
    process.execPath,
    [
      join(pInstall, "bin", "dependency-cruiser.mjs"),
      "src",
      "--config",
      ".dependency-cruiser.json",
      "--no-cache",
      "--output-type",
      "baseline",
      "--output-to",
      lAll,
    ],
    { cwd: pCorpus.directory, stdio: ["ignore", "ignore", "inherit"] },
  );
  await checkInterruption();
  const lViolations = JSON.parse(readFileSync(lAll, "utf8"));
  const lStride = Math.max(1, Math.floor(lViolations.length / BASELINE_SIZE));
  const lBaseline = `${JSON.stringify(
    lViolations
      .filter((_, pIndex) => pIndex % lStride === 0)
      .slice(0, BASELINE_SIZE),
    null,
    2,
  )}\n`;

  writeFileSync(getBaselineFile(pName), lBaseline);
  writeFileSync(join(pCorpus.directory, "known-violations.json"), lBaseline);
  const { invariants } = await measure({
    install: pInstall,
    corpus: pCorpus.directory,
    scenario: SCENARIOS[pName],
  });
  assertNotInterrupted();
  writeFileSync(
    MANIFEST,
    `${JSON.stringify({ ...readManifest(), [pName]: { hash: pCorpus.hash, ...invariants } }, null, 2)}\n`,
  );
  log(JSON.stringify(invariants, null, 2));
}

function preflight() {
  const lWarnings = [];
  const [lLoad] = loadavg();

  if (lLoad > availableParallelism() / 4) {
    lWarnings.push(`load average is ${lLoad.toFixed(1)}; close other programs`);
  }
  if (totalmem() < 8 * 2 ** 30) {
    lWarnings.push("less than 8 GiB of memory");
  }
  if (process.platform === "darwin") {
    const lPmset = (...pArguments) =>
      execFileSync("pmset", pArguments, { encoding: "utf8" });

    if (!lPmset("-g", "batt").includes("AC Power")) {
      lWarnings.push("running on battery power");
    }
    if (/lowpowermode\s+1/.test(lPmset("-g"))) {
      lWarnings.push("low power mode is on");
    }
  }
  return lWarnings;
}

// blocks of two pairs, one in AB and one in BA order, in random order
function getOrder(pPair, pRandom, pState) {
  if (pPair % 2 === 0) {
    pState.first = pRandom() < 0.5 ? "reference" : "candidate";
  } else {
    pState.first = pState.first === "reference" ? "candidate" : "reference";
  }
  return pState.first === "reference"
    ? ["reference", "candidate"]
    : ["candidate", "reference"];
}

async function collect(pOptions, pInstalls, pCorpus, pResultDirectory) {
  const lScenario = SCENARIOS[pOptions.scenario];
  const lStart = Date.now();
  const lRandom = createRandom(lStart);
  const lState = {};
  const lSamples = [];
  const run = async (pSide) => {
    const lResult = await measure({
      install: pInstalls[pSide],
      corpus: pCorpus.directory,
      scenario: lScenario,
    });
    assertNotInterrupted();
    return lResult;
  };

  log("Warming up");
  // fail on unexpected output before spending the time on measuring
  assertInvariants(
    [
      { side: "reference", ...(await run("reference")) },
      { side: "candidate", ...(await run("candidate")) },
    ],
    pCorpus,
    pOptions["allow-output-change"],
  );
  const lMeasureStart = Date.now();

  for (let lPair = 0; lPair < pOptions.pairs; lPair++) {
    if (lPair > 0 && lPair % 2 === 0) {
      const lBlockTime = ((Date.now() - lMeasureStart) / lPair) * 2;
      if (Date.now() - lStart + lBlockTime > pOptions.timeBudget) {
        log(`Time budget reached after ${lPair} pairs`);
        break;
      }
    }
    for (const lSide of getOrder(lPair, lRandom, lState)) {
      // measurements must not overlap
      // oxlint-disable-next-line no-await-in-loop
      const lSample = { side: lSide, pair: lPair, ...(await run(lSide)) };
      lSamples.push(lSample);
      appendFileSync(
        join(pResultDirectory, "samples.ndjson"),
        `${JSON.stringify(lSample)}\n`,
      );
      log(
        `pair ${lPair + 1}/${pOptions.pairs} ${lSide}: ${lSample.totals.wall.toFixed(2)} s, ${(lSample.totals.maxRss / 2 ** 20).toFixed(0)} MiB`,
      );
    }
  }
  return lSamples;
}

function assertInvariants(pSamples, pCorpus, pAllowChange) {
  for (const lSide of ["reference", "candidate"]) {
    const [lFirst, ...lRest] = pSamples.filter(({ side }) => side === lSide);

    if (
      lRest.some(
        ({ invariants }) => !isDeepStrictEqual(invariants, lFirst.invariants),
      )
    ) {
      throw new Error(`Output of the ${lSide} differs between runs`);
    }
    const { hash: _hash, ...lExpected } = pCorpus.expected;
    if (!pAllowChange && !isDeepStrictEqual(lFirst.invariants, lExpected)) {
      throw new Error(
        `Output of the ${lSide} differs from the manifest (use --allow-output-change if intended):\n${JSON.stringify(lFirst.invariants, null, 2)}`,
      );
    }
  }
}

async function main() {
  const lOptions = getArguments();
  let lReference = null;

  if (!lOptions.aa && !lOptions["update-corpus"]) {
    lReference = lOptions.ref ?? git("merge-base", "HEAD", "main");
    assertComparableRef(lReference, ROOT);
  }
  acquireLock(PERF_DIRECTORY);
  await checkInterruption();
  log("Preparing installs");
  const lInstalls = {
    candidate: prepareSide({
      name: "candidate",
      ref: null,
      root: ROOT,
      perfDirectory: PERF_DIRECTORY,
    }),
  };
  await checkInterruption();
  log(`Generating the '${lOptions.scenario}' corpus`);
  const lCorpus = getCorpus(lOptions.scenario, lOptions["update-corpus"]);
  await checkInterruption();

  if (lOptions["update-corpus"]) {
    await updateCorpus(lOptions.scenario, lCorpus, lInstalls.candidate);
    assertNotInterrupted();
    return 0;
  }
  lInstalls.reference = prepareSide({
    name: "reference",
    ref: lReference,
    root: ROOT,
    perfDirectory: PERF_DIRECTORY,
  });
  await checkInterruption();
  if (lOptions["setup-only"]) {
    return 0;
  }

  const lWarnings = preflight();
  lWarnings.forEach((pWarning) => log(`WARNING: ${pWarning}`));
  const lResultDirectory = join(
    PERF_DIRECTORY,
    "results",
    new Date().toISOString().replaceAll(":", "-"),
  );
  mkdirSync(lResultDirectory, { recursive: true });

  const lSamples = await collect(
    lOptions,
    lInstalls,
    lCorpus,
    lResultDirectory,
  );
  assertInvariants(lSamples, lCorpus, lOptions["allow-output-change"]);

  const lSummary = summarize(lSamples, lOptions);
  if (lOptions.quick) {
    lSummary.verdict = "inconclusive";
  }
  const lMarkdown = toMarkdown(lSummary, {
    scenario: lOptions.scenario,
    reference: lReference
      ? `${lOptions.ref ?? "merge base"} (${git("rev-parse", "--short", lReference)})`
      : "working tree",
    candidate: `working tree on ${git("rev-parse", "--short", "HEAD")}${git("status", "--porcelain") ? " + local changes" : ""}`,
    machine: `${cpus()[0].model}, ${availableParallelism()} cores, ${(totalmem() / 2 ** 30).toFixed(0)} GiB, ${process.platform}, node ${process.version}, typescript ${TYPESCRIPT_VERSION}`,
    warnings: lWarnings,
  });

  writeFileSync(join(lResultDirectory, "summary.md"), lMarkdown);
  writeFileSync(
    join(lResultDirectory, "report.html"),
    toHtml(lSummary, lMarkdown),
  );
  process.stdout.write(`${lMarkdown}\nResults in ${lResultDirectory}\n`);
  return EXIT_CODES[lSummary.verdict];
}

try {
  process.exitCode = await main();
} catch (pError) {
  process.stderr.write(`\nERROR: ${pError.message}\n`);
  process.exitCode ||= EXIT_CODES.inconclusive;
}
