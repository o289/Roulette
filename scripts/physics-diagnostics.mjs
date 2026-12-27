import {
  runConcurrentInitializationCheck,
  runConsecutiveDiagnostics,
  runPhysicsDiagnostics,
} from "../shared/games/common/wheel/wheel-physics.ts";

const frameRates = [30, 60, 144];
let passed = true;
for (const frameRate of frameRates) {
  const result = await runPhysicsDiagnostics(50, frameRate);
  const line = `${result.valid ? "PASS" : "FAIL"} ${frameRate} fps · ${result.outcomes.length} seeds · ${result.distinctResults} distinct pockets`;
  console.log(line);
  if (!result.valid) {
    passed = false;
    for (const outcome of result.outcomes.filter((item) => item.result === null))
      console.log(
        `  missed seed ${outcome.seed} at ${outcome.elapsed.toFixed(2)}s, r=${outcome.radius.toFixed(3)}m, y=${outcome.height.toFixed(3)}m`,
      );
  }
}
const consecutive = await runConsecutiveDiagnostics(50, 60);
console.log(
  `${consecutive.valid ? "PASS" : "FAIL"} 50 consecutive spins at 60 fps · ${consecutive.distinctResults} distinct pockets`,
);
if (!consecutive.valid) {
  passed = false;
  for (const outcome of consecutive.outcomes.filter((item) => item.result === null))
    console.log(
      `  missed spin ${outcome.spin} at ${outcome.elapsed.toFixed(2)}s, r=${outcome.radius.toFixed(3)}m, y=${outcome.height.toFixed(3)}m`,
    );
}
const concurrentInitialization = await runConcurrentInitializationCheck();
console.log(
  `${concurrentInitialization ? "PASS" : "FAIL"} concurrent Rapier initialization and worlds`,
);
if (!concurrentInitialization) passed = false;
if (!passed) process.exitCode = 1;
