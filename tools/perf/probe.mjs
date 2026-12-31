/**
 * Preloaded (--import) into the measured process to record process totals
 * without needing anything from the version of dependency-cruiser under test.
 */
import { writeFileSync } from "node:fs";
import { PerformanceObserver } from "node:perf_hooks";

const lGc = { count: 0, duration: 0 };

function addEntries(pEntries) {
  for (const lEntry of pEntries) {
    lGc.count += 1;
    lGc.duration += lEntry.duration;
  }
}

const lObserver = new PerformanceObserver((pList) => {
  addEntries(pList.getEntries());
});
lObserver.observe({ entryTypes: ["gc"] });

process.on("exit", () => {
  addEntries(lObserver.takeRecords());
  const { user, system } = process.cpuUsage();
  const { maxRSS, majorPageFault, involuntaryContextSwitches } =
    process.resourceUsage();

  writeFileSync(
    // oxlint-disable-next-line node/no-process-env
    process.env.PERF_PROBE_FILE,
    JSON.stringify({
      uptime: process.uptime(),
      user: user / 1e6,
      system: system / 1e6,
      maxRss: maxRSS * 1024,
      gcCount: lGc.count,
      gcTime: lGc.duration / 1000,
      majorPageFaults: majorPageFault,
      involuntaryContextSwitches,
    }),
  );
});
