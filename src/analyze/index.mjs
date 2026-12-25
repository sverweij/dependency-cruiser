import analyzeModules from "./analyze-modules.mjs";
import aggregateToFolders from "./derive/folders/index.mjs";
import { softenKnownFolderViolations } from "./soften-known-violations.mjs";
import summarize from "./summarize/index.mjs";
import { bus } from "#utl/bus.mjs";

/**
 * Enriches the passed modules with things like cycle detection, validations,
 * metrics, folders and reachability & dependents analysis.
 *
 * Also adds a summary to the cruise result with common stats and the options
 * used in the cruise, so consumers of the cruise result (reporters, depcruise-fmt,
 * caching) can use that.
 *
 * @param {import("../../types/dependency-cruiser.mjs").IModule[]} pModules
 * @param {import("../../types/options.mjs").ICruiseOptions} pOptions
 * @param {string[]} pFileAndDirectoryArray
 * @returns {import("../../types/dependency-cruiser.mjs").ICruiseResult}
 */
export default function analyze(pModules, pOptions, pFileAndDirectoryArray) {
  const lModules = analyzeModules(pModules, pOptions);
  bus.info("analyze: aggregate to folders");
  const lFolders = aggregateToFolders(lModules, pOptions);
  if (lFolders.folders) {
    lFolders.folders = softenKnownFolderViolations(
      lFolders.folders,
      pOptions.knownViolations,
      pOptions.ignoreKnown,
    );
  }

  bus.info("analyze: summary");
  const lReturnValue = {
    modules: lModules,
    ...lFolders,
    summary: summarize(
      lModules,
      pOptions,
      pFileAndDirectoryArray,
      lFolders.folders,
    ),
  };

  return lReturnValue;
}
