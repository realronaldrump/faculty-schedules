import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import { services, localProject } from "../server/firebase.js";
import { OWNER_UID } from "../src/utils/owner.js";

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST)
  throw new Error("Start the local Firestore and Auth emulators first.");
const { db, auth } = services();
assert.equal(db.projectId, localProject);
const origin = "http://127.0.0.1:5173";
const authOrigin = "http://127.0.0.1:9099";
const tag = randomUUID().slice(0, 8);
const password = "emulator-" + tag;
const addr = (name) => name + tag + "@baylor.edu";
const screenshots = process.env.ACCESS_SHOTS;
const browser = await chromium.launch({ headless: true });
const errors = [];
const shot = async (page, name) => {
  await page.locator("#loading-screen").waitFor({ state: "hidden" });
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  assert.ok(fits, name + " is too wide");
  if (screenshots) await page.screenshot({
    path: screenshots + "/" + name + ".png",
    fullPage: true,
    animations: "disabled",
    style: ".firebase-emulator-warning { display: none !important; }",
  });
};
const btn = (page, name) => page.getByRole("button", { name, exact: true });
const title = (page, name) => page.getByRole("heading", { name, exact: true });
const dashboard = (page) => page.getByRole("heading", { name: /^Welcome back(, .+)?$/, level: 1 });
async function pageAt(path, width = 390, context) {
  const session = context ?? await browser.newContext({ viewport: { width, height: 844 } });
  const page = await session.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", async (res) => {
    if (res.url().endsWith("/api/access") && !res.ok())
      errors.push(
        "Access response " + res.status() + " (" + res.request().postDataJSON()?.action + ") " + (await res.text().catch(() => "")).slice(0, 100),
      );
  });
  // Tests must never contact production, even if Vite was started incorrectly.
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return [origin, authOrigin, "http://127.0.0.1:8080"].includes(url.origin)
      ? route.continue()
      : route.abort();
  });
  // The emulator adds its own fixed footer on top of the bottom row on phones.
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = ".firebase-emulator-warning { pointer-events: none; }";
      document.head.appendChild(style);
    });
  });
  await page.goto(origin + path);
  return page;
}
async function seed(name, props = {}) {
  const uid = name === "owner" ? OWNER_UID : name + tag;
  const email = addr(name);
  if (uid === OWNER_UID)
    await auth.deleteUser(uid).catch((e) => {
      if (e.code !== "auth/user-not-found") throw e;
    });
  await auth.createUser({ uid, email, password, displayName: name, emailVerified: false });
  await db
    .collection("users")
    .doc(uid)
    .set({ uid, email, status: "active", disabled: false, displayName: name, ...props });
  return uid;
}
async function login(page, name) {
  await page.locator("#email").fill(addr(name));
  await page.locator("#password").fill(password);
  await btn(page, "Sign in").click();
}
async function register(page, name) {
  await page.locator("#name").fill("Test " + name);
  await page.locator("#email").fill(addr(name).toUpperCase());
  await page.locator("#password").fill(password);
  await btn(page, "Create account").click();
  await title(page, "Verify your email").waitFor();
  await page.getByText("Email sent.", { exact: false }).waitFor();
}
async function mailCode(name, type) {
  const response = await fetch(authOrigin + "/emulator/v1/projects/" + localProject + "/oobCodes");
  const code = (await response.json()).oobCodes?.find(
    (row) => row.email === addr(name) && row.requestType === type,
  );
  assert.ok(code, "Emulator email missing for " + type);
  return code.oobCode;
}
function actionPath(mode, code) {
  return "/account/action?" + new URLSearchParams({
    mode, oobCode: code, continueUrl: "https://example.org/ignore",
  });
}
async function verify(page, name) {
  const code = await mailCode(name, "VERIFY_EMAIL");
  const response = await fetch(
    authOrigin + "/identitytoolkit.googleapis.com/v1/accounts:update?key=demo",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ oobCode: code }),
    },
  );
  assert.ok(response.ok, "Could not verify emulator address");
  if (await btn(page, "I’ve verified").isVisible()) await btn(page, "I’ve verified").click();
}
try {
  const [delegateId] = await Promise.all([
    seed("delegate", { approverGrant: "test-" + tag, accessManager: true }),
    seed("owner"),
    seed("member"),
    seed("blocked", { status: "disabled", disabled: true }),
    db
      .collection("people")
      .doc(tag)
      .set({
        firstName: "Test",
        lastName: "Staff" + tag,
        email: addr("staff"),
        jobTitle: "Program Manager",
        roles: ["staff"],
      }),
  ]);
  const member = await pageAt("/admin/user-activity");
  await login(member, "member");
  await dashboard(member).waitFor();
  assert.equal(new URL(member.url()).pathname, "/dashboard");
  await btn(member, "Later").click();
  await member.reload();
  await dashboard(member).waitFor();
  assert.equal(await btn(member, "Later").count(), 0);
  await member.getByLabel("Search destinations").fill("access requests");
  assert.equal(await member.getByText("Access Requests", { exact: true }).count(), 0);
  console.log("Legacy sign-in, deferral, search and direct URL protections passed");

  // Simulate a verified legacy user whose original sync never reached the server.
  await auth.updateUser("member" + tag, { emailVerified: true });
  await member.reload();
  await dashboard(member).waitFor();
  const memberRow = db.doc("users/member" + tag);
  for (let attempt = 0; attempt < 30; attempt++) {
    if ((await memberRow.get()).get("verifiedAt")) break;
    await member.waitForTimeout(100);
  }
  assert.ok((await memberRow.get()).get("verifiedAt"));
  assert.equal(await btn(member, "Send verification email").count(), 0);
  console.log("Already verified account recovered without resending email");

  const agent = await pageAt("/admin/access-requests", 375);
  await login(agent, "delegate");
  await btn(agent, "Send verification email").click();
  assert.equal(await title(agent, "Current users").count(), 0);
  await agent.getByText("Email sent.", { exact: false }).waitFor();
  await agent.route("**/api/access", (route) => route.fulfill({
    status: 503, contentType: "application/json", body: "{}",
  }), { times: 1 });
  await verify(agent, "delegate");
  await agent.getByText("Email verified. Couldn’t update the dashboard.", { exact: true }).waitFor();
  assert.equal(await btn(agent, "Resend email").count(), 0);
  assert.equal(await btn(agent, "Grant access").count(), 0);
  assert.equal(errors.length, 1);
  assert.match(errors.shift(), /503/);
  await btn(agent, "Try again").click();
  await btn(agent, "Grant access").waitFor();
  await agent.goto(origin + "/admin/accounts");
  await dashboard(agent).waitFor();
  await agent.goto(origin + "/admin/access-requests");
  await btn(agent, "Grant access").waitFor();
  await btn(agent, "Open menu").click();
  const activePage = agent.getByRole("dialog").locator('nav [aria-current="page"]');
  await activePage.waitFor();
  assert.match(await activePage.innerText(), /Access Requests/);
  assert.ok(await activePage.evaluate((button) => {
    const menu = button.closest("nav").getBoundingClientRect();
    const row = button.getBoundingClientRect();
    return row.top >= menu.top && row.bottom <= menu.bottom;
  }), "The active page should be visible when the sidebar opens");
  await btn(agent, "Close menu").click();
  const current = agent.getByRole("region", { name: "Current users" });
  const inList = (list, account) => list.getByRole("listitem").filter({ hasText: addr(account) });
  const ownerEntry = inList(current, "owner");
  await ownerEntry.getByText("Owner", { exact: true }).waitFor({ timeout: 5000 });
  assert.equal(await ownerEntry.getByRole("button").count(), 0);
  assert.equal(await agent.getByText(/Last active|Private access history|Remove approvals/).count(), 0);
  assert.equal(await agent.getByText(addr("blocked"), { exact: true }).isVisible(), false);
  await shot(agent, "access");
  const removeMember = inList(current, "member").getByRole("button", { name: /Remove access/ });
  const dialog = agent.getByRole("dialog");
  await removeMember.click();
  await btn(dialog, "Cancel").click();
  await dashboard(member).waitFor();
  await removeMember.click();
  await btn(dialog, "Remove access").click();
  await title(member, "Account disabled").waitFor();
  await removeMember.waitFor({ state: "detached" });
  await agent.getByText(/Removed users/).first().click();
  const restoreMember = inList(agent, "member").getByRole("button", { name: /Restore access/ });
  await restoreMember.click();
  await btn(dialog, "Restore access").click();
  await dashboard(member).waitFor();
  await removeMember.waitFor();
  await inList(current, "delegate").getByRole("button", { name: /Remove my access/ }).click();
  assert.ok(await btn(dialog, "Remove my access").isDisabled());
  await btn(dialog, "Cancel").click();
  console.log("Protected owner, removal, restoration and open-session changes passed");
  await agent.getByText(/Removed users/).first().click();
  await btn(agent, "Grant access").click();
  await agent.locator("#access-find").fill("Staff" + tag);
  await agent.getByRole("button", { name: new RegExp("Staff" + tag) }).click();
  await agent.locator("#access-find").fill(addr("second"));
  await agent.getByRole("button", { name: /Use this address/ }).click();
  await shot(agent, "select");
  await btn(agent, "Preapprove (2)").click();
  await btn(agent, "Done").waitFor();
  assert.equal(await agent.getByRole("dialog").getByText("Preapproved for seven days").count(), 2);
  await btn(agent, "Done").click();
  await shot(agent, "invited");
  console.log("Delegate verification, directory search and multiple invitations passed");

  const staff = await pageAt("/?access=request");
  await title(staff, "Request access").waitFor();
  await staff.getByText("Use your Baylor email address.", { exact: true }).waitFor();
  await staff.getByText("8 characters minimum", { exact: true }).waitFor();
  await shot(staff, "signup");
  await register(staff, "staff");
  await shot(staff, "verify");
  const verifyPath = actionPath("verifyEmail", await mailCode("staff", "VERIFY_EMAIL"));
  const verification = await pageAt(verifyPath, 390, staff.context());
  await title(verification, "Email verified").waitFor();
  assert.equal(new URL(verification.url()).search, "");
  assert.equal(await verification.getByRole("link", { name: "Open dashboard" }).getAttribute("href"), "/dashboard");
  await shot(verification, "email-verified");
  await staff.bringToFront();
  await title(staff, "Getting started").waitFor({ timeout: 18000 });
  assert.equal(await staff.getByText("Verify your email", { exact: true }).count(), 0);
  await verification.close();
  const used = await pageAt(verifyPath);
  await title(used, "Link expired or already used").waitFor();
  await used.close();
  console.log("Verification in a second tab, original tab recovery and used link passed");
  await shot(staff, "welcome");
  await btn(staff, "Skip tour").click();
  await title(staff, "Getting started").waitFor({ state: "hidden" });
  await staff.reload();
  await dashboard(staff).waitFor();
  assert.equal(await title(staff, "Getting started").count(), 0);
  console.log("Verified invitation and persistent welcome dismissal passed");

  const applicant = await pageAt("/", 1280);
  await btn(applicant, "Request access").waitFor();
  await shot(applicant, "signin");
  await btn(applicant, "Request access").click();
  await register(applicant, "manual");
  await verify(applicant, "manual");
  await title(applicant, "Pending admin approval").waitFor();
  assert.equal(await applicant.locator("main ol").count(), 0);
  assert.equal(await applicant.getByText(/opens automatically once approved/i).count(), 0);
  const account = await auth.getUserByEmail(addr("manual"));
  const pendingProfile = (await db.doc("users/" + account.uid).get()).data();
  assert.equal(pendingProfile.displayName, "Test manual");
  assert.equal(pendingProfile.lastActiveAt, undefined);
  await applicant.reload();
  await title(applicant, "Pending admin approval").waitFor();
  await shot(applicant, "pending");
  const row = agent.getByText(addr("manual"), { exact: true }).locator("..").locator("..");
  await btn(row, "Approve access").click();
  await btn(agent.getByRole("dialog"), "Approve access").click();
  await title(applicant, "Getting started").waitFor();
  await btn(applicant, "Take a 2-minute tour").click();
  await applicant.getByText("Welcome to Your Dashboard", { exact: true }).waitFor();
  console.log("Manual request, realtime approval and tour passed");

  const blocked = await pageAt("/");
  await login(blocked, "blocked");
  await title(blocked, "Account disabled").waitFor();
  await btn(blocked, "Sign out").click();
  await btn(blocked, "Forgot password?").click();
  await blocked.locator("#email").fill(addr("blocked"));
  await btn(blocked, "Send reset link").click();
  await title(blocked, "Check your inbox").waitFor();
  const resetCode = await mailCode("blocked", "PASSWORD_RESET");
  const newPassword = "new-" + password;
  const wrongMode = await pageAt(actionPath("verifyEmail", resetCode));
  await title(wrongMode, "Link expired or already used").waitFor();
  await wrongMode.close();
  const reset = await pageAt(actionPath("resetPassword", resetCode));
  await title(reset, "Choose a new password").waitFor();
  await shot(reset, "new-password");
  await reset.getByLabel("New password", { exact: true }).fill(newPassword);
  await btn(reset, "Save password").click();
  await title(reset, "Password updated").waitFor();
  await reset.close();
  const usedReset = await pageAt(actionPath("resetPassword", resetCode));
  await title(usedReset, "Link expired or already used").waitFor();
  await usedReset.getByRole("link", { name: "Request another link" }).click();
  await title(usedReset, "Reset your password").waitFor();
  await usedReset.close();
  await btn(blocked, "Back to sign in").click();
  await blocked.locator("#password").fill(newPassword);
  await btn(blocked, "Sign in").click();
  await title(blocked, "Account disabled").waitFor();
  assert.equal(
    (
      await db
        .collection("users")
        .doc("blocked" + tag)
        .get()
    ).data().disabled,
    true,
  );
  const owner = await pageAt("/admin/accounts", 1280);
  await login(owner, "owner");
  await title(owner, "Private access history").waitFor();
  await shot(owner, "accounts");
  await owner.goto(origin + "/admin/access-requests");
  await btn(owner, "Grant access").click();
  await owner.locator("#access-find").fill(addr("delegate"));
  await owner.getByRole("button", { name: /Use this address/ }).click();
  await btn(owner, "Preapprove (1)").click();
  await owner.getByText("Already has dashboard access.", { exact: true }).waitFor();
  assert.equal(await owner.getByRole("dialog").getByRole("alert").count(), 0);
  assert.equal(await owner.getByRole("dialog").getByText("Copy invitation").count(), 0);
  assert.equal(await owner.getByText("No emails sent yet.").count(), 0);
  assert.deepEqual(errors, []);
  await btn(owner, "Done").click();
  await owner.goto(origin + "/admin/accounts");
  const delegateRow = owner.getByText(addr("delegate"), { exact: true }).locator("..").locator("..");
  await btn(delegateRow, "Limit to approvals").click();
  await btn(owner.getByRole("dialog"), "Limit to approvals").click();
  await current.waitFor({ state: "detached" });
  await btn(agent, "Grant access").waitFor();
  await btn(delegateRow, "Allow user management").click();
  await btn(owner.getByRole("dialog"), "Allow user management").click();
  await removeMember.waitFor();
  await btn(delegateRow, "Remove approvals").click();
  await btn(owner.getByRole("dialog"), "Remove approvals").click();
  await dashboard(agent).waitFor();
  const revoked = (await db.collection("users").doc(delegateId).get()).data();
  assert.equal(revoked.approverGrant, undefined);
  assert.equal(revoked.accessManager, undefined);
  console.log("Disabled account, password recovery and live revocation passed");
  assert.deepEqual(errors, []);
  const retry = await pageAt("/?access=request");
  await retry.route(
    "**/api/access",
    (route) => route.fulfill({ status: 503, contentType: "application/json", body: "{}" }),
    { times: 1 },
  );
  await retry.locator("#name").fill("Retry User");
  await retry.locator("#email").fill(addr("retry"));
  await retry.locator("#password").fill(password);
  await btn(retry, "Create account").click();
  await title(retry, "Couldn’t check access").waitFor();
  assert.equal(await title(retry, "Pending admin approval").count(), 0);
  await btn(retry, "Try again").click();
  await title(retry, "Verify your email").waitFor();
  assert.equal(errors.length, 1);
  assert.ok(errors[0].includes("503"));
  console.log("Interrupted registration recovered without a false approval request");
} catch (error) {
  console.error(errors);
  for (const context of browser.contexts())
    for (const page of context.pages()) {
      console.error(new URL(page.url()).pathname, (await page.locator("body").innerText()).slice(0, 430));
    }
  throw error;
} finally {
  await browser.close();
}
