/* oxlint-disable no-bitwise -- that's how pseudo random generators work */
/**
 * Small seeded pseudo random number generator (mulberry32), so corpus and
 * statistics are repeatable.
 *
 * @param {number} pSeed
 * @returns {() => number} - returns numbers in [0, 1)
 */
export function createRandom(pSeed) {
  let lState = pSeed >>> 0;

  return () => {
    lState = (lState + 0x6d2b79f5) >>> 0;
    let lValue = lState;
    lValue = Math.imul(lValue ^ (lValue >>> 15), lValue | 1);
    lValue ^= lValue + Math.imul(lValue ^ (lValue >>> 7), lValue | 61);
    return ((lValue ^ (lValue >>> 14)) >>> 0) / 4_294_967_296;
  };
}
