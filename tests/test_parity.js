"use strict";

const assert = require("assert");
const path = require("path");
const { execFileSync } = require("child_process");

const ECCLib = require(path.join(__dirname, "..", "web", "ecc.js"));

const exeName = process.platform === "win32" ? "test_ecc.exe" : "test_ecc";
const exePath = path.join(__dirname, exeName);

const rawJson = execFileSync(exePath, ["--dump-table"], { encoding: "utf8" });
const cppData = JSON.parse(rawJson);

assert.strictEqual(cppData.transitions.length, 80, "Esperadas 80 transicoes do binario C++");
assert.strictEqual(cppData.leds.length, 5, "Esperados 5 niveis de LEDs");

const jsEcc = new ECCLib.WaterLevelECC();

for (const row of cppData.transitions) {
  jsEcc.reset();
  jsEcc.setLastValidLevel(row.prev);
  const res = jsEcc.evaluate(row.raw);

  assert.strictEqual(
    res.correctedMask,
    row.corr,
    `correctedMask divergente para prev=${row.prev}, raw=${row.raw}`
  );
  assert.strictEqual(
    res.levelIndex,
    row.lvl,
    `levelIndex divergente para prev=${row.prev}, raw=${row.raw}`
  );
  assert.strictEqual(
    res.volumeLiters,
    row.vol,
    `volumeLiters divergente para prev=${row.prev}, raw=${row.raw}`
  );
  assert.strictEqual(
    res.percent,
    row.pct,
    `percent divergente para prev=${row.prev}, raw=${row.raw}`
  );
  assert.strictEqual(
    res.wasCorrected,
    row.wasCorr,
    `wasCorrected divergente para prev=${row.prev}, raw=${row.raw}`
  );
  assert.strictEqual(
    res.sequenceValid,
    row.seqValid,
    `sequenceValid divergente para prev=${row.prev}, raw=${row.raw}`
  );
  assert.strictEqual(
    res.severity,
    row.sev,
    `severity divergente para prev=${row.prev}, raw=${row.raw}`
  );
  assert.deepStrictEqual(
    res.faultTypes,
    row.faults,
    `faultTypes divergentes para prev=${row.prev}, raw=${row.raw}`
  );
}

for (const ledRow of cppData.leds) {
  const jsLed = ECCLib.computeAutoLeds(ledRow.lvl);
  assert.deepStrictEqual(
    jsLed,
    { red: ledRow.red, yellow: ledRow.yellow, green: ledRow.green },
    `LEDs divergentes para nivel ${ledRow.lvl}`
  );
}

// Verifica comportamento adicional de ECC desativado e deduplicacao em JS
jsEcc.reset();
const c1 = jsEcc.evaluate(0x05);
const c2 = jsEcc.evaluate(0x05);
assert.strictEqual(c1.correctedMask, 0x07);
assert.strictEqual(c1.totalCorrections, 1);
assert.strictEqual(c2.totalCorrections, 1);

jsEcc.setEccEnabled(false);
const disabledRes = jsEcc.evaluate(0x05);
assert.strictEqual(disabledRes.eccEnabled, false);
assert.strictEqual(disabledRes.correctedMask, 0x05);
assert.strictEqual(disabledRes.levelIndex, 2);
assert.strictEqual(disabledRes.wasCorrected, false);
assert.strictEqual(disabledRes.sequenceValid, false);
assert.strictEqual(disabledRes.severity, ECCLib.FaultSeverity.CORRECTED);

console.log("PASS: Paridade 100% confirmada entre C++ e JS (80/80 estados + 5 niveis de LEDs).");
