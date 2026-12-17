import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

/**
 * The simple single-column answer-key Session surface (#422).
 *
 * Multiple choice and Ordering use one centred card with the Question statement
 * above the response on every mount (employee Attempt, admin Preview Run and
 * direct Session). The case-file workspace is absent: no rail, no Materials
 * viewer, no Expected output and no header Brief/Materials controls.
 */
export async function expectSimpleAnswerKeySurface(scope: Page | Locator): Promise<Locator> {
  const surface = scope.locator("[data-answer-key-surface]");
  await expect(surface).toBeVisible();
  await expect(surface).toHaveCount(1);

  const card = surface.locator("[data-answer-key-card]");
  await expect(card).toHaveCount(1);
  await expect(card.locator("[data-answer-key-statement]")).toBeVisible();
  await expect(card.locator("[data-answer-key-response]")).toBeVisible();
  const statementAboveResponse = await card.evaluate((node) => {
    const statement = node.querySelector("[data-answer-key-statement]");
    const response = node.querySelector("[data-answer-key-response]");
    return Boolean(
      statement &&
        response &&
        (statement.compareDocumentPosition(response) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    );
  });
  expect(statementAboveResponse, "the Question statement is at the top of the card").toBe(true);

  // No case-file workspace chrome on the simple surface.
  await expect(scope.locator(".chat-shell")).toHaveCount(0);
  await expect(scope.locator("#case-file-rail")).toHaveCount(0);
  await expect(scope.locator(".rail")).toHaveCount(0);
  await expect(scope.locator("#material-viewer")).toHaveCount(0);
  await expect(scope.locator(".material-viewer")).toHaveCount(0);
  await expect(scope.getByRole("button", { name: "Brief", exact: true })).toHaveCount(0);
  await expect(scope.getByRole("button", { name: "Materials", exact: true })).toHaveCount(0);
  await expect(scope.getByText("Expected output", { exact: true })).toHaveCount(0);
  await expect(scope.getByRole("heading", { name: "Problem statement", exact: true })).toHaveCount(0);
  return surface;
}

/** The weighted single-turn workspace (Single prompt) keeps the rail and Materials (Expected output shows when authored). */
export async function expectWeightedSingleTurnWorkspace(scope: Page | Locator): Promise<void> {
  await expect(scope.locator(".chat-shell")).toBeVisible();
  await expect(scope.locator("#case-file-rail")).toBeVisible();
  await expect(scope.locator("[data-answer-key-surface]")).toHaveCount(0);
  await expect(scope.getByRole("heading", { name: "Problem statement", exact: true })).toBeVisible();
  await expect(scope.getByRole("heading", { name: "Materials", exact: true })).toBeVisible();
}
