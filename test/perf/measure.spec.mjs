import { deepEqual, equal } from "node:assert/strict";
import { sampleChildren } from "../../tools/perf/measure.mjs";

describe("[U] tools/perf/measure", () => {
  it("resolves child samples after ps output has been recorded", async () => {
    let lPsCallback;
    const lUsage = { cpu: new Map(), maxRss: 0 };
    let lCompleted = false;
    const lSample = sampleChildren(
      42,
      lUsage,
      (_pCommand, _pArgs, pCallback) => {
        lPsCallback = pCallback;
      },
    ).then(() => {
      lCompleted = true;
      return true;
    });

    await Promise.resolve();
    equal(lCompleted, false);
    lPsCallback(null, "42 99 64 00:00.25\n42 100 128 00:01.00\n");
    await lSample;

    deepEqual(
      [...lUsage.cpu],
      [
        ["99", 0.25],
        ["100", 1],
      ],
    );
    equal(lUsage.maxRss, 192 * 1024);
  });
});
