import extractDependencies from "./extract-dependencies.mjs";
import extractStats from "./extract-stats.mjs";
import gatherInitialSources from "./gather-initial-sources.mjs";
import clearCaches from "./clear-caches.mjs";
import { bus } from "#utl/bus.mjs";

/**
 * @import {IStrictCruiseOptions} from "../../types/options.mjs";
 * @import { IDependency, IModule, IResolveOptions, ITranspileOptions } from "../../types/dependency-cruiser.mjs";
 */

/* eslint max-params:0 , max-lines-per-function:0*/
function extractRecursive(
  pFileName,
  pCruiseOptions,
  pVisited,
  pDepth,
  pResolveOptions,
  pTranspileOptions,
  pIncrementalCache,
  pDirtySources,
) {
  pVisited.add(pFileName);
  const lWithinMaxDepth =
    pCruiseOptions.maxDepth <= 0 || pDepth < pCruiseOptions.maxDepth;
  const lReusedModule =
    lWithinMaxDepth && pIncrementalCache && !pDirtySources.has(pFileName)
      ? pIncrementalCache.getReusableModule(pFileName, pCruiseOptions)
      : null;
  let lDependencies = [];
  if (lReusedModule) {
    lDependencies = lReusedModule.dependencies;
  } else if (lWithinMaxDepth) {
    lDependencies = extractDependencies(
      pFileName,
      pCruiseOptions,
      pResolveOptions,
      pTranspileOptions,
    );
  }
  const lReturnValue = [
    {
      source: pFileName,
      ...(pCruiseOptions.experimentalStats
        ? {
            experimentalStats:
              lReusedModule?.experimentalStats ??
              extractStats(pFileName, pCruiseOptions, pTranspileOptions),
          }
        : {}),
      dependencies: lDependencies,
    },
  ];

  // eslint-disable-next-line budapestian/local-variable-pattern
  for (const { resolved, followable, matchesDoNotFollow } of lDependencies) {
    if (followable && !matchesDoNotFollow && !pVisited.has(resolved)) {
      lReturnValue.push(
        ...extractRecursive(
          resolved,
          pCruiseOptions,
          pVisited,
          pDepth + 1,
          pResolveOptions,
          pTranspileOptions,
          pIncrementalCache,
          pDirtySources,
        ),
      );
    }
  }
  return lReturnValue;
}

function extractFileDirectoryArray(
  pFileDirectoryArray,
  pCruiseOptions,
  pResolveOptions,
  pTranspileOptions,
  pIncrementalCache,
) {
  const lVisited = new Set();

  bus.debug("extract: gather initial sources");
  const lInitialSources = gatherInitialSources(
    pFileDirectoryArray,
    pCruiseOptions,
  );
  const lDirtySources = pIncrementalCache
    ? pIncrementalCache.getDirtySources(lInitialSources)
    : null;

  bus.debug("extract: visit dependencies");
  const lResult = [];
  for (const lFilename of lInitialSources) {
    if (!lVisited.has(lFilename)) {
      lResult.push(
        ...extractRecursive(
          lFilename,
          pCruiseOptions,
          lVisited,
          0,
          pResolveOptions,
          pTranspileOptions,
          pIncrementalCache,
          lDirtySources,
        ),
      );
    }
  }
  return lResult;
}

function toDependencyAsModule(pToListItem) {
  return {
    source: pToListItem.resolved,
    followable: pToListItem.followable,
    coreModule: pToListItem.coreModule,
    couldNotResolve: pToListItem.couldNotResolve,
    matchesDoNotFollow: pToListItem.matchesDoNotFollow,
    dependencyTypes: pToListItem.dependencyTypes,
    dependencies: [],
  };
}
/**
 *
 * @param {IModule[]} pModules
 * @param {IModule} pModule
 * @returns {IModule[]}
 */
function complete(pModules, pModule) {
  /** @type {IDependency[]} */
  const lUncoveredDependencies = [];
  for (const lDependency of pModule.dependencies) {
    if (
      !lDependency.followable &&
      !pModules.some(({ source }) => source === lDependency.resolved) &&
      !lUncoveredDependencies.some(
        ({ resolved }) => resolved === lDependency.resolved,
      )
    ) {
      lUncoveredDependencies.push(lDependency);
    }
  }
  return pModules
    .concat(pModule)
    .concat(lUncoveredDependencies.map(toDependencyAsModule));
}

function removeExcludedDynamicDependencies(pModule, pExclude) {
  // no need to do the 'path' thing as that was addressed in extractFileDirectoryArray already
  return {
    ...pModule,
    dependencies: pModule.dependencies.filter(
      ({ dynamic }) =>
        !Object.hasOwn(pExclude, "dynamic") || pExclude.dynamic !== dynamic,
    ),
  };
}

/**
 * Recursively runs through the modules matching the pFileDirectoryArray and
 * returns an array of all the modules it finds that way.
 *
 * @param {string[]} pFileDirectoryArray
 * @param {IStrictCruiseOptions} pCruiseOptions
 * @param {IResolveOptions} pResolveOptions
 * @param {ITranspileOptions} pTranspileOptions
 * @param {{
 *   getDirtySources: (pInitialSources: string[]) => Set<string>,
 *   getReusableModule: (pFileName: string, pCruiseOptions: IStrictCruiseOptions) => ({ dependencies: IDependency[], experimentalStats?: any } | null)
 * } | null=} pIncrementalCache
 * @returns {Partial<IModule[]>}
 */
export default function extract(
  pFileDirectoryArray,
  pCruiseOptions,
  pResolveOptions,
  pTranspileOptions,
  pIncrementalCache = null,
) {
  clearCaches();

  const lReturnValue = extractFileDirectoryArray(
    pFileDirectoryArray,
    pCruiseOptions,
    pResolveOptions,
    pTranspileOptions,
    pIncrementalCache,
  )
    .reduce(complete, [])
    .map((pModule) =>
      removeExcludedDynamicDependencies(pModule, pCruiseOptions.exclude),
    );
  pResolveOptions.fileSystem.purge();
  clearCaches();
  return lReturnValue;
}
