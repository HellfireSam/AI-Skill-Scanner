/**
 * Submission panel rules (ticket #19).
 *
 * The pure rules behind the Conversation Submission plate: when a Submission
 * counts as a declared answer, why the Finish action is blocked, and how
 * attachments are attached, removed and replaced before finish. Kept in one
 * module so the engine's finish rule and the UI's disabled/blocked state cannot
 * drift. No database, browser or network is needed.
 *
 * Run with: npm run test:submission
 */

import {
  attachSubmissionArtifact,
  detachSubmissionArtifact,
  finishBlocker,
  replaceSubmissionArtifact,
  submissionDraftFrom,
  submissionDraftsEqual,
  submissionHasContent,
  SUBMISSION_EMPTY_MESSAGE,
  SUBMISSION_TURNS_MESSAGE,
} from "../src/lib/submission-draft";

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

console.log("Submission content rule");
assert(submissionHasContent(null) === false, "no Submission has no declared answer");
assert(submissionHasContent({ text: "", artifactIds: [] }) === false, "empty text and no files is not a declared answer");
assert(submissionHasContent({ text: "   \n\t ", artifactIds: [] }) === false, "whitespace-only text is not a declared answer");
assert(submissionHasContent({ text: "Final brief.", artifactIds: [] }) === true, "non-empty text declares an answer");
assert(
  submissionHasContent({ text: "", artifactIds: [7] }) === true,
  "at least one attached file declares an answer without text",
);
assert(
  submissionHasContent({ text: "", artifactIds: [7, 8] }) === true,
  "several attached files declare an answer without text",
);

console.log("\nFinish rule");
equal(finishBlocker({ text: "", artifactIds: [] }, true), SUBMISSION_EMPTY_MESSAGE, "empty submission blocks finish with a clear message");
equal(finishBlocker({ text: "Final brief.", artifactIds: [] }, false), SUBMISSION_TURNS_MESSAGE, "no Turns blocks finish with a clear message");
equal(finishBlocker({ text: "", artifactIds: [3] }, false), SUBMISSION_TURNS_MESSAGE, "a file without Turns is still blocked by the Turn rule");
equal(finishBlocker({ text: "", artifactIds: [] }, false), SUBMISSION_TURNS_MESSAGE, "with no Turns the Turn rule is reported before the empty-Submission rule, matching the engine");
equal(finishBlocker({ text: "Final brief.", artifactIds: [] }, true), null, "text plus a Turn can finish");
equal(finishBlocker({ text: "", artifactIds: [3] }, true), null, "a file plus a Turn can finish");
assert(SUBMISSION_EMPTY_MESSAGE.includes("text") && SUBMISSION_EMPTY_MESSAGE.includes("file"), "the empty rule names text and files");

console.log("\nAttachment revisions");
const empty = { text: "", artifactIds: [] as number[] };
equal(attachSubmissionArtifact(empty, 5), { text: "", artifactIds: [5] }, "attaching a file records its id");
equal(attachSubmissionArtifact({ text: "", artifactIds: [5] }, 6), { text: "", artifactIds: [5, 6] }, "attaching another file appends its id");
equal(attachSubmissionArtifact({ text: "", artifactIds: [5] }, 5), { text: "", artifactIds: [5] }, "attaching the same file twice is a no-op");
equal(detachSubmissionArtifact({ text: "", artifactIds: [5, 6] }, 5), { text: "", artifactIds: [6] }, "removing a file drops only that id");
equal(detachSubmissionArtifact({ text: "", artifactIds: [5] }, 9), { text: "", artifactIds: [5] }, "removing an unknown file is a no-op");
equal(
  replaceSubmissionArtifact({ text: "", artifactIds: [5] }, 5, 9),
  { text: "", artifactIds: [9] },
  "replacing a file swaps the id in place",
);
equal(
  replaceSubmissionArtifact({ text: "", artifactIds: [5, 6] }, 5, 6),
  { text: "", artifactIds: [6] },
  "replacing with an already-attached file does not duplicate it",
);
equal(
  replaceSubmissionArtifact({ text: "", artifactIds: [5] }, 5, 5),
  { text: "", artifactIds: [5] },
  "replacing a file with itself is a no-op",
);

console.log("\nDraft equality (autosave suppression)");
const draft = { text: "Final brief.", artifactIds: [4, 5] };
assert(submissionDraftsEqual(draft, { text: "Final brief.", artifactIds: [4, 5] }) === true, "identical drafts compare equal");
assert(submissionDraftsEqual(draft, { text: "Final brief!", artifactIds: [4, 5] }) === false, "a text change makes drafts unequal");
assert(submissionDraftsEqual(draft, { text: "Final brief.", artifactIds: [5, 4] }) === false, "a changed attachment order makes drafts unequal");
assert(submissionDraftsEqual(draft, { text: "Final brief.", artifactIds: [4] }) === false, "a removed attachment makes drafts unequal");
assert(submissionDraftsEqual(empty, empty) === true, "two empty drafts compare equal");

console.log("\nDraft from a stored Submission");
equal(
  submissionDraftFrom({ text: "Final brief.", artifactIds: [4, 5] }),
  { text: "Final brief.", artifactIds: [4, 5] },
  "the editable draft copies the stored Submission content",
);
equal(submissionDraftFrom(null), empty, "a missing Submission starts empty");

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
