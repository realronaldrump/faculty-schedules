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
  if (screenshots) await page.screenshot({ path: screenshots + "/" + name + ".png", fullPage: true });
};
const btn = (page, name) => page.getByRole("button", { name, exact: true });
const title = (page, name) => page.getByRole("heading", { name, exact: true });
const dashboard = (page) => page.getByRole("heading", { name: /^Welcome back(, .+)?$/, level: 1 });
async function pageAt(path, width = 390) {
  const page = await browser.newPage({ viewport: { width, height: 844 } });
  page.setDefaultTimeout(12000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", async (res) => {
    if (res.url().endsWith("/api/access") && !res.ok())
      errors.push(
        "Access response " + res.status() + ": " + (await res.text().catch(() => "")).slice(0, 100),
      );
  });
  // Tests must never contact production, even if Vite was started incorrectly.
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return [origin, authOrigin, "http://127.0.0.1:8080"].includes(url.origin)
      ? route.continue()
      : route.abort();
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
    seed("delegate", { approverGrant: "test-" + tag }),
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

  const agent = await pageAt("/admin/access-requests", 375);
  await login(agent, "delegate");
  await btn(agent, "Send verification email").click();
  await agent.getByText("Email sent.", { exact: false }).waitFor();
  await verify(agent, "delegate");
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
  await shot(agent, "access");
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
  await verify(staff, "staff");
  await title(staff, "Getting started").waitFor();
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
  const reset = await fetch(
    authOrigin + "/identitytoolkit.googleapis.com/v1/accounts:resetPassword?key=demo",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ oobCode: resetCode, newPassword }),
    },
  );
  assert.ok(reset.ok);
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
  const delegateRow = owner.getByText(addr("delegate"), { exact: true }).locator("..").locator("..");
  await btn(delegateRow, "Remove approvals").click();
  await btn(owner.getByRole("dialog"), "Remove approvals").click();
  await dashboard(agent).waitFor();
  assert.equal((await db.collection("users").doc(delegateId).get()).data().approverGrant, undefined);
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
      console.error(page.url(), (await page.locator("body").innerText()).slice(0, 430));
    }
  throw error;
} finally {
  await browser.close();
}
