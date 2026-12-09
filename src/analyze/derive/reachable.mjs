/* eslint-disable security/detect-object-injection, no-inline-comments */
import {
  matchToModulePath,
  matchToModulePathNot,
} from "#validate/matchers.mjs";
import { getCachedRegExp, extractGroups } from "#utl/regex-util.mjs";

function isReachableRule(pRule) {
  return Object.hasOwn(pRule?.to ?? {}, "reachable");
}

function getReachableRules(pRuleSet) {
  return (pRuleSet?.forbidden ?? [])
    .filter(isReachableRule)
    .concat((pRuleSet?.allowed ?? []).filter(isReachableRule))
    .concat((pRuleSet?.required ?? []).filter(isReachableRule));
}

function isModuleInRuleFrom(pRule) {
  const lRuleFrom = pRule.from ?? pRule.module;
  if (!lRuleFrom) {
    return () => false;
  }
  const lRuleFromPathRE = lRuleFrom.path
    ? getCachedRegExp(lRuleFrom.path)
    : null;
  const lRuleFromPathNotRE = lRuleFrom.pathNot
    ? getCachedRegExp(lRuleFrom.pathNot)
    : null;

  return (pModule) => {
    if (lRuleFromPathRE && !lRuleFromPathRE.test(pModule.source)) {
      return false;
    }
    if (lRuleFromPathNotRE && lRuleFromPathNotRE.test(pModule.source)) {
      return false;
    }
    return true;
  };
}

function isModuleInRuleTo(pRule, pModuleTo, pModuleFrom) {
  const lGroups = pModuleFrom
    ? extractGroups(pRule.from ?? pRule.module, pModuleFrom.source)
    : [];

  return (
    matchToModulePath(pRule, pModuleTo, lGroups) &&
    matchToModulePathNot(pRule, pModuleTo, lGroups)
  );
}

function mergeReachableProperties(pModule, pRule, pIsReachable, pModuleFrom) {
  const lReachables = pModule.reachable || [];
  const lIndexExistingReachable = lReachables.findIndex(
    (pReachable) => pReachable.asDefinedInRule === pRule.name,
  );

  if (lIndexExistingReachable > -1) {
    lReachables[lIndexExistingReachable].value =
      lReachables[lIndexExistingReachable].value || pIsReachable;
    return lReachables;
  }
  lReachables.push({
    value: pIsReachable,
    asDefinedInRule: pRule.name,
    matchedFrom: pModuleFrom,
  });
  return lReachables;
}

function mergeReachesProperties(pFromModule, pToModule, pRule, pPath) {
  const lReaches = pFromModule.reaches || [];
  const lIndexExistingReachable = lReaches.findIndex(
    (pReachable) => pReachable.asDefinedInRule === pRule.name,
  );

  if (lIndexExistingReachable > -1) {
    const lModules =
      lReaches[lIndexExistingReachable].modules /* c8 ignore next */ || [];
    lModules.push({
      source: pToModule.source,
      via: pPath,
    });
    lReaches[lIndexExistingReachable].modules = lModules;
    return lReaches;
  }
  lReaches.push({
    asDefinedInRule: pRule.name,
    modules: [{ source: pToModule.source, via: pPath }],
  });
  return lReaches;
}

function hasCapturingGroups(pRule) {
  const lCapturingGroupPlaceholderRe = /\$[0-9]+/;

  return (
    lCapturingGroupPlaceholderRe.test(pRule?.to?.path ?? "") ||
    lCapturingGroupPlaceholderRe.test(pRule?.to?.pathNot ?? "")
  );
}

function buildGraphMaps(pGraph) {
  const lForwardMap = new Map();
  const lReverseMap = new Map();

  for (const lModule of pGraph) {
    const lEdges = (lModule.dependencies ?? []).map((pDependency) => ({
      name: pDependency.resolved,
      dependencyTypes: pDependency.dependencyTypes ?? [],
    }));

    lForwardMap.set(lModule.source, lEdges);
    for (const lEdge of lEdges) {
      let lPredecessors = lReverseMap.get(lEdge.name);
      if (!lPredecessors) {
        lPredecessors = [];
        lReverseMap.set(lEdge.name, lPredecessors);
      }
      lPredecessors.push(lModule.source);
    }
  }

  return { forwardMap: lForwardMap, reverseMap: lReverseMap };
}

function enqueuePredecessors(pNode, pReverseMap, pVisited, pQueue) {
  const lPredecessors = pReverseMap.get(pNode);
  if (!lPredecessors) {
    return;
  }
  for (const lPredecessor of lPredecessors) {
    if (!pVisited.has(lPredecessor)) {
      pVisited.add(lPredecessor);
      pQueue.push(lPredecessor);
    }
  }
}

function computeCanReachSet(pTargetSources, pReverseMap) {
  const lCanReach = new Set();
  const lQueue = [];

  for (const lTarget of pTargetSources) {
    enqueuePredecessors(lTarget, pReverseMap, lCanReach, lQueue);
  }

  let lHead = 0;
  while (lHead < lQueue.length) {
    enqueuePredecessors(lQueue[lHead++], pReverseMap, lCanReach, lQueue);
  }

  return lCanReach;
}

function recordOrigin(pTarget, pOrigin, pOrigins, pQueue) {
  const lTargetOrigins = pOrigins.get(pTarget);
  if (!lTargetOrigins) {
    pOrigins.set(pTarget, [pOrigin]);
    pQueue.push([pTarget, pOrigin]);
  } else if (lTargetOrigins.length < 2 && lTargetOrigins[0] !== pOrigin) {
    lTargetOrigins.push(pOrigin);
    pQueue.push([pTarget, pOrigin]);
  }
}

/**
 * Multi-source forward BFS recording up to two distinct origin `from` modules
 * per visited node (via paths of length >= 1). Keeping up to two origins lets
 * us answer in O(1) whether a node is reachable from some `from` module other
 * than itself, while bounding total work to O(|V| + |E|).
 */
function computeReachableOrigins(pFromSources, pForwardMap) {
  const lOrigins = new Map();
  const lQueue = [];

  for (const lFrom of pFromSources) {
    for (const lEdge of pForwardMap.get(lFrom)) {
      recordOrigin(lEdge.name, lFrom, lOrigins, lQueue);
    }
  }

  let lHead = 0;
  while (lHead < lQueue.length) {
    const [lCurrent, lOrigin] = lQueue[lHead++];
    for (const lEdge of pForwardMap.get(lCurrent) ?? []) {
      recordOrigin(lEdge.name, lOrigin, lOrigins, lQueue);
    }
  }

  return lOrigins;
}

function isReachableFromOther(pSource, pReachableOrigins) {
  const lOrigins = pReachableOrigins.get(pSource);
  return lOrigins ? lOrigins.some((pOrigin) => pOrigin !== pSource) : false;
}

function isReachableFromSet(pTarget, pFromSet, pReverseMap) {
  const lVisited = new Set();
  const lQueue = [];

  enqueuePredecessors(pTarget, pReverseMap, lVisited, lQueue);

  let lHead = 0;
  while (lHead < lQueue.length) {
    const lCurrent = lQueue[lHead++];
    if (pFromSet.has(lCurrent)) {
      return true;
    }
    enqueuePredecessors(lCurrent, pReverseMap, lVisited, lQueue);
  }

  return false;
}

function findReachableParents(pStart, pForwardMap) {
  const lVisited = new Set([pStart]);
  const lParent = new Map();
  const lQueue = [pStart];
  let lHead = 0;

  while (lHead < lQueue.length) {
    const lCurrent = lQueue[lHead++];
    for (const lEdge of pForwardMap.get(lCurrent) ?? []) {
      if (!lVisited.has(lEdge.name)) {
        lVisited.add(lEdge.name);
        lParent.set(lEdge.name, { prev: lCurrent, edge: lEdge });
        lQueue.push(lEdge.name);
      }
    }
  }

  return lParent;
}

function reconstructPath(pTarget, pParent) {
  const lPath = [];
  let lCursor = pTarget;

  while (pParent.has(lCursor)) {
    const lStep = pParent.get(lCursor);
    lPath.push(lStep.edge);
    lCursor = lStep.prev;
  }
  lPath.reverse();
  return lPath;
}

function addReachesToModule(
  pModule,
  pCandidateToModules,
  pForwardMap,
  pReachableRule,
  pCanReachTo,
) {
  if (pCanReachTo && !pCanReachTo.has(pModule.source)) {
    return pModule;
  }

  const lParent = findReachableParents(pModule.source, pForwardMap);
  if (lParent.size === 0) {
    return pModule;
  }

  for (const lToModule of pCandidateToModules) {
    if (
      lParent.has(lToModule.source) &&
      (pCanReachTo || isModuleInRuleTo(pReachableRule, lToModule, pModule))
    ) {
      pModule.reaches = mergeReachesProperties(
        pModule,
        lToModule,
        pReachableRule,
        reconstructPath(lToModule.source, lParent),
      );
    }
  }
  return pModule;
}

function addReachableToModule(
  pModule,
  pReachableRule,
  pFilteredFromModules,
  pHasGroups,
  pReachableOrigins,
  pReverseMap,
) {
  if (!pHasGroups) {
    if (!isModuleInRuleTo(pReachableRule, pModule)) {
      return pModule;
    }
    const lFirstMatchedFrom = pFilteredFromModules.find(
      (pFromModule) => pFromModule.source !== pModule.source,
    );
    if (!lFirstMatchedFrom) {
      return pModule;
    }
    pModule.reachable = mergeReachableProperties(
      pModule,
      pReachableRule,
      isReachableFromOther(pModule.source, pReachableOrigins),
      lFirstMatchedFrom.source,
    );
    return pModule;
  }

  const lMatchingFromSources = [];
  for (const lFromModule of pFilteredFromModules) {
    if (
      pModule.source !== lFromModule.source &&
      isModuleInRuleTo(pReachableRule, pModule, lFromModule)
    ) {
      lMatchingFromSources.push(lFromModule.source);
    }
  }
  if (lMatchingFromSources.length === 0) {
    return pModule;
  }

  const lIsReachable =
    isReachableFromOther(pModule.source, pReachableOrigins) &&
    isReachableFromSet(
      pModule.source,
      new Set(lMatchingFromSources),
      pReverseMap,
    );
  pModule.reachable = mergeReachableProperties(
    pModule,
    pReachableRule,
    lIsReachable,
    lMatchingFromSources[0],
  );
  return pModule;
}

function addReachabilityToGraph(
  pGraph,
  pReachableRule,
  pForwardMap,
  pReverseMap,
) {
  const lIsInRuleFrom = isModuleInRuleFrom(pReachableRule);
  const lFromModules = pGraph.filter(lIsInRuleFrom);
  const lHasGroups = hasCapturingGroups(pReachableRule);
  const lNeedsReaches =
    pReachableRule.to.reachable === true ||
    pReachableRule.name === "not-in-allowed";
  const lNeedsReachable =
    pReachableRule.to.reachable === false ||
    pReachableRule.name === "not-in-allowed" ||
    Boolean(pReachableRule.module);

  let lCandidateToModules = pGraph;
  let lCanReachTo = null;
  if (!lHasGroups && lNeedsReaches) {
    lCandidateToModules = pGraph.filter((pModule) =>
      isModuleInRuleTo(pReachableRule, pModule),
    );
    lCanReachTo = computeCanReachSet(
      lCandidateToModules.map((pModule) => pModule.source),
      pReverseMap,
    );
  }

  const lReachableOrigins = lNeedsReachable
    ? computeReachableOrigins(
        lFromModules.map((pModule) => pModule.source),
        pForwardMap,
      )
    : null;

  return pGraph.map((pModule) => {
    // mutating pModule intentionally for performance; callers pass a cloned graph
    let lModule = pModule;

    if (lNeedsReaches && lIsInRuleFrom(lModule)) {
      lModule = addReachesToModule(
        lModule,
        lCandidateToModules,
        pForwardMap,
        pReachableRule,
        lCanReachTo,
      );
    }
    if (lNeedsReachable) {
      lModule = addReachableToModule(
        lModule,
        pReachableRule,
        lFromModules,
        lHasGroups,
        lReachableOrigins,
        pReverseMap,
      );
    }
    return lModule;
  });
}

/**
 * Annotates modules in the dependency graph with `reaches` and `reachable`
 * properties for all reachability rules in the rule set.
 *
 * @param {import("../../../types/dependency-cruiser.mjs").IModule[]} pGraph
 * @param {import("../../../types/rule-set.mjs").IFlattenedRuleSet} pRuleSet
 * @returns {import("../../../types/dependency-cruiser.mjs").IModule[]}
 */
export default function deriveReachables(pGraph, pRuleSet) {
  const lReachableRules = pRuleSet ? getReachableRules(pRuleSet) : [];

  if (lReachableRules.length > 0) {
    const { forwardMap: lForwardMap, reverseMap: lReverseMap } =
      buildGraphMaps(pGraph);

    let lResultGraph = structuredClone(pGraph);
    for (const lRule of lReachableRules) {
      lResultGraph = addReachabilityToGraph(
        lResultGraph,
        lRule,
        lForwardMap,
        lReverseMap,
      );
    }
    return lResultGraph;
  }
  return pGraph;
}
