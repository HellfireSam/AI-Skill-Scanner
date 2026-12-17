import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * Manage Accounts (T-20261214-004): the Directory leads the page; **New account**
 * in the page head opens the add-account workflow as a right-hand drawer (the
 * shared Dialog primitive) with focus management, Escape/Cancel/Close/backdrop
 * dismissal, the invite-link result kept as a state of the page, and the
 * Directory's Function / Department / Keyword filters. The existing account
 * semantics stay: the Account column shows the shipped state and only the
 * allowed invite/reissue action.
 */

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL?.trim() || "admin@hk.pwc.com";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "admin";

test.use({
  viewport: { width: 1440, height: 950 },
  permissions: ["clipboard-read", "clipboard-write"],
});

async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/admin\/dashboard$/, { timeout: 120_000 });
}

test("Manage Accounts: directory-led page, New account drawer, filters and invite results", async ({ page }) => {
  test.setTimeout(300_000);
  const stamp = `${Date.now()}.${Math.random().toString(16).slice(2, 8)}`;
  const newName = `Accounts Drawer ${stamp}`;
  const newEmail = `accounts.drawer.${stamp}@hk.pwc.com`;
  const secondName = `Accounts Drawer Two ${stamp}`;
  const secondEmail = `accounts.drawer.two.${stamp}@hk.pwc.com`;

  await signIn(page, ADMIN_EMAIL, ADMIN_PASSWORD);
  await page.goto("/admin/people");

  // The Directory leads: the invite form is not on the page until New account
  // opens the drawer, and there is no header action other than that button.
  await expect(page.getByRole("heading", { name: "Manage Accounts", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Directory", level: 2 })).toBeVisible();
  await expect(page.getByLabel("Name")).toHaveCount(0);
  await expect(page.getByLabel("Email")).toHaveCount(0);
  const newAccount = page.getByRole("button", { name: "New account", exact: true });
  await expect(newAccount).toBeVisible();
  await expect(newAccount).toHaveAttribute("aria-haspopup", "dialog");
  await expect(newAccount).toHaveAttribute("aria-controls", "employee-access-drawer");
  await expect(newAccount).toHaveAttribute("aria-expanded", "false");
  const dirStatus = page.locator('p[role="status"]').first();
  await expect(dirStatus).toHaveText(/^Showing all \d+ people$/);
  const initialCount = Number((await dirStatus.innerText()).match(/\d+/)?.[0]);
  expect(Number.isInteger(initialCount) && initialCount > 0).toBe(true);
  await expect(page.locator("table.data tbody tr").first()).toBeVisible();

  // Directory toolbar (#416): the shared List controls carry Keyword, Function,
  // Department and Sort by; state is URL-held while filtering stays client-side.
  const filters = page.getByRole("search", { name: "Directory controls" });
  await expect(filters.getByLabel("Function")).toBeVisible();
  await expect(filters.getByLabel("Department")).toBeVisible();
  await expect(filters.getByLabel("Sort by")).toHaveValue("name");
  await filters.getByLabel("Function").selectOption({ label: "IT" });
  await expect(page).toHaveURL(/function=IT/);
  await expect(dirStatus).toHaveText(new RegExp(`^Showing \\d+ of ${initialCount} people$`));
  await expect(page.getByRole("row").filter({ hasText: "Amara Okafor" })).toHaveCount(0);
  // Function narrows Department: Finance is Business-only and is not offered.
  await expect(filters.getByLabel("Department").locator("option")).toHaveText([
    "All departments",
    "IT Service Desk",
    "IT Infrastructure",
  ]);
  await filters.getByLabel("Department").selectOption({ label: "IT Service Desk" });
  await expect(page).toHaveURL(/function=IT&department=IT/);
  await expect(dirStatus).toHaveText(new RegExp(`^Showing \\d+ of ${initialCount} people$`));
  // Reload restores the toolbar state from the URL.
  await page.reload();
  const reloadedFilters = page.getByRole("search", { name: "Directory controls" });
  await expect(reloadedFilters.getByLabel("Function")).toHaveValue("IT");
  await expect(reloadedFilters.getByLabel("Department")).toHaveValue("IT Service Desk");
  await reloadedFilters.getByLabel("Function").selectOption({ label: "All functions" });
  await reloadedFilters.getByLabel("Department").selectOption({ label: "All departments" });
  await expect(dirStatus).toHaveText(`Showing all ${initialCount} people`);
  await reloadedFilters.getByLabel("Keyword").fill("Amara");
  await expect(page.getByRole("row").filter({ hasText: "Amara Okafor" }).first()).toBeVisible();
  await reloadedFilters.getByLabel("Keyword").fill("no-such-person-xyz");
  await expect(page.getByText("No people match those filters", { exact: true })).toBeVisible();
  await expect(page.getByText("Clear the Function, Department or Keyword filter to see the full Directory.")).toBeVisible();
  await reloadedFilters.getByLabel("Keyword").fill("");
  await expect(dirStatus).toHaveText(`Showing all ${initialCount} people`);
  // Sort by Function pushes a URL entry; reload restores it; Name A–Z resets it.
  await reloadedFilters.getByLabel("Sort by").selectOption("function");
  await expect(page).toHaveURL(/sort=function/);
  await page.reload();
  const sortedFilters = page.getByRole("search", { name: "Directory controls" });
  await expect(sortedFilters.getByLabel("Sort by")).toHaveValue("function");
  await sortedFilters.getByLabel("Sort by").selectOption("name");
  await expect(page).not.toHaveURL(/sort=/);
  await expect(page.getByRole("row").filter({ hasText: "Amara Okafor" }).first()).toBeVisible();

  // New account opens the right-hand Dialog panel: focus moves to Name, the
  // trigger points at the panel, Escape closes it and focus returns to the
  // button.
  await newAccount.click();
  const dialog = page.getByRole("dialog", { name: "Employee access" });
  await expect(dialog).toBeVisible();
  await expect(page.locator("#employee-access-drawer")).toBeVisible();
  await expect(newAccount).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByLabel("Name")).toBeFocused();
  await expect(dialog.getByText("Create a new account and its invite link in one step.")).toBeVisible();
  await expect(dialog.getByText("To invite someone already in the directory below, use the Account column.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Create account & invite" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(newAccount).toBeFocused();

  // The shared Dialog traps Tab inside the panel: from the first focusable
  // (Close) Shift+Tab wraps to the last (Cancel), and Tab wraps back. The
  // secondary Close button dismisses and returns focus.
  await newAccount.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).focus();
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(newAccount).toBeFocused();

  // A backdrop click dismisses too; focus returns to New account.
  await newAccount.click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(100, 100);
  await expect(dialog).toHaveCount(0);
  await expect(newAccount).toBeFocused();

  // Open the workflow and create an account: the result is a state of the page
  // inside the drawer, with the invite link and its Copy link / Done /
  // Create another account actions.
  await newAccount.click();
  await page.getByLabel("Name").fill(newName);
  await page.getByLabel("Email").fill(newEmail);
  await page.getByLabel("Job title").fill("Senior Consultant");
  await page.locator("#employee-access-drawer").getByLabel("Function").selectOption({ label: "IT" });
  await page.locator("#employee-access-drawer").getByLabel("Department").selectOption({ label: "IT Service Desk" });
  await dialog.getByRole("button", { name: "Create account & invite" }).click();
  await expect(dialog.getByText("Invite links to pass on out of band", { exact: true })).toBeVisible();
  const resultInvite = dialog.locator("code").filter({ hasText: "/invite/" });
  await expect(resultInvite).toBeVisible();
  await expect(resultInvite).toContainText("/invite/");
  await expect(dialog.getByRole("button", { name: "Done" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Create another account" })).toBeVisible();
  await dialog.getByRole("button", { name: "Copy link" }).click();
  await expect(dialog.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("/invite/");

  // Done closes the drawer and leaves the link in the shipped Invite links band
  // above the Directory; the new row is marked with its pending-invite state and
  // the Reissue link action (existing account semantics kept).
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Invite links to pass on out of band" })).toBeVisible();
  await expect(page.locator("code").filter({ hasText: "/invite/" }).first()).toBeVisible();
  const newRow = page.getByRole("row").filter({ hasText: newName }).first();
  await expect(newRow).toBeVisible();
  await expect(newRow).toContainText("Invite pending");
  await expect(newRow.getByRole("button", { name: "Reissue link" })).toBeVisible();
  await expect(dirStatus).toHaveText(`Showing all ${initialCount + 1} people`);

  // New account opens a fresh form after Done; Cancel closes it and restores
  // focus to the page-head button.
  await newAccount.click();
  await expect(dialog).toBeVisible();
  await expect(page.getByLabel("Name")).toHaveValue("");
  await expect(page.getByLabel("Email")).toHaveValue("");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(newAccount).toBeFocused();

  // Create another account: the result's Create another account action returns
  // to a fresh form, focused on Name; Cancel closes it and the band carries both
  // invite links. The second Directory row is present too.
  await newAccount.click();
  await page.getByLabel("Name").fill(secondName);
  await page.getByLabel("Email").fill(secondEmail);
  await page.getByLabel("Job title").fill("Manager");
  await page.locator("#employee-access-drawer").getByLabel("Function").selectOption({ label: "IT" });
  await page.locator("#employee-access-drawer").getByLabel("Department").selectOption({ label: "IT Infrastructure" });
  await dialog.getByRole("button", { name: "Create account & invite" }).click();
  await expect(dialog.getByText("Invite links to pass on out of band", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Create another account" }).click();
  await expect(page.getByLabel("Name")).toHaveValue("");
  await expect(page.getByLabel("Name")).toBeFocused();
  await expect(page.getByLabel("Email")).toHaveValue("");
  await expect(dialog.getByRole("button", { name: "Create account & invite" })).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(newAccount).toBeFocused();
  await expect(page.locator("code").filter({ hasText: "/invite/" })).toHaveCount(2);
  await expect(page.getByRole("row").filter({ hasText: secondName }).first()).toContainText(
    "Invite pending",
  );
  await expect(dirStatus).toHaveText(`Showing all ${initialCount + 2} people`);
});
