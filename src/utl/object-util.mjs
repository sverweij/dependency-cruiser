/* eslint-disable security/detect-object-injection */

export function get(pObject, pPath, pDefault) {
  if (!pObject || !pPath) {
    return pDefault;
  }
  const lPathArray = pPath.match(/([^[.\]])+/g);

  let lReturnValue = pObject;
  for (const lKey of lPathArray) {
    if (
      lReturnValue === null ||
      lReturnValue === undefined ||
      !(lKey in Object(lReturnValue))
    ) {
      return pDefault;
    }
    lReturnValue = lReturnValue[lKey];
  }

  if (lReturnValue === undefined) {
    return pDefault;
  }
  return lReturnValue;
}

export function set(pObject, pPath, pValue) {
  const lPathArray = pPath.match(/([^[.\]])+/g);

  lPathArray.reduce((pPreviousObject, pKey, pIndex) => {
    if (pIndex === lPathArray.length - 1) {
      pPreviousObject[pKey] = pValue;
    } else if (!pPreviousObject[pKey]) {
      pPreviousObject[pKey] = {};
    }
    return pPreviousObject[pKey];
  }, pObject);
}

/**
 * @param {any} pObject
 * @param {string} pPath
 * @returns {boolean}
 */
export function has(pObject, pPath) {
  return get(pObject, pPath) !== undefined;
}
