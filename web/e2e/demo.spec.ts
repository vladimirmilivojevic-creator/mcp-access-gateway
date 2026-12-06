import { expect, test, type Page } from "@playwright/test";

async function logInAs(page: Page, firstName: string) {
  await page.goto("/");
  await expect(page.getByTestId("api-status")).toHaveText("API online");
  await page.getByRole("button", { name: `Log in as ${firstName}` }).click();
  await expect(page).toHaveURL(/\/console$/);
  await expect(page.getByTestId("guided-demo")).toBeVisible();
}

const step = (page: Page, n: number) => page.getByTestId(`step-${n}`).click();

test("an engineer searches, reads a profile and is kept out of a confidential project", async ({
  page,
}) => {
  await logInAs(page, "Ana");
  await step(page, 1);
  await expect(page.getByTestId("search-results")).toContainText(
    "Guideline: using AI coding assistants",
  );

  await step(page, 2);
  const item = page.getByTestId("fetched-item");
  await expect(item).toContainText("Lena Gruber");
  await expect(item).toContainText("skills:read");

  await step(page, 3);
  await expect(page.getByTestId("denial")).toContainText("source_denied");

  await step(page, 4);
  await expect(page.getByTestId("invoke-result")).toContainText("Model Context Protocol");

  await expect(page.getByTestId("audit-feed")).toContainText("invoke");
  await expect(page.getByTestId("token-panel")).toContainText("documents:read");
});

test("confidential data cannot flow into another source", async ({ page }) => {
  await logInAs(page, "Marko");
  await step(page, 2);
  await expect(page.getByTestId("fetched-item")).toContainText("confidential");
  await step(page, 3);
  await expect(page.getByTestId("outcome")).toContainText("denied (flow_blocked)");
  await expect(page.getByTestId("denial")).toContainText("flow_blocked");
  await step(page, 4);
  await expect(page.getByTestId("invoke-result")).toContainText('"flagged": true');
});

test("a changed tool is blocked until it matches its pin again", async ({ page }) => {
  await logInAs(page, "Lena");
  await step(page, 2);
  await expect(page.getByTestId("outcome")).toContainText("changed flag_outdated");
  await step(page, 3);
  await expect(page.getByTestId("outcome")).toContainText("tool_pin_mismatch");
  await step(page, 4);
  await expect(page.getByTestId("outcome")).toContainText("back to the reviewed tool");

  await page.getByRole("link", { name: "Registry" }).click();
  await expect(page.getByTestId("pin-flag_outdated")).toContainText("allowed");
  await page.getByRole("link", { name: "Audit log" }).click();
  await expect(page.getByText("Everyone (auditor view)")).toBeVisible();
  await expect(page.getByText("tool_pin_mismatch").first()).toBeVisible();
});

test("a contractor only reaches the documents source", async ({ page }) => {
  await logInAs(page, "Jonas");
  await step(page, 1);
  await expect(page.getByText("Searched: documents")).toBeVisible();
  await step(page, 2);
  await expect(page.getByTestId("denial")).toContainText("source_not_allowed");
});

test("a person can issue a token for an AI client", async ({ page }) => {
  await logInAs(page, "Ana");
  await page.getByRole("link", { name: "Connect an AI client" }).click();
  await page.getByRole("button", { name: /Issue token for Coding agent/ }).click();
  await expect(page.getByTestId("client-config")).toContainText('"Bearer ey');
});

test("pages ask for a sign-in when there is no session", async ({ page }) => {
  await page.goto("/console");
  await expect(page.getByRole("link", { name: "Choose a demo person" })).toBeVisible();
});
