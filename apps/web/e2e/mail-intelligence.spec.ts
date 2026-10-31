import {existsSync} from "node:fs";
import {resolve} from "node:path";
import {expect, test, type Page} from "@playwright/test";
import {authDir} from "./support";

// Credentials come from the environment only. Nothing is committed to the repository.
// MAIL_E2E_IT_USER / MAIL_E2E_IT_PASSWORD: an IT member with mail.monitor.read (password sign-in, no MFA).
// Non-IT checks use the signed-in sessions written by global-setup (ADMIN and BD, neither granted mail access).
const itUser = process.env.MAIL_E2E_IT_USER;
const itPassword = process.env.MAIL_E2E_IT_PASSWORD;

async function signIn(page: Page, baseURL: string, username: string, password: string)
{
  const response = await page.request.post(`${baseURL}/api/auth/login`, {
    data: {username, password},
    headers: {origin: baseURL}
  });
  expect(response.status()).toBe(200);
}

test("unauthenticated visitors are sent to login", async ({page}) =>
{
  await page.goto("/workspace/mail-intelligence");
  await expect(page).toHaveURL(/\/login/);
});

test("IT member opens the Mail Intelligence dashboard", async ({page, baseURL}) =>
{
  test.skip(!itUser || !itPassword, "set MAIL_E2E_IT_USER and MAIL_E2E_IT_PASSWORD to run");
  await signIn(page, baseURL!, itUser!, itPassword!);
  await page.goto("/workspace/mail-intelligence");
  await expect(page.getByRole("heading", {name: "Mail Intelligence"})).toBeVisible();
  await expect(page.getByRole("button", {name: "All Mail Activity"})).toBeVisible();
});

test.describe("ADMIN is part of the IT team implicitly", () =>
{
  const state = resolve(authDir, "ADMIN.json");
  test.skip(!existsSync(state), "run global-setup first to create the role sessions");
  test.use({storageState: state});

  test("opens the monitoring desk and the IT team tab", async ({page}) =>
  {
    await page.goto("/workspace/mail-intelligence");
    await expect(page.getByRole("heading", {name: "Mail Intelligence"})).toBeVisible();
    await page.getByRole("button", {name: "IT Team"}).click();
    await expect(page.getByRole("button", {name: "Add to IT team"})).toBeVisible();
  });
});

test.describe("BD without a mail grant or IT team membership", () =>
{
  const state = resolve(authDir, "BD.json");
  test.skip(!existsSync(state), "run global-setup first to create the role sessions");
  test.use({storageState: state});

  test("sees only the neutral page with no monitoring wording", async ({page}) =>
  {
    await page.goto("/workspace/mail-intelligence");
    await expect(page.getByText("Page not available")).toBeVisible();
    await expect(page.getByRole("heading", {name: "Mail Intelligence"})).toHaveCount(0);
    await expect(page.getByText("Metadata monitoring", {exact: false})).toHaveCount(0);
  });

  test("is refused by the mail API even when calling it directly", async ({page, baseURL}) =>
  {
    const response = await page.request.get(`${baseURL}/api/enterprise/mail/overview`);
    expect(response.status()).toBe(403);
  });

  test("My mail says personal mail view is not enabled yet", async ({page, baseURL}) =>
  {
    await page.goto("/workspace/my-mail");
    await expect(page.getByRole("heading", {name: "My mail"})).toBeVisible();
    await expect(page.getByText("Personal mail view is not enabled yet")).toBeVisible();
    const response = await page.request.get(`${baseURL}/api/enterprise/mail/my/mailboxes`);
    expect(response.status()).toBe(404);
  });
});
