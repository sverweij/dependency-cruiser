// @ts-check
import { createHash } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { dirname as posixDirname, join as posixJoin } from "node:path/posix";
import { getFileHashSync } from "./helpers.mjs";
import {
  ruleSetHasDeprecationRule,
  ruleSetHasLicenseRule,
} from "#graph-utl/rule-set.mjs";

/**
 * @import { IDependency, IModule, IResolveOptions, IRevisionChange, ITranspileOptions } from "../../types/dependency-cruiser.mjs";
 * @import { IStrictCruiseOptions } from "../../types/strict-options.mjs";
 */

const IGNORED_CONFIG_DIRS = new Set([
  ".git",
  ".local",
  "node_modules",
  "dist",
  "out",
  "resources",
  "build",
  "coverage",
  ".cache",
  "test-results",
  "playwright-report",
]);

const RESOLUTION_CONFIG_FILE =
  /^(?:package\.json|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|[jt]sconfig(?:\.[^/]+)?\.json)$/;

const RESOLVE_OPTION_KEYS = [
  "alias",
  "extensions",
  "mainFields",
  "exportsFields",
  "conditionNames",
  "modules",
  "symlinks",
];

const CRUISE_OPTION_KEYS = [
  "parser",
  "extraExtensionsToScan",
  "builtInModules",
  "exclude",
  "doNotFollow",
  "includeOnly",
  "moduleSystems",
  "tsPreCompilationDeps",
  "preserveSymlinks",
  "combinedDependencies",
  "detectImportsInAmbientModules",
  "detectJSDocImports",
  "detectProcessBuiltinModuleCalls",
  "tsConfig",
  "webpackConfig",
  "babelConfig",
];

/**
 * @param {Record<string, any> | undefined} pOptions
 * @param {string[]} pKeys
 * @returns {Record<string, any> | null}
 */
function pickOptionFields(pOptions, pKeys) {
  if (!pOptions) {
    return null;
  }
  /** @type {Record<string, any>} */
  const lPicked = {};
  for (const lKey of pKeys) {
    lPicked[lKey] = pOptions[lKey] ?? null;
  }
  return lPicked;
}

/**
 * @param {string} pBaseDirectory
 * @param {string} pRelDir
 * @param {string[]} pAcc
 * @returns {string[]}
 */
function collectResolutionFiles(pBaseDirectory, pRelDir = "", pAcc = []) {
  const lFullDir = pRelDir ? join(pBaseDirectory, pRelDir) : pBaseDirectory;
  let lEntries;
  try {
    lEntries = readdirSync(lFullDir, { withFileTypes: true });
  } catch {
    return pAcc;
  }
  for (const lEntry of lEntries) {
    const lEntryRelPath = pRelDir ? `${pRelDir}/${lEntry.name}` : lEntry.name;
    if (lEntry.isDirectory()) {
      if (!IGNORED_CONFIG_DIRS.has(lEntry.name)) {
        collectResolutionFiles(pBaseDirectory, lEntryRelPath, pAcc);
      }
    } else if (lEntry.isFile() && RESOLUTION_CONFIG_FILE.test(lEntry.name)) {
      pAcc.push(lEntryRelPath);
    }
  }
  return pAcc;
}

/**
 * Computes a digest over all module-resolution inputs (package.json,
 * tsconfig/jsconfig, lockfiles, resolve/transpile options, and extraction-
 * affecting cruise options). Returns `null` when custom resolve plugins are
 * present because their behavior cannot be fingerprinted reliably.
 *
 * @param {string} pBaseDirectory
 * @param {IStrictCruiseOptions=} pCruiseOptions
 * @param {ITranspileOptions=} pTranspileOptions
 * @param {IResolveOptions=} pResolveOptions
 * @returns {string | null}
 */
export function computeResolutionDigest(
  pBaseDirectory,
  pCruiseOptions,
  pTranspileOptions,
  pResolveOptions,
) {
  if (
    Array.isArray(pResolveOptions?.plugins) &&
    pResolveOptions.plugins.length > 0
  ) {
    return null;
  }

  const lHash = createHash("sha1");
  const lFiles = collectResolutionFiles(pBaseDirectory).sort();
  for (const lFile of lFiles) {
    lHash.update(lFile);
    lHash.update("\0");
    lHash.update(getFileHashSync(join(pBaseDirectory, lFile)));
    lHash.update("\n");
  }

  const lSafeResolveOptions = pickOptionFields(
    pResolveOptions,
    RESOLVE_OPTION_KEYS,
  );
  const lSafeTranspileOptions = pTranspileOptions
    ? {
        tsConfigOptions: pTranspileOptions.tsConfig?.options ?? null,
        babelConfig: pTranspileOptions.babelConfig ?? null,
      }
    : null;
  const lRuleSet = pCruiseOptions?.ruleSet ?? {};
  const lSafeCruiseOptions = pCruiseOptions
    ? {
        ...pickOptionFields(pCruiseOptions, CRUISE_OPTION_KEYS),
        resolveLicenses: ruleSetHasLicenseRule(lRuleSet),
        resolveDeprecations: ruleSetHasDeprecationRule(lRuleSet),
      }
    : null;

  lHash.update(
    JSON.stringify({
      transpileOptions: lSafeTranspileOptions,
      resolveOptions: lSafeResolveOptions,
      cruiseOptions: lSafeCruiseOptions,
    }),
  );
  return lHash.digest("base64");
}

/**
 * Strips fields added by the analyze step from a cached dependency object so it
 * can be fed back into analyze() identically to a freshly extracted dependency.
 *
 * @param {IDependency} pDependency
 */
export function stripAnalysisFields(pDependency) {
  const {
    valid: _valid,
    rules: _rules,
    circular: _circular,
    cycle: _cycle,
    instability: _instability,
    ...lRawDependency
  } = pDependency;

  return lRawDependency;
}

/**
 * @param {string} pFilePath
 * @returns {string[]}
 */
export function stemKeysForPath(pFilePath) {
  const lNormalized = pFilePath.replaceAll("\\", "/");
  const lStem = lNormalized.replace(
    /(?:\.d\.[cm]?ts|\.[cm]?[jt]sx?|\.json)$/,
    "",
  );
  if (lStem.endsWith("/index")) {
    return [lStem, lStem.slice(0, -"/index".length)];
  }
  if (lStem === "index") {
    return [lStem, "."];
  }
  return [lStem];
}

/**
 * @param {Set<string>} pAffectedStems
 * @param {string} pFilePath
 */
function addAffectedStems(pAffectedStems, pFilePath) {
  for (const lKey of stemKeysForPath(pFilePath)) {
    pAffectedStems.add(lKey);
  }
}

/**
 * @param {string} pSource
 * @param {IDependency} pDependency
 * @param {Set<string>} pAddedStems
 * @param {string[]} pAddedStemList
 * @returns {boolean}
 */
function unresolvedMayMatchAdded(
  pSource,
  pDependency,
  pAddedStems,
  pAddedStemList,
) {
  if (pAddedStems.size === 0 || !pDependency.module) {
    return false;
  }
  if (pDependency.module.startsWith(".")) {
    const lCandidate = posixJoin(posixDirname(pSource), pDependency.module);
    return stemKeysForPath(lCandidate).some((pKey) => pAddedStems.has(pKey));
  }
  const lBareStem = stemKeysForPath(pDependency.module)[0];
  const lTail = `/${lBareStem}`;
  return pAddedStemList.some(
    (pAddedStem) => pAddedStem === lBareStem || pAddedStem.endsWith(lTail),
  );
}

/**
 * @param {string} pSource
 * @param {IModule} pModule
 * @param {Set<string>} pDeletedFiles
 * @param {Set<string>} pAddedStems
 * @param {string[]} pAddedStemList
 * @param {Set<string>} pAffectedStems
 * @param {(pRelPath: string) => boolean} pFileExists
 * @returns {boolean}
 */
// eslint-disable-next-line complexity
function moduleNeedsReExtraction(
  pSource,
  pModule,
  pDeletedFiles,
  pAddedStems,
  pAddedStemList,
  pAffectedStems,
  pFileExists,
) {
  for (const lDependency of pModule.dependencies) {
    if (lDependency.couldNotResolve) {
      if (
        unresolvedMayMatchAdded(
          pSource,
          lDependency,
          pAddedStems,
          pAddedStemList,
        )
      ) {
        return true;
      }
    } else if (!lDependency.coreModule && lDependency.resolved) {
      if (
        pDeletedFiles.has(lDependency.resolved) ||
        !pFileExists(lDependency.resolved) ||
        (pAffectedStems.size > 0 &&
          stemKeysForPath(lDependency.resolved).some((pKey) =>
            pAffectedStems.has(pKey),
          ))
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Determines which module source paths must be re-extracted because they are
 * newly added, import a deleted/missing file, may be shadowed by an added or
 * deleted file with a matching stem, or had a `couldNotResolve` import that
 * could now resolve to an added file.
 *
 * @param {string[]} pInitialSources
 * @param {Map<string, IModule>} pCachedModulesBySource
 * @param {string} pBaseDir
 * @param {IRevisionChange[]=} pRevisionChanges
 * @returns {Set<string>}
 */
export function computeDirtySources(
  pInitialSources,
  pCachedModulesBySource,
  pBaseDir,
  pRevisionChanges = [],
) {
  /** @type {Map<string, boolean>} */
  const lExistsCache = new Map();
  const fileExists = (pRelPath) => {
    if (!lExistsCache.has(pRelPath)) {
      lExistsCache.set(pRelPath, existsSync(join(pBaseDir, pRelPath)));
    }
    return Boolean(lExistsCache.get(pRelPath));
  };

  /** @type {Set<string>} */
  const lDirty = new Set();
  /** @type {Set<string>} */
  const lAddedStems = new Set();
  /** @type {Set<string>} */
  const lAffectedStems = new Set();
  /** @type {Set<string>} */
  const lDeletedFiles = new Set();

  for (const lFile of pInitialSources) {
    if (!pCachedModulesBySource.has(lFile)) {
      lDirty.add(lFile);
      addAffectedStems(lAddedStems, lFile);
      addAffectedStems(lAffectedStems, lFile);
    }
  }

  for (const lChange of pRevisionChanges) {
    if (lChange.type === "added") {
      addAffectedStems(lAddedStems, lChange.name);
      addAffectedStems(lAffectedStems, lChange.name);
    }
  }

  for (const lSource of pCachedModulesBySource.keys()) {
    if (!fileExists(lSource)) {
      lDeletedFiles.add(lSource);
      addAffectedStems(lAffectedStems, lSource);
    }
  }

  const lAddedStemList = Array.from(lAddedStems);

  for (const [lSource, lModule] of pCachedModulesBySource) {
    if (
      !lDeletedFiles.has(lSource) &&
      moduleNeedsReExtraction(
        lSource,
        lModule,
        lDeletedFiles,
        lAddedStems,
        lAddedStemList,
        lAffectedStems,
        fileExists,
      )
    ) {
      lDirty.add(lSource);
    }
  }

  return lDirty;
}

/**
 * Creates an incremental extraction context passed to extract().
 *
 * @param {string} pBaseDir
 * @param {Map<string, IModule>} pCachedModulesBySource
 * @param {IRevisionChange[]=} pRevisionChanges
 */
export function createIncrementalExtractionContext(
  pBaseDir,
  pCachedModulesBySource,
  pRevisionChanges = [],
) {
  return {
    /**
     * @param {string[]} pInitialSources
     * @returns {Set<string>}
     */
    getDirtySources(pInitialSources) {
      return computeDirtySources(
        pInitialSources,
        pCachedModulesBySource,
        pBaseDir,
        pRevisionChanges,
      );
    },

    /**
     * Returns reusable raw dependencies (and experimentalStats when enabled) if
     * the cached module matches the current file checksum on disk; otherwise null.
     *
     * @param {string} pFileName
     * @param {IStrictCruiseOptions} pCruiseOptions
     */
    getReusableModule(pFileName, pCruiseOptions) {
      const lCachedModule = pCachedModulesBySource.get(pFileName);
      if (
        !lCachedModule ||
        (pCruiseOptions.experimentalStats && !lCachedModule.experimentalStats)
      ) {
        return null;
      }
      if (
        getFileHashSync(join(pBaseDir, pFileName)) !== lCachedModule.checksum
      ) {
        return null;
      }
      return {
        dependencies: lCachedModule.dependencies.map(stripAnalysisFields),
        ...(pCruiseOptions.experimentalStats
          ? {
              experimentalStats: structuredClone(
                lCachedModule.experimentalStats,
              ),
            }
          : {}),
      };
    },
  };
}
