/* eslint-disable security/detect-non-literal-regexp */
const REGEXP_CACHE = new Map();

/**
 * Returns a cached RegExp instance for the given pattern.
 *
 * See ./regex-cache.md for design considerations
 *
 * @param {string} pPattern
 * @returns {RegExp}
 */
export function getCachedRegExp(pPattern) {
  if (!REGEXP_CACHE.has(pPattern)) {
    REGEXP_CACHE.set(pPattern, new RegExp(pPattern));
  }
  return REGEXP_CACHE.get(pPattern);
}

export function clearRegExpCache() {
  REGEXP_CACHE.clear();
}

/**
 * If there is at least one group expression in the given pRulePath
 * return the first matched one.
 *
 * Return null in all other cases.
 *
 * This fills our current need. Later we can expand it to return all group
 * matches.
 *
 * @param {import("../../types/restrictions.mjs").IFromRestriction} pFromRestriction
 * @param {string} pActualPath
 * @returns {string[]|null}
 */
export function extractGroups(pFromRestriction, pActualPath) {
  let lReturnValue = [];

  if (pFromRestriction.path) {
    // @ts-expect-error pFromRestriction.path can be a string | string[] | null
    // except before it enters here it has already been 'normalized' to a string
    // so it can be safely passed to match. The right solution here (TODO)
    // is to create a separate type for NormalizedFromRestriction
    const lMatchResult = getCachedRegExp(pFromRestriction.path).exec(
      pActualPath,
    );

    if (lMatchResult && lMatchResult.length > 1) {
      // keep group positions: an unmatched optional group is
      // undefined, and dropping it would shift later groups
      // into the wrong $n placeholder. Keep the placeholder itself
      // for an unmatched group: an empty string would turn e.g.
      // "$1|$2" into "|b", a regex with an empty alternative that
      // matches every path.
      lReturnValue = lMatchResult.map(
        (pResult, pIndex) => pResult ?? `$${pIndex}`,
      );
    }
  }
  return lReturnValue;
}

/**
 *
 * Examples:
 * replaceGroupPlaceholders("./src/components/$1", ["wholematch", "lala-component"]) =>
 *   './src/components/lala-component'
 *
 * replaceGroupPlaceholders("./test/components/$1/$2.spec.js$", ["wholematch", "lala-component", "things"]) =>
 *   './test/components/lala-component/things.spec.js$'
 *
 * @param {string} pString
 * @param {string[]} pExtractedGroups - note that when using the result of a
 * regex match, the 0th index contains the whole matched string and indices
 * > 1 contain matched groups
 * @returns {string} pString with the matching groups replaced with the
 * groups from pExtractedgroups
 */
export function replaceGroupPlaceholders(pString, pExtractedGroups) {
  return pExtractedGroups.reduce(
    (pAll, pThis, pIndex) =>
      pAll.replaceAll(new RegExp(`\\$${pIndex}`, "g"), pThis),
    pString,
  );
}
