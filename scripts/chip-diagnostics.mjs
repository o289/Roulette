import assert from "node:assert/strict";
import {
  CHIP_DIAMETER_M,
  CHIP_OWNERS,
  CHIP_THICKNESS_M,
  DEFAULT_CHIP_UNIT_VALUES,
  chipPose,
  chipStackHeight,
  chipUnitValue,
  stackHeight,
  validateChipStack,
} from "../shared/games/common/state/chip-model.ts";

const ownerKeys = Object.keys(CHIP_OWNERS);
assert.deepEqual(ownerKeys, Object.keys(DEFAULT_CHIP_UNIT_VALUES));
for (const owner of ownerKeys) assert.equal(chipUnitValue(owner), 1);
assert.equal(chipUnitValue("red", { ...DEFAULT_CHIP_UNIT_VALUES, red: 7 }), 7);
assert.throws(() => chipUnitValue("red", { ...DEFAULT_CHIP_UNIT_VALUES, red: -1 }), RangeError);

for (let count = 0; count <= 160; count++) {
  const chips = Array.from({ length: count }, (_, i) => ({
    id: `stack-${i}`,
    owner: ownerKeys[i % ownerKeys.length],
    location: "spot-a",
  }));
  const report = validateChipStack(chips);
  assert.equal(report.count, count);
  assert.equal(report.height, count * CHIP_THICKNESS_M);
  assert.equal(chipStackHeight(chips), count * CHIP_THICKNESS_M);
  for (let i = 1; i < report.poses.length; i++) {
    assert.ok(Math.abs(report.poses[i].y - report.poses[i - 1].y - CHIP_THICKNESS_M) < 1e-9);
    assert.ok(
      Math.hypot(
        report.poses[i].x - report.poses[i - 1].x,
        report.poses[i].z - report.poses[i - 1].z,
      ) < CHIP_DIAMETER_M,
    );
  }
}

const mixed = [
  { id: "a", owner: "red", location: "spot-mix" },
  { id: "b", owner: "blue", location: "spot-mix" },
  { id: "c", owner: "gold", location: "spot-mix" },
  { id: "d", owner: "purple", location: "spot-mix" },
];
const mixedReport = validateChipStack(mixed);
assert.equal(mixedReport.uniqueIds, mixed.length);
assert.deepEqual(
  mixed.map((chip, i) => chipPose(chip, i)),
  mixed.map((chip, i) => chipPose(chip, i)),
);
assert.throws(() => validateChipStack([{ ...mixed[0] }, { ...mixed[1], id: "a" }]), /Duplicate/);
assert.throws(() => validateChipStack([mixed[0], { ...mixed[1], location: "other" }]), /location/);
assert.throws(() => stackHeight(-1), RangeError);
assert.throws(() => stackHeight(1.5), RangeError);
console.log(
  "PASS chip unit-value data, deterministic mixed-owner stacks, exact 3.3 mm pitch through 160 chips, overlap, duplicate IDs, locations, and invalid heights",
);
