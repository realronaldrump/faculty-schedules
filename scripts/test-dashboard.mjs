import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { services, localProject } from "../server/firebase.js";

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST)
  throw new Error("Use both emulators.");
const { db, auth } = services();
assert.equal(db.projectId, localProject);
const origin = "http://127.0.0.1:5173";
const tag = randomUUID().slice(0, 6);
const email = tag + "@example.edu";
const term = {
  term: "Fall 2088",
  termCode: "208840",
  startDate: "2088-08-24",
  endDate: "2088-12-18",
  status: "active",
};
const roomId = "CSHN:101";
const person = (firstName, lastName, roles) => ({
  firstName,
  lastName,
  roles,
  name: firstName + " " + lastName,
  email: firstName.toLowerCase() + tag + "@example.edu",
  isActive: true,
  phone: "2545551111",
});
const teacher = person("Taylor", "Almond" + tag, ["faculty"]);
const colleague = person("Casey", "Bell" + tag, ["staff"]);
const retired = { ...person("Jess", "Retired" + tag, ["student"]), isActive: false };
const course = "HSD 1301";
const classRef = db.doc("schedules/class-" + tag);
const slot = {
  spaceIds: [roomId],
  spaceDisplayNames: ["Cashion 101"],
  startTime: "9:00 AM",
  endTime: "9:50 AM",
  startDate: "2088-09-04",
  endDate: "2088-11-16",
};
const meetings = ["M", "W", "F"].map((day) => ({ ...slot, day }));
const batch = db.batch();
const seed = (path, record) => batch.set(db.doc(path), record);
await auth.createUser({ uid: tag, email, password: "local-" + tag, emailVerified: true });
seed("users/" + tag, { uid: tag, email, status: "active", displayName: "Test user", disabled: false });
seed("terms/" + term.termCode, term);
seed("people/t" + tag, teacher);
seed("people/c" + tag, colleague);
seed("people/r" + tag, retired);
seed("rooms/" + roomId, {
  spaceKey: roomId,
  buildingCode: "CSHN",
  buildingDisplayName: "Cashion",
  displayName: "Cashion 101",
  spaceNumber: "101",
  isActive: true,
  isReservable: true,
  type: "Classroom",
});
batch.set(classRef, {
  ...term,
  courseCode: course,
  courseTitle: "Methods " + tag,
  crn: "88001",
  section: tag,
  status: "Active",
  maxEnrollment: 24,
  instructorId: "t" + tag,
  instructorIds: ["t" + tag],
  meetingPatterns: meetings,
  spaceIds: [roomId],
  spaceDisplayNames: ["Cashion 101"],
});
await batch.commit();

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1366, height: 900 },
  timezoneId: "America/Chicago",
  permissions: ["clipboard-read", "clipboard-write"],
});
page.setDefaultTimeout(10000);
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
await page.route("**/*", (route) =>
  [origin, "http://127.0.0.1:9099", "http://127.0.0.1:8080"].includes(
    new URL(route.request().url()).origin,
  )
    ? route.continue()
    : route.abort(),
);
await page.addInitScript(
  ({ uid, term }) => {
    localStorage.setItem("selectedSemester:" + uid, term);
    localStorage.setItem("whatsNewLastSeenVersion:" + uid, "999");
  },
  { uid: tag, term: term.term },
);
const main = page.locator("#root main").first();
const button = (name) => main.getByRole("button", { name, exact: true }).first();
const open = async (path) => {
  await page.goto(origin + path);
  await main.waitFor();
};
try {
  await page.goto(origin);
  await page.locator("#email").fill(email);
  await page.locator("#password").fill("local-" + tag);
  await button("Sign in").click();
  const dashboardSearch = page.locator("#dashboard-search");
  await dashboardSearch.waitFor();
  const brand = page.locator(".sidebar-brand");
  await brand.getByText("HSD Dashboard", { exact: true }).waitFor();
  await brand.getByText(term.term, { exact: true }).waitFor();
  await page.waitForFunction(() => {
    const mark = document.querySelector('.sidebar-brand svg[role="img"]');
    return mark?.getBBox().width > 0 && getComputedStyle(mark).fill === "rgb(255, 255, 255)";
  });
  await page.keyboard.press("/");
  assert.ok(await dashboardSearch.evaluate((field) => field === document.activeElement));
  console.log("Baylor mark, selected semester and dashboard search shortcut passed.");
  await open("/people/email-lists");
  const search = page.getByLabel("Search people");
  await search.fill(teacher.lastName);
  const select = (name) =>
    main.locator("tr").filter({ hasText: name }).getByRole("checkbox").first().check();
  await select(teacher.lastName);
  await search.fill(colleague.lastName);
  await page.getByText("Include 1 hidden selection", { exact: true }).waitFor();
  assert.ok(await button("Copy Emails").isDisabled());
  await select(colleague.lastName);
  await button("Copy Emails").click();
  await page
    .getByText(/Copied 1/)
    .first()
    .waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), colleague.email);
  await button("Student Workers").click();
  await page.getByLabel("Select all visible student workers").waitFor();
  assert.equal(await main.getByText(retired.email).count(), 0);
  await page.getByLabel(/Include inactive/).check();
  await main.getByText(retired.email, { exact: true }).first().waitFor();
  console.log("Filtered recipients, clipboard and inactive worker opt-in passed.");

  await open("/scheduling/rooms?tab=browse");
  await button("Reservations").click();
  await button("Book room").waitFor();
  const visits = db.collection("userActivityEvents").where("uid", "==", tag);
  let reservationEvent;
  for (let i = 0; i < 40 && !reservationEvent; i++) {
    const snapshot = await visits.get();
    reservationEvent = snapshot.docs.map((d) => d.data()).find((event) =>
      event.eventType === "page_enter" && event.pageId === "scheduling/rooms?tab=reservations");
    if (!reservationEvent) await page.waitForTimeout(100);
  }
  assert.equal(reservationEvent?.previousPageId, "scheduling/rooms");
  assert.equal(reservationEvent.pageLabel, "Reservations");
  console.log("Activity recorded a transition from Browse to Reservations.");

  await open("/courses/manage");
  await button("Filter by Day…").click();
  await page.getByText("Monday", { exact: true }).first().click();
  await main.locator("h1").first().click();
  const row = main
    .locator("tr")
    .filter({ hasText: "Methods " + tag })
    .first();
  await row.getByTitle("Edit this record").click();
  await page.locator('input[name="maxEnrollment"]').fill("25");
  await page.getByTitle("Save changes", { exact: true }).first().click();
  await page.getByText("Schedule Updated", { exact: true }).waitFor();
  const changed = (await classRef.get()).data();
  assert.equal(changed.maxEnrollment, 25);
  assert.deepEqual(changed.meetingPatterns, meetings);
  await open("/courses/browse");
  await main
    .getByText("Methods " + tag, { exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: teacher.name }).first().click();
  await page.getByText(teacher.email, { exact: true }).first().waitFor();
  console.log("Filtered course save, meeting dates and cold-load contact card passed.");
  await open("/admin/data-hygiene");
  await main.getByText("Routine cleanup", { exact: true }).first().waitFor();
  assert.equal(await main.getByRole("button", { name: /Support tools/i }).count(), 0);
  await open("/admin-tools/import-wizard");
  const csv =
    "First Name,Last Name,Email,Business Phone\n" +
    [colleague.firstName, colleague.lastName, colleague.email, "2545559999"].join(",");
  await main
    .locator("input[type=file]")
    .first()
    .setInputFiles({ name: "directory.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await button("Generate Preview").click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel", exact: true }).click();
  await button("Resume Preview").click();
  await page.getByRole("button", { name: /Apply Selected Changes/ }).click();
  await page.getByText("Import Complete", { exact: true }).first().waitFor();
  const contact = db.doc("people/c" + tag);
  const updated = (await contact.get()).data();
  assert.equal(updated.phone, "2545559999");
  assert.deepEqual(updated.roles, ["staff"]);
  await button("View Import History").click();
  await page.getByRole("button", { name: "Roll Back", exact: true }).click();
  await page.getByRole("button", { name: "Roll Back Import", exact: true }).click();
  await page.getByText("Rollback completed", { exact: true }).first().waitFor();
  assert.equal((await contact.get()).get("phone"), colleague.phone);
  assert.deepEqual(errors, []);
  console.log("Restricted cleanup, preview resume, safe directory import and rollback passed.");
} catch (error) {
  console.error("Screen", page.url(), (await page.locator("body").innerText()).slice(-600), errors);
  throw error;
} finally {
  await browser.close();
}
