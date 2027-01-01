// @ts-check
import { createHash } from "node:crypto";
import { readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { dirname as posixDirname, join as posixJoin } from "node:path/posix";
import { getFileHashSync } from "./helpers.mjs";
import { EXTENSION2AVAILABLE } from "#extract/transpile/meta.mjs";
import {
  ruleSetHasDeprecationRule,
  ruleSetHasLicenseRule,
} from "#graph-utl/rule-set.mjs";

/**
 * @import { IDependency, IModule, IResolveOptions, IRevisionChange, ITranspileOptions } from "../../types/dependency-cruiser.mjs";
 * @import { IFlattenedRuleSet } from "../../types/rule-set.mjs";
 * @import { IStrictCruiseOptions } from "../../types/strict-options.mjs";
 */

const IGNORED_CONFIG_DIRS = new Set([".git", "node_modules"]);

const RESOLUTION_CONFIG_FILE =
  /^(?:package\.json|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|[jt]sconfig(?:\.[^/]+)?\.json)$/;

const IGNORED_RESOLVE_OPTION_KEYS = new Set([
  "fileSystem",
  "bustTheCache",
  "useSyncFileSystemCalls",
  "cachedInputFileSystem",
  "cache",
  "cacheWithContext",
  "plugins",
]);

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
  "enhancedResolveOptions",
  "exoticRequireStrings",
  "tsConfig",
  "webpackConfig",
  "babelConfig",
];

/**
 * @param {Iterable<string>} pExtensions
 * @returns {string[]}
 */
function normalizeStemExtensions(pExtensions) {
  return Array.from(
    new Set(
      Array.from(pExtensions).filter(
        (pExt) => typeof pExt === "string" && pExt.startsWith("."),
      ),
    ),
  ).sort((pLeft, pRight) => pRight.length - pLeft.length);
}

const DEFAULT_STEM_EXTENSIONS = normalizeStemExtensions([
  ...EXTENSION2AVAILABLE.keys(),
  ".json",
]);

/**
 * @param {unknown} pValue
 * @returns {boolean}
 */
function isPlainSerializable(pValue) {
  if (
    pValue === null ||
    pValue === undefined ||
    typeof pValue === "string" ||
    typeof pValue === "number" ||
    typeof pValue === "boolean"
  ) {
    return true;
  }
  if (Array.isArray(pValue)) {
    return pValue.every(isPlainSerializable);
  }
  if (typeof pValue === "object") {
    const lProto = Object.getPrototypeOf(pValue);
    return (
      (lProto === Object.prototype || lProto === null) &&
      Object.values(pValue).every(isPlainSerializable)
    );
  }
  return false;
}

const ANALYSIS_FIELDS = new Set([
  "valid",
  "rules",
  "circular",
  "cycle",
  "instability",
]);

/**
 * @param {Record<string, any> | undefined} pResolveOptions
 * @returns {{ ok: boolean, value: Record<string, any> | null }}
 */
function extractSerializableResolveOptions(pResolveOptions) {
  if (!pResolveOptions) {
    return { ok: true, value: null };
  }
  /** @type {Record<string, any>} */
  const lPicked = {};
  for (const lKey of Object.keys(pResolveOptions).sort((pLeft, pRight) =>
    pLeft.localeCompare(pRight),
  )) {
    if (!IGNORED_RESOLVE_OPTION_KEYS.has(lKey)) {
      const lValue = pResolveOptions[lKey];
      if (!isPlainSerializable(lValue)) {
        return { ok: false, value: null };
      }
      if (lValue !== undefined) {
        lPicked[lKey] = lValue;
      }
    }
  }
  return { ok: true, value: lPicked };
}

/**
 * @param {IStrictCruiseOptions | undefined} pCruiseOptions
 * @param {IResolveOptions | undefined} pResolveOptions
 * @returns {string | null}
 */
function getExplicitTsConfigFileName(pCruiseOptions, pResolveOptions) {
  if (typeof pResolveOptions?.tsConfig === "string") {
    return pResolveOptions.tsConfig;
  }
  return (
    pCruiseOptions?.tsConfig?.fileName ??
    pCruiseOptions?.ruleSet?.options?.tsConfig?.fileName ??
    null
  );
}

/**
 * @param {Record<string, any>} pOptions
 * @param {string[]} pKeys
 * @returns {Record<string, any>}
 */
function pickOptionFields(pOptions, pKeys) {
  /** @type {Record<string, any>} */
  const lPicked = {};
  for (const lKey of pKeys) {
    lPicked[lKey] = pOptions[lKey] ?? null;
  }
  return lPicked;
}

/**
 * @param {string} pFilePath
 * @returns {boolean}
 */
function isExistingFileSync(pFilePath) {
  try {
    return statSync(pFilePath).isFile();
  } catch {
    return false;
  }
}

/**
 * Mirrors rule-set normalization's filtering of ignored rules so metadata
 * extraction flags match what normalizeResolveOptions sees after
 * normalizeRuleSet runs.
 *
 * @param {IFlattenedRuleSet | undefined} pRuleSet
 * @returns {IFlattenedRuleSet}
 */
function getActiveRuleSet(pRuleSet) {
  if (!pRuleSet) {
    return {};
  }
  return {
    ...(pRuleSet.forbidden
      ? {
          forbidden: pRuleSet.forbidden.filter(
            (pRule) => pRule.severity !== "ignore",
          ),
        }
      : {}),
    ...(pRuleSet.allowed && pRuleSet.allowedSeverity !== "ignore"
      ? { allowed: pRuleSet.allowed }
      : {}),
  };
}

/**
 * @param {string} pBaseDirectory
 * @param {string | null} pIgnoredCacheDir
 * @param {string} pRelDir
 * @param {string[]} pAcc
 * @returns {string[]}
 */
function collectResolutionFiles(
  pBaseDirectory,
  pIgnoredCacheDir = null,
  pRelDir = "",
  pAcc = [],
) {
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
      if (
        !IGNORED_CONFIG_DIRS.has(lEntry.name) &&
        (!pIgnoredCacheDir ||
          resolve(lFullDir, lEntry.name) !== pIgnoredCacheDir)
      ) {
        collectResolutionFiles(
          pBaseDirectory,
          pIgnoredCacheDir,
          lEntryRelPath,
          pAcc,
        );
      }
    } else if (lEntry.isFile() && RESOLUTION_CONFIG_FILE.test(lEntry.name)) {
      pAcc.push(lEntryRelPath);
    } else if (
      lEntry.isSymbolicLink() &&
      RESOLUTION_CONFIG_FILE.test(lEntry.name) &&
      isExistingFileSync(join(lFullDir, lEntry.name))
    ) {
      pAcc.push(lEntryRelPath);
    }
  }
  return pAcc;
}

/**
 * Computes a digest over all module-resolution inputs (package.json,
 * tsconfig/jsconfig, lockfiles, resolve/transpile options, and extraction-
 * affecting cruise options). Returns `null` when custom resolve plugins or
 * non-serializable resolve options are present because their behavior cannot
 * be fingerprinted reliably.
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

  const lSafeResolveOptionsResult =
    extractSerializableResolveOptions(pResolveOptions);
  if (!lSafeResolveOptionsResult.ok) {
    return null;
  }

  const lSafeTranspileOptions = pTranspileOptions
    ? {
        tsConfigOptions: pTranspileOptions.tsConfig?.options ?? null,
        babelConfig: pTranspileOptions.babelConfig ?? null,
      }
    : null;
  if (!isPlainSerializable(lSafeTranspileOptions)) {
    return null;
  }

  const lIgnoredCacheDir = pCruiseOptions?.cache?.folder
    ? resolve(pBaseDirectory, pCruiseOptions.cache.folder)
    : null;
  const lHash = createHash("sha256");
  const lFiles = collectResolutionFiles(pBaseDirectory, lIgnoredCacheDir).sort(
    (pLeft, pRight) => pLeft.localeCompare(pRight),
  );
  for (const lFile of lFiles) {
    lHash.update(lFile);
    lHash.update("\0");
    lHash.update(getFileHashSync(join(pBaseDirectory, lFile)));
    lHash.update("\n");
  }

  const lTsConfigFileName = getExplicitTsConfigFileName(
    pCruiseOptions,
    pResolveOptions,
  );
  if (lTsConfigFileName) {
    lHash.update("tsConfig\0");
    lHash.update(lTsConfigFileName);
    lHash.update("\0");
    lHash.update(getFileHashSync(resolve(pBaseDirectory, lTsConfigFileName)));
    lHash.update("\n");
  }

  const lActiveRuleSet = getActiveRuleSet(pCruiseOptions?.ruleSet);
  const lSafeCruiseOptions = pCruiseOptions
    ? {
        ...pickOptionFields(pCruiseOptions, CRUISE_OPTION_KEYS),
        resolveLicenses: ruleSetHasLicenseRule(lActiveRuleSet),
        resolveDeprecations: ruleSetHasDeprecationRule(lActiveRuleSet),
      }
    : null;

  lHash.update(
    JSON.stringify({
      transpileOptions: lSafeTranspileOptions,
      resolveOptions: lSafeResolveOptionsResult.value,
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
 * @returns {IDependency}
 */
export function stripAnalysisFields(pDependency) {
  /** @type {Record<string, any>} */
  const lRawDependency = {};
  for (const [lKey, lValue] of Object.entries(pDependency)) {
    if (!ANALYSIS_FIELDS.has(lKey)) {
      lRawDependency[lKey] = lValue;
    }
  }
  return /** @type {IDependency} */ (lRawDependency);
}

/**
 * @param {string} pPath
 * @param {string[]} pExtensions
 * @returns {string}
 */
function stripExtension(pPath, pExtensions) {
  for (const lExtension of pExtensions) {
    if (pPath.endsWith(lExtension) && pPath.length > lExtension.length) {
      return pPath.slice(0, -lExtension.length);
    }
  }
  return pPath;
}

/**
 * @param {string} pFilePath
 * @param {string[]=} pExtensions
 * @returns {string[]}
 */
export function stemKeysForPath(
  pFilePath,
  pExtensions = DEFAULT_STEM_EXTENSIONS,
) {
  const lNormalized = pFilePath.replaceAll("\\", "/");
  const lStem = stripExtension(lNormalized, pExtensions);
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
 * @param {string[]} pExtensions
 */
function addAffectedStems(pAffectedStems, pFilePath, pExtensions) {
  for (const lKey of stemKeysForPath(pFilePath, pExtensions)) {
    pAffectedStems.add(lKey);
  }
}

/**
 * @param {string} pModule
 * @returns {string}
 */
function stripTrailingSlashes(pModule) {
  let lEnd = pModule.length;
  while (pModule.endsWith("/", lEnd)) {
    lEnd -= 1;
  }
  return pModule.slice(0, lEnd);
}

/**
 * @param {string} pModule
 * @returns {string}
 */
function stripQueryString(pModule) {
  const lQueryIndex = pModule.indexOf("?");
  return lQueryIndex === -1 ? pModule : pModule.slice(0, lQueryIndex);
}

/**
 * @param {string} pSource
 * @param {string} pModule
 * @returns {string}
 */
function resolveRelativeCandidate(pSource, pModule) {
  const lTrimmedModule = stripTrailingSlashes(stripQueryString(pModule));
  return posixJoin(posixDirname(pSource), lTrimmedModule);
}

/**
 * Checks whether an unresolved relative import specifier now matches an
 * existing file on disk (directly or via resolvable extensions / directory
 * index files), covering non-scannable assets such as `.json` that do not
 * appear in `pInitialSources` or `pRevisionChanges`.
 *
 * @param {string} pCandidate
 * @param {(pRelPath: string) => boolean} pFileExists
 * @param {string[]} pExtensions
 * @returns {boolean}
 */
function hasExistingRelativeTarget(pCandidate, pFileExists, pExtensions) {
  if (pFileExists(pCandidate)) {
    return true;
  }
  const lIndexPrefix = pCandidate === "." ? "index" : `${pCandidate}/index`;
  return pExtensions.some(
    (pExtension) =>
      pFileExists(`${pCandidate}${pExtension}`) ||
      pFileExists(`${lIndexPrefix}${pExtension}`),
  );
}

/**
 * @param {string} pSource
 * @param {IDependency} pDependency
 * @param {Set<string>} pAddedStems
 * @param {(pRelPath: string) => boolean} pFileExists
 * @param {string[]} pExtensions
 * @returns {boolean}
 */
function canUnresolvedDependencyNowResolve(
  pSource,
  pDependency,
  pAddedStems,
  pFileExists,
  pExtensions,
) {
  if (!pDependency.module) {
    return false;
  }
  if (pDependency.module.startsWith(".")) {
    const lCandidate = resolveRelativeCandidate(pSource, pDependency.module);
    if (
      pAddedStems.size > 0 &&
      stemKeysForPath(lCandidate, pExtensions).some((pKey) =>
        pAddedStems.has(pKey),
      )
    ) {
      return true;
    }
    return hasExistingRelativeTarget(lCandidate, pFileExists, pExtensions);
  }
  return pAddedStems.size > 0;
}

/**
 * @param {string} pSource
 * @param {IDependency} pDependency
 * @param {Set<string>} pAffectedStems
 * @param {string[]} pExtensions
 * @returns {boolean}
 */
function hasAffectedStem(pSource, pDependency, pAffectedStems, pExtensions) {
  if (pAffectedStems.size === 0) {
    return false;
  }
  if (
    stemKeysForPath(pDependency.resolved, pExtensions).some((pKey) =>
      pAffectedStems.has(pKey),
    )
  ) {
    return true;
  }
  if (pDependency.module?.startsWith(".")) {
    const lCandidate = resolveRelativeCandidate(pSource, pDependency.module);
    return stemKeysForPath(lCandidate, pExtensions).some((pKey) =>
      pAffectedStems.has(pKey),
    );
  }
  return false;
}

/**
 * @param {string} pSource
 * @param {IModule} pModule
 * @param {Set<string>} pDeletedFiles
 * @param {Set<string>} pAddedStems
 * @param {Set<string>} pAffectedStems
 * @param {(pRelPath: string) => boolean} pFileExists
 * @param {string[]} pExtensions
 * @returns {boolean}
 */
// eslint-disable-next-line complexity
function isDirtyModule(
  pSource,
  pModule,
  pDeletedFiles,
  pAddedStems,
  pAffectedStems,
  pFileExists,
  pExtensions,
) {
  for (const lDependency of pModule.dependencies) {
    if (lDependency.couldNotResolve) {
      if (
        canUnresolvedDependencyNowResolve(
          pSource,
          lDependency,
          pAddedStems,
          pFileExists,
          pExtensions,
        )
      ) {
        return true;
      }
    } else if (!lDependency.coreModule && lDependency.resolved) {
      if (
        pDeletedFiles.has(lDependency.resolved) ||
        !pFileExists(lDependency.resolved) ||
        hasAffectedStem(pSource, lDependency, pAffectedStems, pExtensions)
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
 * @param {Iterable<string>=} pExtensions
 * @returns {Set<string>}
 */
export function computeDirtySources(
  pInitialSources,
  pCachedModulesBySource,
  pBaseDir,
  pRevisionChanges = [],
  pExtensions = DEFAULT_STEM_EXTENSIONS,
) {
  const lExtensions = normalizeStemExtensions(pExtensions);
  /** @type {Map<string, boolean>} */
  const lExistsCache = new Map();
  const lFileExists = (pRelPath) => {
    if (!lExistsCache.has(pRelPath)) {
      lExistsCache.set(pRelPath, isExistingFileSync(join(pBaseDir, pRelPath)));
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
      addAffectedStems(lAddedStems, lFile, lExtensions);
      addAffectedStems(lAffectedStems, lFile, lExtensions);
    }
  }

  for (const lChange of pRevisionChanges) {
    if (lChange.type === "added") {
      addAffectedStems(lAddedStems, lChange.name, lExtensions);
      addAffectedStems(lAffectedStems, lChange.name, lExtensions);
    }
  }

  for (const lSource of pCachedModulesBySource.keys()) {
    if (!lFileExists(lSource)) {
      lDeletedFiles.add(lSource);
      addAffectedStems(lAffectedStems, lSource, lExtensions);
    }
  }

  for (const [lSource, lModule] of pCachedModulesBySource) {
    if (
      !lDeletedFiles.has(lSource) &&
      isDirtyModule(
        lSource,
        lModule,
        lDeletedFiles,
        lAddedStems,
        lAffectedStems,
        lFileExists,
        lExtensions,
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
 * @param {Iterable<string>=} pExtensions
 * @returns {{
 *   getDirtySources: (pInitialSources: string[]) => Set<string>,
 *   getReusableModule: (pFileName: string, pCruiseOptions: IStrictCruiseOptions) => ({ dependencies: IDependency[], experimentalStats?: any } | null)
 * }}
 */
export function createIncrementalExtractionContext(
  pBaseDir,
  pCachedModulesBySource,
  pRevisionChanges = [],
  pExtensions = DEFAULT_STEM_EXTENSIONS,
) {
  const lExtensions = normalizeStemExtensions(pExtensions);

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
        lExtensions,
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
