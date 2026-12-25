import isSameViolation from "./summarize/is-same-violation.mjs";
import { bus } from "#utl/bus.mjs";

function softenModuleViolation(
  pRule,
  pModuleSource,
  pKnownModuleViolations,
  pSoftenedSeverity,
) {
  return {
    ...pRule,
    severity: pKnownModuleViolations.some(
      (pKnownError) =>
        pKnownError.from === pModuleSource &&
        pKnownError.rule.name === pRule.name,
    )
      ? pSoftenedSeverity
      : pRule.severity,
  };
}

function softenDependencyViolation(
  pViolationKey,
  pKnownDependencyViolations,
  pSoftenedSeverity,
) {
  return {
    ...pViolationKey.rule,
    severity: pKnownDependencyViolations.some((pKnownError) =>
      isSameViolation(pKnownError, pViolationKey),
    )
      ? pSoftenedSeverity
      : pViolationKey.rule.severity,
  };
}

function softenDependencyViolations(
  pDependency,
  pFrom,
  pTo,
  pKnownDependencyViolations,
  pSoftenedSeverity,
) {
  if (!pDependency.valid) {
    return {
      ...pDependency,
      rules: pDependency.rules.map((pRule) =>
        softenDependencyViolation(
          {
            rule: pRule,
            from: pFrom,
            to: pTo,
            cycle: pDependency.cycle,
          },
          pKnownDependencyViolations,
          pSoftenedSeverity,
        ),
      ),
    };
  }
  return pDependency;
}

/**
 *
 * @param {import("../../types/cruise-result.mjs").IModule} pModule
 * @param {import("../../types/baseline-violations.mjs").IBaselineViolations} pKnownViolations
 * @param {import("../../types/shared-types.mjs").SeverityType} pSoftenedSeverity
 * @returns {import("../../types/cruise-result.mjs").IModule}
 */
function softenKnownViolation(pModule, pKnownViolations, pSoftenedSeverity) {
  let lReturnValue = pModule;

  if (!pModule.valid) {
    lReturnValue = {
      ...pModule,
      rules: pModule.rules.map((pRule) =>
        softenModuleViolation(
          pRule,
          pModule.source,
          pKnownViolations.filter((pKnownViolation) =>
            ["module", "reachability"].includes(pKnownViolation.type),
          ),
          pSoftenedSeverity,
        ),
      ),
    };
  }

  lReturnValue = {
    ...lReturnValue,
    dependencies: pModule.dependencies.map((pDependency) =>
      softenDependencyViolations(
        pDependency,
        pModule.source,
        pDependency.resolved,
        pKnownViolations.filter((pKnownViolation) =>
          ["dependency", "cycle", "instability"].includes(pKnownViolation.type),
        ),
        pSoftenedSeverity,
      ),
    ),
  };

  return lReturnValue;
}

/**
 *
 * @param {import("../../types/cruise-result.mjs").IFolder} pFolder
 * @param {import("../../types/baseline-violations.mjs").IBaselineViolations} pKnownViolations
 * @param {import("../../types/shared-types.mjs").SeverityType} pSoftenedSeverity
 * @returns {import("../../types/cruise-result.mjs").IFolder}
 */
function softenKnownFolderViolation(
  pFolder,
  pKnownViolations,
  pSoftenedSeverity,
) {
  const lKnownFolderViolations = pKnownViolations.filter((pKnownViolation) =>
    ["folder", "cycle", "instability"].includes(pKnownViolation.type),
  );

  return {
    ...pFolder,
    dependencies: pFolder.dependencies.map((pDependency) =>
      softenDependencyViolations(
        pDependency,
        pFolder.name,
        pDependency.name,
        lKnownFolderViolations,
        pSoftenedSeverity,
      ),
    ),
  };
}

/**
 *
 * @param {import("../../types/cruise-result.mjs").IFolder[]} pFolders
 * @param {import("../../types/baseline-violations.mjs").IBaselineViolations} pKnownViolations
 * @param {boolean} pIgnoreKnown
 * @param {import("../../types/shared-types.mjs").SeverityType} pSoftenedSeverity
 * @returns {import("../../types/cruise-result.mjs").IFolder[]}
 */
export function softenKnownFolderViolations(
  pFolders,
  pKnownViolations,
  pIgnoreKnown,
  pSoftenedSeverity = "ignore",
) {
  if (pKnownViolations && !(pIgnoreKnown === false)) {
    return pFolders.map((pFolder) =>
      softenKnownFolderViolation(pFolder, pKnownViolations, pSoftenedSeverity),
    );
  }
  return pFolders;
}

/**
 *
 * @param {import("../../types/cruise-result.mjs").IModule[]} pModules
 * @param {import("../../types/baseline-violations.mjs").IBaselineViolations} pKnownViolations
 * @param {boolean} pIgnoreKnown
 * @param {import("../../types/shared-types.mjs").SeverityType} pSoftenedSeverity
 * @returns {import("../../types/cruise-result.mjs").IModule[]}
 */
export default function softenKnownViolations(
  pModules,
  pKnownViolations,
  pIgnoreKnown,
  pSoftenedSeverity = "ignore",
) {
  if (pKnownViolations && !(pIgnoreKnown === false)) {
    bus.info("analyze: compare to known violations");
    return pModules.map((pModule) =>
      softenKnownViolation(pModule, pKnownViolations, pSoftenedSeverity),
    );
  }
  return pModules;
}
