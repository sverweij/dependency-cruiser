import { deepEqual, equal, notDeepStrictEqual, ok } from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { validate as validateCruiseResult } from "#schema/cruise-result.validate.mjs";
import Cache from "#cache/cache.mjs";
import cruise from "#main/cruise.mjs";

const CACHE_FOLDER =
  "test/main/__mocks__/cache/node_modules/.cache/dependency-cruiser";

describe("[E] main.cruise - cache", () => {
  beforeEach("clean the cache", () => {
    rmSync(CACHE_FOLDER, { force: true, recursive: true });
  });
  after("clean the cache", () => {
    rmSync(CACHE_FOLDER, { force: true, recursive: true });
  });

  it("cruising fills the cache", async () => {
    const lResult = await cruise(
      ["test/main/__mocks__/cache"],
      {
        cache: CACHE_FOLDER,
      },
      { bustTheCache: true },
      {},
    );
    const lCacheInstance = new Cache();
    const lCache = await lCacheInstance.read(CACHE_FOLDER);
    Reflect.deleteProperty(lCache, "revisionData");

    deepEqual(lResult.output, lCache);
    validateCruiseResult(lResult.output);
  });

  it("cruising twice yields the same result (minus 'revisionData')", async () => {
    const lResult = await cruise(
      ["test/main/__mocks__/cache"],
      {
        cache: CACHE_FOLDER,
      },
      { bustTheCache: true },
      {},
    );
    const lCacheInstance = new Cache();
    const lCache = await lCacheInstance.read(CACHE_FOLDER);
    Reflect.deleteProperty(lCache, "revisionData");

    deepEqual(lResult.output, lCache);

    const lResultTwo = await cruise(
      ["test/main/__mocks__/cache"],
      {
        cache: CACHE_FOLDER,
      },
      { bustTheCache: true },
      {},
    );
    Reflect.deleteProperty(lResultTwo.output, "revisionData");
    deepEqual(lResultTwo.output, lResult.output);
    validateCruiseResult(lResultTwo.output);
  });

  it("cruising twice with non-compatible arguments yields different results", async () => {
    const lResult = await cruise(
      ["test/main/__mocks__/cache"],
      {
        cache: CACHE_FOLDER,
      },
      { bustTheCache: true },
      {},
    );
    const lCacheInstance = new Cache();
    const lOldCache = await lCacheInstance.read(CACHE_FOLDER);
    Reflect.deleteProperty(lOldCache, "revisionData");

    deepEqual(lResult.output, lOldCache);

    const lResultTwo = await cruise(
      ["test/main/__mocks__/cache", "test/main/__mocks__/cache-too"],
      {
        cache: CACHE_FOLDER,
      },
      { bustTheCache: true },
      {},
    );
    const lNewCacheInstance = new Cache();
    const lNewCache = await lNewCacheInstance.read(CACHE_FOLDER);
    Reflect.deleteProperty(lNewCache, "revisionData");
    notDeepStrictEqual(lNewCache, lOldCache);
    deepEqual(lNewCache, lResultTwo.output);
    validateCruiseResult(lNewCache);
  });
});

describe("[E] main.cruise - incremental content cache parity", () => {
  let lWorkspace = "";

  beforeEach(() => {
    lWorkspace = realpathSync(
      mkdtempSync(join(tmpdir(), "depcruise-inc-e2e-")),
    );
  });

  afterEach(() => {
    rmSync(lWorkspace, { recursive: true, force: true });
  });

  function writeSource(pRelPath, pContent) {
    const lAbsPath = join(lWorkspace, pRelPath);
    mkdirSync(dirname(lAbsPath), { recursive: true });
    writeFileSync(lAbsPath, pContent);
  }

  function stripRevisionAndChecksums(pResult) {
    const lClone = structuredClone(pResult);
    Reflect.deleteProperty(lClone, "revisionData");
    Reflect.deleteProperty(lClone.summary.optionsUsed, "cache");
    for (const lModule of lClone.modules) {
      Reflect.deleteProperty(lModule, "checksum");
    }
    return lClone;
  }

  async function runCruise(pOptions = {}) {
    const lPrevCwd = process.cwd();
    try {
      process.chdir(lWorkspace);
      const lResult = await cruise(
        pOptions.files ?? ["src"],
        {
          validate: true,
          metrics: true,
          experimentalStats: true,
          ...(pOptions.focus ? { focus: pOptions.focus } : {}),
          ...(pOptions.exclude ? { exclude: pOptions.exclude } : {}),
          ruleSet: pOptions.ruleSet ?? {
            forbidden: [
              {
                name: "ui-cannot-reach-secret",
                severity: "error",
                from: { path: "^src/ui/" },
                to: { path: "^src/secret/", reachable: true },
              },
              {
                name: "no-circular",
                severity: "error",
                from: {},
                to: { circular: true },
              },
            ],
          },
          ...(pOptions.cacheFolder
            ? {
                cache: {
                  folder: pOptions.cacheFolder,
                  strategy: "content",
                },
              }
            : {}),
        },
        { bustTheCache: true, ...(pOptions.resolveOptions ?? {}) },
        {},
      );
      ok(validateCruiseResult(lResult.output));
      return lResult.output;
    } finally {
      process.chdir(lPrevCwd);
    }
  }

  function violationSignatures(pResult) {
    return pResult.summary.violations
      .map((pV) => `${pV.rule.name}|${pV.from}|${pV.to}`)
      .sort();
  }

  it("matches cold cruise on edits, transitive reachability, cycles, shadowing, deletions, unresolved->resolved, package.json, and ruleSet changes", async () => {
    writeSource("package.json", JSON.stringify({ name: "inc-fixture" }));
    writeSource("src/shared/bridge.js", "export const value = 1;\n");
    writeSource(
      "src/shared/cycle-a.js",
      "import { b } from './cycle-b.js';\nexport const a = b + 1;\n",
    );
    writeSource("src/shared/cycle-b.js", "export const b = 1;\n");
    writeSource("src/secret/vault.js", "export const secret = 42;\n");
    writeSource(
      "src/ui/app.js",
      "import { value } from '../shared/bridge.js';\nimport { helper } from './helper';\nexport const app = value + helper;\n",
    );
    writeSource("src/ui/helper/index.js", "export const helper = 2;\n");

    const lCacheFolder = join(lWorkspace, ".depcruise-cache");

    // 1. Seed cache and verify clean cache hit
    const lSeeded = await runCruise({ cacheFolder: lCacheFolder });
    deepEqual(violationSignatures(lSeeded), []);
    const lWarmHit = await runCruise({ cacheFolder: lCacheFolder });
    deepEqual(
      stripRevisionAndChecksums(lWarmHit).modules,
      stripRevisionAndChecksums(lSeeded).modules,
    );
    deepEqual(violationSignatures(lWarmHit), []);

    // 2. Edit 1 middle file -> triggers transitive reachable violation
    writeSource(
      "src/shared/bridge.js",
      "import { secret } from '../secret/vault.js';\nexport const value = secret;\n",
    );
    const lIncTransitive = await runCruise({ cacheFolder: lCacheFolder });
    const lColdTransitive = await runCruise();
    deepEqual(
      stripRevisionAndChecksums(lIncTransitive),
      stripRevisionAndChecksums(lColdTransitive),
    );
    deepEqual(violationSignatures(lIncTransitive), [
      "ui-cannot-reach-secret|src/ui/app.js|src/secret/vault.js",
    ]);

    // 3. Revert middle file -> clean
    writeSource("src/shared/bridge.js", "export const value = 1;\n");
    deepEqual(
      violationSignatures(await runCruise({ cacheFolder: lCacheFolder })),
      [],
    );

    // 4. Introduce circular dependency by editing 1 file
    writeSource(
      "src/shared/cycle-b.js",
      "import { a } from './cycle-a.js';\nexport const b = a + 1;\n",
    );
    const lIncCycle = await runCruise({ cacheFolder: lCacheFolder });
    const lColdCycle = await runCruise();
    deepEqual(
      stripRevisionAndChecksums(lIncCycle),
      stripRevisionAndChecksums(lColdCycle),
    );
    ok(
      violationSignatures(lIncCycle).some((pSig) =>
        pSig.startsWith("no-circular|"),
      ),
    );
    writeSource("src/shared/cycle-b.js", "export const b = 1;\n");
    deepEqual(
      violationSignatures(await runCruise({ cacheFolder: lCacheFolder })),
      [],
    );

    // 5. Add file that shadows `./helper` (`helper/index.js` -> `helper.js`)
    writeSource(
      "src/ui/helper.js",
      "import { secret } from '../secret/vault.js';\nexport const helper = secret;\n",
    );
    const lIncShadow = await runCruise({ cacheFolder: lCacheFolder });
    const lColdShadow = await runCruise();
    deepEqual(
      stripRevisionAndChecksums(lIncShadow),
      stripRevisionAndChecksums(lColdShadow),
    );
    deepEqual(violationSignatures(lIncShadow), [
      "ui-cannot-reach-secret|src/ui/app.js|src/secret/vault.js",
      "ui-cannot-reach-secret|src/ui/helper.js|src/secret/vault.js",
    ]);

    // 6. Delete shadowing file -> unchanged app.js resolves back to helper/index.js
    unlinkSync(join(lWorkspace, "src/ui/helper.js"));
    const lIncDeleted = await runCruise({ cacheFolder: lCacheFolder });
    const lColdDeleted = await runCruise();
    deepEqual(
      stripRevisionAndChecksums(lIncDeleted),
      stripRevisionAndChecksums(lColdDeleted),
    );
    deepEqual(violationSignatures(lIncDeleted), []);

    // 7. Previously unresolved relative import resolves once target file is added
    writeSource(
      "src/ui/lazy.js",
      "import { added } from './later';\nexport const consumed = added;\n",
    );
    deepEqual(
      violationSignatures(await runCruise({ cacheFolder: lCacheFolder })),
      [],
    );
    writeSource(
      "src/ui/later.js",
      "import { secret } from '../secret/vault.js';\nexport const added = secret;\n",
    );
    const lIncResolved = await runCruise({ cacheFolder: lCacheFolder });
    const lColdResolved = await runCruise();
    deepEqual(
      stripRevisionAndChecksums(lIncResolved),
      stripRevisionAndChecksums(lColdResolved),
    );
    ok(
      violationSignatures(lIncResolved).includes(
        "ui-cannot-reach-secret|src/ui/lazy.js|src/secret/vault.js",
      ),
    );
    unlinkSync(join(lWorkspace, "src/ui/later.js"));
    unlinkSync(join(lWorkspace, "src/ui/lazy.js"));
    deepEqual(
      violationSignatures(await runCruise({ cacheFolder: lCacheFolder })),
      [],
    );

    // 8. Changing package.json invalidates resolutionDigest and still matches cold
    writeSource(
      "package.json",
      JSON.stringify({ name: "inc-fixture", version: "1.0.1" }),
    );
    const lIncPkg = await runCruise({ cacheFolder: lCacheFolder });
    const lColdPkg = await runCruise();
    deepEqual(
      stripRevisionAndChecksums(lIncPkg),
      stripRevisionAndChecksums(lColdPkg),
    );

    // 9. Changing ruleSet invalidates full-cache hit and reports new violation
    const lCustomRuleSet = {
      forbidden: [
        {
          name: "no-app-to-helper-index",
          severity: "error",
          from: { path: "^src/ui/app\\.js$" },
          to: { path: "^src/ui/helper/index\\.js$" },
        },
      ],
    };
    const lIncRule = await runCruise({
      cacheFolder: lCacheFolder,
      ruleSet: lCustomRuleSet,
    });
    const lColdRule = await runCruise({ ruleSet: lCustomRuleSet });
    deepEqual(
      stripRevisionAndChecksums(lIncRule),
      stripRevisionAndChecksums(lColdRule),
    );
    equal(violationSignatures(lIncRule).length, 1);
    equal(
      violationSignatures(lIncRule)[0],
      "no-app-to-helper-index|src/ui/app.js|src/ui/helper/index.js",
    );
  });

  it("reuses unchanged cached modules during incremental cruise rather than falling back to full extraction", async () => {
    writeSource("package.json", JSON.stringify({ name: "reuse-probe" }));
    writeSource("scripts/out-of-scope.js", "export const tool = 1;\n");
    writeSource(
      "src/clean.js",
      "import 'unresolved-virtual-pkg';\nexport const clean = 1;\n",
    );
    writeSource("src/edited.js", "export const edited = 1;\n");

    const lCacheFolder = join(lWorkspace, ".depcruise-cache");
    const lCacheFile = join(lCacheFolder, "cache.json");

    await runCruise({ cacheFolder: lCacheFolder });

    // Inject a recognizable sentinel into src/clean.js's cached experimentalStats
    // while keeping its real checksum intact, then edit src/edited.js so the run
    // misses the full cache and takes the incremental extraction path.
    const lCacheJson = JSON.parse(readFileSync(lCacheFile, "utf8"));
    const lCachedClean = lCacheJson.modules.find(
      (pMod) => pMod.source === "src/clean.js",
    );
    lCachedClean.experimentalStats = {
      size: 999999,
      topLevelStatementCount: 42,
    };
    writeFileSync(lCacheFile, JSON.stringify(lCacheJson));

    writeSource(
      "src/edited.js",
      "export const edited = 2;\nexport const extra = 3;\n",
    );

    const lIncremental = await runCruise({ cacheFolder: lCacheFolder });
    const lCleanAfter = lIncremental.modules.find(
      (pMod) => pMod.source === "src/clean.js",
    );
    const lEditedAfter = lIncremental.modules.find(
      (pMod) => pMod.source === "src/edited.js",
    );

    // Unchanged module MUST come from cache (sentinel preserved)
    deepEqual(lCleanAfter.experimentalStats, {
      size: 999999,
      topLevelStatementCount: 42,
    });
    // Modified module MUST be re-extracted from disk
    equal(lEditedAfter.experimentalStats.topLevelStatementCount, 2);
  });

  it("matches cold cruise when focus or exclude.dynamic is enabled (bails out of incremental reuse)", async () => {
    writeSource("package.json", JSON.stringify({ name: "scrub-fixture" }));
    writeSource(
      "src/a.js",
      "import { b } from './b.js';\nexport const a = b;\n",
    );
    writeSource(
      "src/b.js",
      "import { c } from './c.js';\nexport const b = c;\n",
    );
    writeSource("src/c.js", "export const c = 1;\n");

    const lFocusCache = join(lWorkspace, ".cache-focus");
    const lFocus = { path: "^src/a\\.js$", depth: 1 };
    await runCruise({ cacheFolder: lFocusCache, focus: lFocus });

    // Edit src/a.js to also import src/c.js -> src/b.js -> src/c.js must not vanish
    writeSource(
      "src/a.js",
      "import { b } from './b.js';\nimport { c } from './c.js';\nexport const a = b + c;\n",
    );
    const lCachedFocus = await runCruise({
      cacheFolder: lFocusCache,
      focus: lFocus,
    });
    const lColdFocus = await runCruise({ focus: lFocus });
    deepEqual(
      stripRevisionAndChecksums(lCachedFocus),
      stripRevisionAndChecksums(lColdFocus),
    );

    // exclude.dynamic: entry dynamically imports a followable file outside initial sources
    writeSource(
      "src/entry.js",
      "export const load = () => import('../outside/hidden.js');\n",
    );
    writeSource("outside/hidden.js", "export const hidden = 1;\n");
    const lDynCache = join(lWorkspace, ".cache-dynamic");
    const lExclude = { dynamic: true };
    await runCruise({
      files: ["src/entry.js"],
      cacheFolder: lDynCache,
      exclude: lExclude,
    });
    writeSource("outside/hidden.js", "export const hidden = 2;\n");
    const lCachedDyn = await runCruise({
      files: ["src/entry.js"],
      cacheFolder: lDynCache,
      exclude: lExclude,
    });
    const lColdDyn = await runCruise({
      files: ["src/entry.js"],
      exclude: lExclude,
    });
    deepEqual(
      stripRevisionAndChecksums(lCachedDyn),
      stripRevisionAndChecksums(lColdDyn),
    );
  });

  it("re-extracts trailing-slash and subpath-aliased unresolved imports once targets are added", async () => {
    writeSource(
      "package.json",
      JSON.stringify({
        name: "alias-fixture",
        imports: { "#utl/*": "./src/utl/*" },
      }),
    );
    writeSource(
      "src/ui/app.js",
      "import { later } from './later/';\nimport { helper } from '#utl/added.js';\nexport const app = later + helper;\n",
    );
    writeSource("src/secret/vault.js", "export const secret = 1;\n");

    const lCacheFolder = join(lWorkspace, ".cache-alias");
    const lResolveOptions = { importsFields: ["imports"] };

    // Seed with both imports unresolved
    const lSeeded = await runCruise({
      cacheFolder: lCacheFolder,
      resolveOptions: lResolveOptions,
    });
    deepEqual(violationSignatures(lSeeded), []);

    // Add both targets (trailing-slash directory index & subpath-aliased module)
    writeSource("src/ui/later/index.js", "export const later = 1;\n");
    writeSource(
      "src/utl/added.js",
      "import { secret } from '../secret/vault.js';\nexport const helper = secret;\n",
    );

    const lIncResolved = await runCruise({
      cacheFolder: lCacheFolder,
      resolveOptions: lResolveOptions,
    });
    const lColdResolved = await runCruise({ resolveOptions: lResolveOptions });
    deepEqual(
      stripRevisionAndChecksums(lIncResolved),
      stripRevisionAndChecksums(lColdResolved),
    );
    deepEqual(violationSignatures(lIncResolved), [
      "ui-cannot-reach-secret|src/ui/app.js|src/secret/vault.js",
    ]);
  });

  it("re-extracts when a license rule changes from ignore to error and when a query-suffixed target is added", async () => {
    writeSource(
      "package.json",
      JSON.stringify({
        name: "rule-activation-fixture",
        dependencies: { "gpl-pkg": "1.0.0" },
      }),
    );
    writeSource(
      "node_modules/gpl-pkg/package.json",
      JSON.stringify({ name: "gpl-pkg", version: "1.0.0", license: "GPL-3.0" }),
    );
    writeSource("node_modules/gpl-pkg/index.js", "module.exports = 1;\n");
    writeSource(
      "src/app.js",
      "import 'gpl-pkg';\nimport './later.js?raw';\nexport const app = 1;\n",
    );

    const lCacheFolder = join(lWorkspace, ".cache-activation");
    const lIgnoredRuleSet = {
      forbidden: [
        {
          name: "no-gpl",
          severity: "ignore",
          from: {},
          to: { license: "GPL" },
        },
      ],
    };
    const lActiveRuleSet = {
      forbidden: [
        {
          name: "no-gpl",
          severity: "error",
          from: {},
          to: { license: "GPL" },
        },
      ],
    };

    // Seed with the license rule ignored (extraction skips license metadata)
    // and ./later.js?raw unresolved.
    const lSeeded = await runCruise({
      cacheFolder: lCacheFolder,
      ruleSet: lIgnoredRuleSet,
    });
    deepEqual(violationSignatures(lSeeded), []);

    // Activating the license rule must re-extract license metadata and report violation
    const lActivatedInc = await runCruise({
      cacheFolder: lCacheFolder,
      ruleSet: lActiveRuleSet,
    });
    const lActivatedCold = await runCruise({ ruleSet: lActiveRuleSet });
    deepEqual(
      stripRevisionAndChecksums(lActivatedInc),
      stripRevisionAndChecksums(lActivatedCold),
    );
    equal(violationSignatures(lActivatedInc).length, 1);

    // Adding src/later.js must mark src/app.js dirty despite ?raw query parameter
    writeSource("src/later.js", "export const later = 1;\n");
    const lQueryInc = await runCruise({
      cacheFolder: lCacheFolder,
      ruleSet: lActiveRuleSet,
    });
    const lQueryCold = await runCruise({ ruleSet: lActiveRuleSet });
    deepEqual(
      stripRevisionAndChecksums(lQueryInc),
      stripRevisionAndChecksums(lQueryCold),
    );
    const lAppModule = lQueryInc.modules.find(
      (pM) => pM.source === "src/app.js",
    );
    const lLaterDep = lAppModule.dependencies.find(
      (pD) => pD.module === "./later.js?raw",
    );
    equal(lLaterDep.couldNotResolve, false);
    equal(lLaterDep.resolved, "src/later.js");
  });
});
