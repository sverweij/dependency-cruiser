import { equal, throws } from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { acquireLock } from "../../tools/perf/setup.mjs";

const SETUP = pathToFileURL(resolve("tools/perf/setup.mjs")).href;

function startOwner(pDirectory, pBody) {
  const lChild = spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import { acquireLock, assertNotInterrupted } from ${JSON.stringify(SETUP)};
    acquireLock(${JSON.stringify(pDirectory)});
    process.stdout.write("ready\\n");
    ${pBody}
  `,
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  const lReady = new Promise((pResolve, pReject) => {
    lChild.stdout.once("data", pResolve);
    lChild.once("error", pReject);
    lChild.once("exit", (pCode) =>
      pReject(new Error(`owner exited: ${pCode}`)),
    );
  });
  const lExit = new Promise((pResolve, pReject) => {
    lChild.once("error", pReject);
    lChild.once("exit", (pCode, pSignal) =>
      pResolve({ code: pCode, signal: pSignal }),
    );
  });
  return { child: lChild, ready: lReady, exit: lExit };
}

describe("[U] tools/perf/setup lock", () => {
  let lDirectory;
  beforeEach(() => {
    lDirectory = mkdtempSync(resolve(".perf-lock-test-"));
  });
  afterEach(() => {
    rmSync(lDirectory, { recursive: true, force: true });
  });

  for (const lContents of ["", "999999999", "not a pid"]) {
    it(`refuses existing lock ${JSON.stringify(lContents)} without modifying it`, () => {
      const lLock = join(lDirectory, "lock");
      writeFileSync(lLock, lContents);
      throws(() => acquireLock(lDirectory), /remove it manually/);
      equal(readFileSync(lLock, "utf8"), lContents);
    });
  }

  it("refuses a concurrent owner and preserves a replacement on exit", async () => {
    const lOwner = startOwner(lDirectory, "setTimeout(() => {}, 400);");
    await lOwner.ready;
    const lLock = join(lDirectory, "lock");
    const lOriginal = readFileSync(lLock, "utf8");
    throws(() => acquireLock(lDirectory), /remove it manually/);
    equal(readFileSync(lLock, "utf8"), lOriginal);
    writeFileSync(lLock, "replacement");
    equal((await lOwner.exit).code, 0);
    equal(readFileSync(lLock, "utf8"), "replacement");
  });

  it("keeps the lock until an interrupted operation completes, then releases it", async function () {
    if (process.platform === "win32") this.skip();
    const lOwner = startOwner(
      lDirectory,
      `
      setTimeout(() => { try { assertNotInterrupted(); } catch {} }, 500);
    `,
    );
    await lOwner.ready;
    lOwner.child.kill("SIGINT");
    await new Promise((pResolve) => setTimeout(pResolve, 100));
    throws(() => acquireLock(lDirectory), /remove it manually/);
    equal((await lOwner.exit).code, 130);
    const lNext = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
      import { acquireLock } from ${JSON.stringify(SETUP)};
      acquireLock(${JSON.stringify(lDirectory)});
    `,
      ],
      { encoding: "utf8" },
    );
    equal(lNext.status, 0, lNext.stderr);
  });
});
