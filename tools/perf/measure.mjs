/** Runs dependency-cruiser once and collects everything measurable about it */
import { execFile, spawn } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseInvariants, parsePsTime, parseSteps } from "./parse.mjs";

const SAMPLE_INTERVAL = 500;
const MAX_OLD_SPACE_SIZE = 8192;
const PROBE = pathToFileURL(join(import.meta.dirname, "probe.mjs")).href;

/**
 * The native typescript compiler runs in a child process, which node's own
 * resource usage doesn't include => sample it with ps (not available on windows)
 */
export function sampleChildren(pParentId, pUsage, pExecFile = execFile) {
  return new Promise((pResolve) => {
    pExecFile("ps", ["-axo", "ppid=,pid=,rss=,time="], (pError, pOutput) => {
      if (pError) {
        pResolve();
        return;
      }
      let lRss = 0;

      for (const lLine of pOutput.split("\n")) {
        const [lParent, lId, lChildRss, lTime] = lLine.trim().split(/\s+/);
        if (Number(lParent) === pParentId && lTime) {
          lRss += Number(lChildRss) * 1024;
          pUsage.cpu.set(lId, parsePsTime(lTime));
        }
      }
      pUsage.maxRss = Math.max(pUsage.maxRss, lRss);
      pResolve();
    });
  });
}

function runProcess(pArguments, pOptions) {
  return new Promise((pResolve, pReject) => {
    const lStart = process.hrtime.bigint();
    const lChild = spawn(process.execPath, pArguments, pOptions);
    const lUsage = { cpu: new Map(), maxRss: 0 };
    let lSampleInFlight = null;
    const lSampler = setInterval(() => {
      if (!lSampleInFlight) {
        lSampleInFlight = sampleChildren(lChild.pid, lUsage).finally(() => {
          lSampleInFlight = null;
        });
      }
    }, SAMPLE_INTERVAL);
    let lStderr = "";

    lChild.stderr.setEncoding("utf8");
    lChild.stderr.on("data", (pChunk) => {
      lStderr += pChunk;
    });
    lChild.on("error", pReject);
    lChild.on("close", async (pCode, pSignal) => {
      clearInterval(lSampler);
      await lSampleInFlight;
      pResolve({
        code: pCode,
        signal: pSignal,
        stderr: lStderr,
        wall: Number(process.hrtime.bigint() - lStart) / 1e9,
        compilerCpu: [...lUsage.cpu.values()].reduce((pA, pB) => pA + pB, 0),
        compilerMaxRss: lUsage.maxRss,
      });
    });
  });
}

/**
 * @param {object} pOptions
 * @param {string} pOptions.install - directory with the dependency-cruiser to run
 * @param {string} pOptions.corpus - directory with the code to cruise
 * @param {{outputType: string}} pOptions.scenario
 * @param {boolean=} pOptions.ignoreKnown
 * @param {number=} pOptions.timeout - in ms
 * @returns {Promise<object>} one sample
 */
export async function measure({
  install,
  corpus,
  scenario,
  ignoreKnown = true,
  timeout = 600_000,
}) {
  const lProbeFile = join(corpus, "..", "probe.json");
  const lReportFile = join(corpus, "..", "report.txt");

  rmSync(lProbeFile, { force: true });
  rmSync(lReportFile, { force: true });
  const lRun = await runProcess(
    [
      `--max-old-space-size=${MAX_OLD_SPACE_SIZE}`,
      "--import",
      PROBE,
      join(install, "bin", "dependency-cruiser.mjs"),
      "src",
      "--config",
      ".dependency-cruiser.json",
      "--no-cache",
      ...(ignoreKnown ? ["--ignore-known", "known-violations.json"] : []),
      "--output-type",
      scenario.outputType,
      "--output-to",
      lReportFile,
      "--progress",
      "ndjson",
    ],
    {
      cwd: corpus,
      timeout,
      stdio: ["ignore", "ignore", "pipe"],
      env: {
        // oxlint-disable-next-line node/no-process-env
        ...process.env,
        NODE_OPTIONS: "",
        NO_COLOR: "1",
        LANG: "en_US.UTF-8",
        PERF_PROBE_FILE: lProbeFile,
      },
    },
  );

  if (lRun.code !== 0 || /^\s*ERROR:/m.test(lRun.stderr)) {
    throw new Error(
      `dependency-cruiser failed (${lRun.signal ?? `exit ${lRun.code}`}):\n${lRun.stderr
        .split("\n")
        .filter((pLine) => !pLine.startsWith("{"))
        .join("\n")
        .slice(-2000)}`,
    );
  }
  const lProbe = JSON.parse(readFileSync(lProbeFile, "utf8"));

  return {
    totals: {
      wall: lRun.wall,
      cpu: lProbe.user + lProbe.system + lRun.compilerCpu,
      maxRss: lProbe.maxRss,
      user: lProbe.user,
      system: lProbe.system,
      compilerCpu: lRun.compilerCpu,
      compilerMaxRss: lRun.compilerMaxRss,
      gcCount: lProbe.gcCount,
      gcTime: lProbe.gcTime,
      majorPageFaults: lProbe.majorPageFaults,
      involuntaryContextSwitches: lProbe.involuntaryContextSwitches,
    },
    steps: parseSteps(lRun.stderr, lProbe.uptime),
    invariants: parseInvariants(readFileSync(lReportFile, "utf8")),
  };
}
