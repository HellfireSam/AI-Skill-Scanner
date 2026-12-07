/**
 * Resizable split panes: pure maths shared by the single-turn Question surface
 * and the Conversation case-file rail.
 *
 * No database, browser or network: these are the clamp, pointer-mapping,
 * keyboard-step, persistence and ARIA functions the two surfaces share. The
 * component behaviour they back is covered by the acceptance journey.
 *
 * Run with: npm run test:split-pane
 */

import {
  clampSplitValue,
  describeSplitValue,
  parseStoredSplitValue,
  splitAriaPercent,
  splitValueFromPointer,
  stepSplitValue,
} from "../src/lib/split-pane";

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${message}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${message}`);
  }
}

function equal(actual: unknown, expected: unknown, message: string): void {
  assert(JSON.stringify(actual) === JSON.stringify(expected), message);
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    console.error(`    expected: ${JSON.stringify(expected)}`);
    console.error(`    actual:   ${JSON.stringify(actual)}`);
  }
}

function main(): void {
  const fraction = { min: 0.25, max: 0.65, defaultValue: 5 / 12 };
  const pixels = { min: 240, max: 480, defaultValue: 336 };

  console.log("Clamping");
  equal(clampSplitValue(0.5, 0.25, 0.65), 0.5, "a value inside the bounds is unchanged");
  equal(clampSplitValue(0.1, 0.25, 0.65), 0.25, "a value below the minimum clamps up");
  equal(clampSplitValue(0.9, 0.25, 0.65), 0.65, "a value above the maximum clamps down");
  equal(clampSplitValue(Number.NaN, 0.25, 0.65), 0.25, "a non-finite value falls back to the minimum");
  equal(clampSplitValue(200, 240, 480), 240, "a pixel value below the minimum clamps up");

  console.log("Pointer mapping");
  equal(
    splitValueFromPointer({
      pointerX: 500,
      containerLeft: 100,
      containerWidth: 1000,
      unit: "fraction",
      ...fraction,
    }),
    // (500 − 100) / 1000 = 0.4
    0.4,
    "a fraction split follows the pointer as a share of the container width",
  );
  equal(
    splitValueFromPointer({
      pointerX: 20,
      containerLeft: 100,
      containerWidth: 0,
      unit: "fraction",
      ...fraction,
    }),
    0.25,
    "a zero-width container divides by one and clamps rather than producing Infinity",
  );
  equal(
    splitValueFromPointer({
      pointerX: 700,
      containerLeft: 100,
      containerWidth: 1200,
      unit: "pixels",
      ...pixels,
    }),
    480,
    "a pixel split measures from the container's leading edge and clamps",
  );
  equal(
    splitValueFromPointer({
      pointerX: 100 + 336 + 8,
      containerLeft: 100,
      containerWidth: 1200,
      unit: "pixels",
      ...pixels,
      grabOffset: 8,
    }),
    336,
    "the grab offset stops the pane edge jumping when the drag begins",
  );

  console.log("Keyboard stepping");
  equal(Number(stepSplitValue(0.4, -1, 0.02, 0.25, 0.65).toFixed(2)), 0.38, "one step left moves the divider back");
  equal(Number(stepSplitValue(0.4, 1, 0.02, 0.25, 0.65).toFixed(2)), 0.42, "one step right moves the divider forward");
  equal(stepSplitValue(0.25, -1, 0.02, 0.25, 0.65), 0.25, "stepping past the minimum stops at the minimum");
  equal(stepSplitValue(336, 1, 16, 240, 480), 352, "a pixel split steps in pixels");

  console.log("Persistence");
  equal(parseStoredSplitValue("0.5", fraction), 0.5, "a stored fraction is restored");
  equal(parseStoredSplitValue(null, fraction), 5 / 12, "a missing value restores the default");
  equal(parseStoredSplitValue("", fraction), 5 / 12, "an empty value restores the default");
  equal(parseStoredSplitValue("wide", fraction), 5 / 12, "a non-numeric value restores the default");
  equal(parseStoredSplitValue("0.01", fraction), 0.25, "an out-of-range stored value is clamped, not trusted");
  equal(parseStoredSplitValue("480", pixels), 480, "a stored pixel width is restored");

  console.log("Accessible value");
  equal(splitAriaPercent(0.25, 0.25, 0.65), 0, "the minimum is 0 percent of the range");
  equal(splitAriaPercent(0.65, 0.25, 0.65), 100, "the maximum is 100 percent of the range");
  equal(splitAriaPercent(5 / 12, 0.25, 0.65), 42, "the default split reports its share of the range");
  equal(describeSplitValue(5 / 12, "fraction"), "42% wide", "a fraction is described as a percentage");
  equal(describeSplitValue(336, "pixels"), "336 pixels wide", "a pixel width is described as pixels");

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main();
