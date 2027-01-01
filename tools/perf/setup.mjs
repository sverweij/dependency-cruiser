/**
 * Builds an isolated install for each side of a comparison, so both run with
 * the same (native) typescript compiler and only their own sources & lock file.
 */
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

export const TYPESCRIPT_VERSION = "7.1.2";
const SOURCE_ENTRIES = ["bin", "src", "package.json", "package-lock.json"];

function installDependencies(pSideDirectory, pPerfDirectory) {
  const lKey = createHash("sha256")
    .update(readFileSync(join(pSideDirectory, "package-lock.json")))
    .update(TYPESCRIPT_VERSION)
    .digest("hex")
    .slice(0, 16);
  const lDirectory = join(pPerfDirectory, "dependencies", lKey);
  const lDone = join(lDirectory, ".complete");

  if (!existsSync(lDone)) {
    rmSync(lDirectory, { recursive: true, force: true });
    mkdirSync(lDirectory, { recursive: true });
    cpSync(
      join(pSideDirectory, "package-lock.json"),
      join(lDirectory, "package-lock.json"),
    );
    // typescript is a devDependency, which --omit=dev would leave out
    const { devDependencies: _devDependencies, ...lManifest } = JSON.parse(
      readFileSync(join(pSideDirectory, "package.json"), "utf8"),
    );
    writeFileSync(
      join(lDirectory, "package.json"),
      JSON.stringify(lManifest, null, 2),
    );
    execFileSync(
      "npm",
      [
        "install",
        "--no-save",
        "--package-lock=false",
        "--omit=dev",
        "--legacy-peer-deps",
        "--ignore-scripts",
        "--prefer-offline",
        "--no-audit",
        "--no-fund",
        `typescript@${TYPESCRIPT_VERSION}`,
      ],
      {
        cwd: lDirectory,
        stdio: ["ignore", "ignore", "inherit"],
        shell: process.platform === "win32",
      },
    );
    writeFileSync(lDone, "");
  }
  return join(lDirectory, "node_modules");
}

// the typescript facade silently falls back when the native compiler doesn't run
function assertNativeTypeScript(pSideDirectory) {
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      "import ts from '#utl/typescript-facade.mjs'; if (!ts || !ts.isNative) throw new Error('the native typescript compiler is not in use');",
    ],
    { cwd: pSideDirectory, stdio: ["ignore", "ignore", "inherit"] },
  );
}

let lInterrupt = null;

/** Throws after an interrupted phase has finished using shared files. */
export function assertNotInterrupted() {
  if (lInterrupt) {
    throw new Error(`Performance run interrupted by ${lInterrupt}`);
  }
}

/**
 * Runs share installs and corpora, so only one can be active at a time.
 *
 * @param {string} pPerfDirectory
 * @throws {Error} when a lock already exists
 */
export function acquireLock(pPerfDirectory) {
  const lLock = join(pPerfDirectory, "lock");
  const lToken = `${process.pid} ${randomUUID()}`;

  mkdirSync(pPerfDirectory, { recursive: true });
  try {
    writeFileSync(lLock, lToken, { flag: "wx" });
  } catch (pError) {
    if (pError.code !== "EEXIST") {
      throw pError;
    }
    throw new Error(
      `A performance lock exists at ${lLock}. If no performance run is active, remove it manually and retry.`,
    );
  }
  process.on("exit", () => {
    try {
      if (readFileSync(lLock, "utf8") === lToken) {
        rmSync(lLock);
      }
    } catch (pError) {
      if (pError.code !== "ENOENT") {
        throw pError;
      }
    }
  });
  for (const [lSignal, lCode] of [
    ["SIGINT", 130],
    ["SIGTERM", 143],
    ...(process.platform === "win32" ? [] : [["SIGHUP", 129]]),
  ]) {
    process.on(lSignal, () => {
      lInterrupt ??= lSignal;
      process.exitCode = lCode;
    });
  }
}

/**
 * @param {string} pRef - git ref
 * @param {string} pRoot - root of the git repository
 * @throws {Error} when the ref doesn't exist or can't use native typescript
 */
export function assertComparableRef(pRef, pRoot) {
  const lGit = (...pArguments) =>
    execFileSync("git", pArguments, { cwd: pRoot, encoding: "utf8" });

  lGit("rev-parse", "--verify", `${pRef}^{commit}`);
  if (!lGit("ls-tree", pRef, "--", "src/utl/typescript-facade.mjs")) {
    throw new Error(
      `Can't compare with '${pRef}': it doesn't support the native typescript compiler. Use v18.8.0 or later.`,
    );
  }
}

/**
 * @param {object} pOptions
 * @param {string} pOptions.name - "reference" or "candidate"
 * @param {string|null} pOptions.ref - git ref; null for the working tree
 * @param {string} pOptions.root - root of the git repository
 * @param {string} pOptions.perfDirectory
 * @returns {string} directory with the install
 */
export function prepareSide({ name, ref, root, perfDirectory }) {
  const lDirectory = join(perfDirectory, "installs", name);

  rmSync(lDirectory, { recursive: true, force: true });
  mkdirSync(lDirectory, { recursive: true });
  if (ref) {
    const lArchive = execFileSync(
      "git",
      ["archive", "--format=tar", ref, "--", ...SOURCE_ENTRIES],
      { cwd: root, maxBuffer: 2 ** 28 },
    );
    execFileSync("tar", ["-x", "-C", lDirectory], { input: lArchive });
  } else {
    for (const lEntry of SOURCE_ENTRIES) {
      cpSync(join(root, lEntry), join(lDirectory, lEntry), { recursive: true });
    }
  }
  symlinkSync(
    installDependencies(lDirectory, perfDirectory),
    join(lDirectory, "node_modules"),
    "junction",
  );
  assertNativeTypeScript(lDirectory);
  return lDirectory;
}
