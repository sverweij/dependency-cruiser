// @ts-check
import { createHash } from "node:crypto";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  brotliCompressSync,
  brotliDecompressSync,
  constants as zlibConstants,
} from "node:zlib";
import { optionsAreCompatible } from "./options-compatible.mjs";
import MetadataStrategy from "./metadata-strategy.mjs";
import ContentStrategy from "./content-strategy.mjs";
import {
  clearHashesCache,
  getFileHashSync,
  moduleIsInterestingForDiff,
} from "./helpers.mjs";
import {
  computeResolutionDigest,
  createIncrementalExtractionContext,
} from "./incremental-extraction.mjs";
import {
  EXTENSION2AVAILABLE,
  scannableExtensions,
} from "#extract/transpile/meta.mjs";
import { bus } from "#utl/bus.mjs";

/**
 * @import { ICruiseResult, IResolveOptions, IRevisionChange, IRevisionData, ITranspileOptions } from "../../types/dependency-cruiser.mjs";
 * @import { IStrictCruiseOptions } from "../../types/strict-options.mjs";
 * @import { cacheStrategyType } from "../../types/cache-options.mjs";
 */

const CACHE_FILE_NAME = "cache.json";
const EMPTY_CACHE = {
  modules: [],
  summary: {
    error: 0,
    warn: 0,
    info: 0,
    ignore: 0,
    totalCruised: 0,
    violations: [],
    optionsUsed: {},
  },
};

// see ./cache-rationales.md#cache-format-versioning for rationale & bump instructions
const CACHE_FORMAT_VERSION = 18.5;

/**
 * @param {IStrictCruiseOptions} pCruiseOptions
 * @returns {string}
 */
function computeRuleSetDigest(pCruiseOptions) {
  const lHash = createHash("sha256");
  if (pCruiseOptions.rulesFile) {
    lHash.update(pCruiseOptions.rulesFile);
    lHash.update("\0");
    lHash.update(
      getFileHashSync(
        resolve(pCruiseOptions.baseDir || ".", pCruiseOptions.rulesFile),
      ),
    );
  }
  if (pCruiseOptions.ruleSet) {
    lHash.update("\n");
    lHash.update(JSON.stringify(pCruiseOptions.ruleSet));
  }
  return lHash.digest("base64");
}

/**
 * @param {IStrictCruiseOptions} pCruiseOptions
 * @param {IStrictCruiseOptions=} pCachedOptions
 * @returns {boolean}
 */
function hasScrubbedDependencies(pCruiseOptions, pCachedOptions) {
  return Boolean(
    pCruiseOptions.focus ||
    pCachedOptions?.focus ||
    Object.hasOwn(pCruiseOptions.exclude ?? {}, "dynamic") ||
    Object.hasOwn(pCachedOptions?.exclude ?? {}, "dynamic"),
  );
}

/**
 * @param {IStrictCruiseOptions} pCruiseOptions
 * @param {IResolveOptions=} pResolveOptions
 * @returns {string[]}
 */
function collectStemExtensions(pCruiseOptions, pResolveOptions) {
  return [
    ...EXTENSION2AVAILABLE.keys(),
    ".json",
    ...(pCruiseOptions.extraExtensionsToScan ?? []),
    ...(pCruiseOptions.enhancedResolveOptions?.extensions ?? []),
    ...(pResolveOptions?.extensions ?? []),
  ];
}

/**
 * Filters out pre-existing out-of-scope files already recorded as `added` in
 * the previous cache's `revisionData.changes`, keeping only files truly added
 * since the cached run.
 *
 * @param {IRevisionChange[]=} pCurrentChanges
 * @param {IRevisionChange[]=} pCachedChanges
 * @returns {IRevisionChange[]}
 */
function getNewlyAddedRevisionChanges(
  pCurrentChanges = [],
  pCachedChanges = [],
) {
  const lPriorAdded = new Set(
    pCachedChanges
      .filter((pChange) => pChange.type === "added")
      .map((pChange) => pChange.name),
  );
  return pCurrentChanges.filter(
    (pChange) => pChange.type === "added" && !lPriorAdded.has(pChange.name),
  );
}

export default class Cache {
  /** @type {(IRevisionData | null)=} */
  #revisionData;
  #cacheStrategy;
  #compress;
  /**
   * @param {cacheStrategyType=} pCacheStrategy
   * @param {boolean=} pCompress
   */
  constructor(pCacheStrategy, pCompress) {
    this.#revisionData = null;
    this.#cacheStrategy =
      pCacheStrategy === "content"
        ? new ContentStrategy()
        : new MetadataStrategy();
    this.#compress = pCompress ?? false;
  }
  /**
   *
   * @param {ICruiseResult} pCachedCruiseResult
   * @returns {boolean}
   */
  cacheFormatVersionCompatible(pCachedCruiseResult) {
    return (
      (pCachedCruiseResult?.revisionData?.cacheFormatVersion ?? 1) >=
      CACHE_FORMAT_VERSION
    );
  }

  /**
   * @param {IStrictCruiseOptions} pCruiseOptions
   * @param {ICruiseResult} pCachedCruiseResult
   * @param {IRevisionData=} pRevisionData
   * @param {ITranspileOptions=} pTranspileOptions
   * @param {IResolveOptions=} pResolveOptions
   * @returns {Promise<boolean>}
   */
  async canServeFromCache(
    pCruiseOptions,
    pCachedCruiseResult,
    pRevisionData,
    pTranspileOptions,
    pResolveOptions,
  ) {
    clearHashesCache();
    const lIsContentStrategy = pCruiseOptions.cache?.strategy === "content";
    this.#revisionData =
      pRevisionData ??
      (await this.#cacheStrategy.getRevisionData(
        ".",
        pCachedCruiseResult,
        pCruiseOptions,
        {
          extensions: new Set(
            scannableExtensions.concat(
              pCruiseOptions.extraExtensionsToScan,
              lIsContentStrategy ? [".json"] : [],
            ),
          ),
        },
      ));
    this.#revisionData.cacheFormatVersion = CACHE_FORMAT_VERSION;

    let lContentDigestsCompatible = true;
    if (lIsContentStrategy) {
      this.#revisionData.ruleSetDigest = computeRuleSetDigest(pCruiseOptions);
      this.#revisionData.resolutionDigest = computeResolutionDigest(
        pCruiseOptions.baseDir || ".",
        pCruiseOptions,
        pTranspileOptions,
        pResolveOptions,
      );
      lContentDigestsCompatible =
        this.#revisionData.resolutionDigest !== null &&
        pCachedCruiseResult.revisionData?.resolutionDigest ===
          this.#revisionData.resolutionDigest &&
        pCachedCruiseResult.revisionData?.ruleSetDigest ===
          this.#revisionData.ruleSetDigest;
    }

    bus.debug("cache: compare");
    return (
      this.cacheFormatVersionCompatible(pCachedCruiseResult) &&
      lContentDigestsCompatible &&
      this.#cacheStrategy.revisionDataEqual(
        pCachedCruiseResult.revisionData,
        this.#revisionData,
      ) &&
      optionsAreCompatible(
        pCachedCruiseResult.summary.optionsUsed,
        pCruiseOptions,
      )
    );
  }

  /**
   * Builds an incremental extraction context when using the content cache
   * strategy and the previous cache is structurally and resolution-compatible.
   * Returns `null` when a full extraction is required.
   *
   * @param {IStrictCruiseOptions} pCruiseOptions
   * @param {ICruiseResult} pCachedCruiseResult
   * @param {ITranspileOptions=} pTranspileOptions
   * @param {IResolveOptions=} pResolveOptions
   * @returns {ReturnType<typeof createIncrementalExtractionContext> | null}
   */
  // eslint-disable-next-line complexity
  getIncrementalExtractionContext(
    pCruiseOptions,
    pCachedCruiseResult,
    pTranspileOptions,
    pResolveOptions,
  ) {
    if (
      pCruiseOptions.cache?.strategy !== "content" ||
      pCruiseOptions.maxDepth > 0 ||
      hasScrubbedDependencies(
        pCruiseOptions,
        pCachedCruiseResult.summary?.optionsUsed,
      ) ||
      !this.cacheFormatVersionCompatible(pCachedCruiseResult) ||
      !optionsAreCompatible(
        pCachedCruiseResult.summary.optionsUsed,
        pCruiseOptions,
      ) ||
      !Array.isArray(pCachedCruiseResult.modules) ||
      pCachedCruiseResult.modules.length === 0
    ) {
      return null;
    }
    const lBaseDir = pCruiseOptions.baseDir || ".";
    const lResolutionDigest =
      this.#revisionData?.resolutionDigest ??
      computeResolutionDigest(
        lBaseDir,
        pCruiseOptions,
        pTranspileOptions,
        pResolveOptions,
      );
    if (
      !lResolutionDigest ||
      pCachedCruiseResult.revisionData?.resolutionDigest !== lResolutionDigest
    ) {
      return null;
    }
    const lCachedModulesBySource = new Map();
    for (const lModule of pCachedCruiseResult.modules) {
      if (
        moduleIsInterestingForDiff(lModule) &&
        typeof lModule.checksum === "string"
      ) {
        lCachedModulesBySource.set(lModule.source, lModule);
      }
    }
    if (lCachedModulesBySource.size === 0) {
      return null;
    }
    return createIncrementalExtractionContext(
      lBaseDir,
      lCachedModulesBySource,
      getNewlyAddedRevisionChanges(
        this.#revisionData?.changes,
        pCachedCruiseResult.revisionData?.changes,
      ),
      collectStemExtensions(pCruiseOptions, pResolveOptions),
    );
  }

  /**
   * @param {string} pCacheFolder
   * @returns {Promise<ICruiseResult>}
   */
  async read(pCacheFolder) {
    try {
      let lPayload = "";
      if (this.#compress === true) {
        const lCompressedPayload = await readFile(
          join(pCacheFolder, CACHE_FILE_NAME),
        );
        const lPayloadAsBuffer = brotliDecompressSync(lCompressedPayload);
        lPayload = lPayloadAsBuffer.toString("utf8");
      } else {
        lPayload = await readFile(join(pCacheFolder, CACHE_FILE_NAME), "utf8");
      }
      return JSON.parse(lPayload);
    } catch {
      return EMPTY_CACHE;
    }
  }

  /**
   * @param {string} pPayload
   * @param {boolean} pCompress
   * @returns {Buffer|string}
   */
  #compact(pPayload, pCompress) {
    if (pCompress) {
      // see ./cache-rationales.md#cache-compression for rationale
      return brotliCompressSync(pPayload, {
        params: {
          [zlibConstants.BROTLI_PARAM_QUALITY]:
            zlibConstants.BROTLI_MIN_QUALITY,
        },
      });
    }
    return pPayload;
  }

  /**
   * @param {string} pCacheFolder
   * @param {ICruiseResult} pCruiseResult
   * @param {IRevisionData=} pRevisionData
   */
  async write(pCacheFolder, pCruiseResult, pRevisionData) {
    const lRevisionData = pRevisionData ?? this.#revisionData;

    await mkdir(pCacheFolder, { recursive: true });
    const lUncompressedPayload = JSON.stringify(
      this.#cacheStrategy.prepareRevisionDataForSaving(
        pCruiseResult,
        lRevisionData,
      ),
    );
    const lPayload = this.#compact(lUncompressedPayload, this.#compress);

    // relying on writeFile defaults to 'do the right thing' (i.e. utf8
    // when the payload is a string; raw buffer otherwise)
    await writeFile(join(pCacheFolder, CACHE_FILE_NAME), lPayload);
  }
}
