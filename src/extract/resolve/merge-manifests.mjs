import { uniq } from "#utl/array-util.mjs";

/* eslint-disable security/detect-object-injection */
function normalizeBundleManifestKeys(pManifest) {
  const lReturnValue = pManifest;

  if (pManifest.bundleDependencies) {
    pManifest.bundledDependencies = structuredClone(
      pManifest.bundleDependencies,
    );
    Reflect.deleteProperty(pManifest, "bundleDependencies");
  }
  if (pManifest.bundledDependencies === true) {
    pManifest.bundledDependencies = Object.keys(pManifest.dependencies || {});
  }
  return lReturnValue;
}

function mergeDependencyKey(pClosestDependencyKey, pFurtherDependencyKey) {
  return {
    ...pFurtherDependencyKey,
    ...pClosestDependencyKey,
  };
}

function mergeDependencyArray(pClosestDependencyKey, pFurtherDependencyKey) {
  return uniq(pClosestDependencyKey.concat(pFurtherDependencyKey));
}

function isInterestingKey(pKey) {
  return (
    pKey.endsWith("ependencies") || pKey === "workspaces" || pKey === "imports"
  );
}

function getDependencyKeys(pPackage) {
  return Object.keys(pPackage).filter(isInterestingKey);
}

function getJointUniqueDependencyKeys(pClosestPackage, pFurtherPackage) {
  return uniq(
    getDependencyKeys(pClosestPackage).concat(
      getDependencyKeys(pFurtherPackage),
    ),
  );
}

function isAnArrayKey(pKey) {
  return pKey.startsWith("bundle") || pKey === "workspaces";
}

function getWorkspacesAsArray(pWorkspaces) {
  if (Array.isArray(pWorkspaces)) {
    return pWorkspaces;
  }
  if (Array.isArray(pWorkspaces?.packages)) {
    return pWorkspaces.packages;
  }
  return [];
}

function getArrayValue(pManifest, pKey) {
  const lValue = pManifest?.[pKey];

  if (pKey === "workspaces") {
    return getWorkspacesAsArray(lValue);
  }
  return Array.isArray(lValue) ? lValue : [];
}

/**
 * returns an object with
 * - the *dependencies keys from both passed packages
 * - in each dependency key the merged dependencies of both packages
 *   in case of conflicts the dependency in the closest package 'wins'
 *
 * It takes into account each key ending in 'ependencies' - so dev, optional,
 * bundle, peer and regular dependencies are included.
 *
 * (This function exists for mono repos that use 'collective' dependencies)
 * @param  {any} pClosestManifest the contents of the package.json closer to the
 *                               source being perused (e.g. ./packages/sub/package.json)
 * @param  {any} pFurtherManifest the contents of a package.json further away
 *                               (e.g. ./package.json)
 * @returns {any}                 the combined dependency-keys within those manifests
 */
export default function mergeManifests(pClosestManifest, pFurtherManifest) {
  return getJointUniqueDependencyKeys(
    normalizeBundleManifestKeys(pClosestManifest),
    normalizeBundleManifestKeys(pFurtherManifest),
  )
    .map((pKey) => ({
      key: pKey,
      value: isAnArrayKey(pKey)
        ? mergeDependencyArray(
            getArrayValue(pClosestManifest, pKey),
            getArrayValue(pFurtherManifest, pKey),
          )
        : mergeDependencyKey(
            pClosestManifest?.[pKey] ?? {},
            pFurtherManifest?.[pKey] ?? {},
          ),
    }))
    .reduce((pJoinedObject, pJoinedKey) => {
      pJoinedObject[pJoinedKey.key] = pJoinedKey.value;
      return pJoinedObject;
    }, {});
}
