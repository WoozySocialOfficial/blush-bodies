import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  fillMissingPlanCues, fitPhaseTiming, insertMovement, mergeLibraryCatalog, movementAddition, movementSourceId, nextPlanningPhase,
  flowRank, orderMovementsByPosition, phaseRemaining, phaseTotal, positionGroup, reformerSetupChanges,
  sequenceForTeaching, sequenceWarnings, suggestMovements, updatePlanSequence,
  bookingMatchesPlan, classReadiness, inspectClassReadiness, movementCompatibility, planLevel, selectionDuration, sideLabel, syncMovementImage, workingSide, MOVEMENT_DURATION_SECONDS,
} from "../src/planning.ts";
import { additionalMovements, retiredMovementIds } from "../src/catalogue.ts";
import { reformerMovements } from "../src/reformerCatalogue.ts";
import { reformerReferenceMovements } from "../src/reformerReferenceCatalogue.ts";
import {
  buildSecondReformerRound, canBuildSecondReformerRound, catalogueReplacementChoices, createCataloguePlan,
  hasRepeatedReformerRounds, replaceCatalogueMovement,
} from "../src/cataloguePlanning.ts";
import {
  assignSchedulePlan, filterSchedule, isFutureScheduleSlot,
  nextAvailableClassSlot, removeScheduleSlot, rescheduleSlot,
  scheduleSlotsOverlap, scheduleTimeOptions, setScheduleStatus,
  upsertScheduleSlot,
} from "../src/scheduling.ts";
import {
  classCalendarEvent, classCalendarIcs, googleCalendarUrl,
} from "../src/calendar.ts";
import {
  RECENTLY_DELETED_RETENTION_DAYS, pruneRecentlyDeleted,
  recentlyDeletedDaysRemaining, restoreScheduleAssignments,
} from "../src/recentlyDeleted.ts";
import {
  advanceTeachingClock, advanceTeachingPosition, checkpointActiveMilliseconds, countdownCueSecond,
  isRecoverableTeachingSession, recoverTeachingPosition, teachingTimeRemaining,
} from "../src/teaching.ts";
import { enqueueWorkspaceSave, readWorkspaceSync } from "../src/workspacePersistence.ts";
import { mergeWorkspace, sameWorkspaceValue, workspaceDrafts } from "../src/workspaceMerge.ts";
import {
  createWorkspaceBackupEnvelope, parseWorkspaceBackup,
  isSharedWorkspaceSnapshot, safeBackupImageFileName, WorkspaceBackupError,
} from "../src/workspaceBackup.ts";
import {
  isOwnedMovementImageUri, referencedMovementImageUris,
} from "../src/movementImages.ts";
import {
  authRedirectUrl,
  authTokensFromUrl,
  isExpiredAuthLink,
  isNativeAuthCallback,
  passwordResetErrorMessage,
  withoutAuthLinkParameters,
} from "../src/authLinks.ts";
import { createSecureSessionStorage } from "../src/sessionStorage.ts";

test("native auth callbacks accept only the configured app path", () => {
  assert.equal(isNativeAuthCallback("blushbodies://auth#type=recovery"), true);
  assert.equal(isNativeAuthCallback("blushbodies://auth/?type=signup"), true);
  assert.equal(isNativeAuthCallback("blushbodies://other#type=recovery"), false);
  assert.equal(isNativeAuthCallback("blushbodies://auth/other"), false);
  assert.equal(isNativeAuthCallback("https://auth/"), false);
});

test("native session storage migrates existing sessions and handles full-size Unicode sessions", async () => {
  const secureData = new Map();
  const legacyData = new Map();
  const makeStorage = (data) => ({
    getItem: async (key) => data.get(key) ?? null,
    setItem: async (key, value) => {
      assert(Buffer.byteLength(value, "utf8") < 2048);
      data.set(key, value);
    },
    removeItem: async (key) => { data.delete(key); },
  });
  const key = "test-auth-session";
  const value = "🍎".repeat(401) + "test-session".repeat(200);
  legacyData.set(key, value);
  let generation = 0;
  const store = createSecureSessionStorage(makeStorage(secureData), makeStorage(legacyData), () => `gen-${++generation}`);
  assert.equal(await store.getItem(key), value);
  assert.equal(legacyData.has(key), false);
  assert(secureData.size > 2);
  assert.equal(await store.getItem(key), value);
  await store.setItem(key, "refreshed session");
  assert.equal(await store.getItem(key), "refreshed session");
  assert.equal(secureData.size, 2);
  await store.removeItem(key);
  assert.equal(await store.getItem(key), null);
  assert.equal(secureData.size, 0);
});

test("a failed secure session write preserves the last usable session", async () => {
  const values = new Map();
  const secure = {
    getItem: async (key) => values.get(key) ?? null,
    setItem: async (key, value) => {
      if (key.endsWith("gen-2.1")) throw new Error("Storage unavailable");
      values.set(key, value);
    },
    removeItem: async (key) => { values.delete(key); },
  };
  const legacy = { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} };
  let generation = 0;
  const store = createSecureSessionStorage(secure, legacy, () => `gen-${++generation}`);
  await store.setItem("auth", "old session");
  await assert.rejects(store.setItem("auth", "new session".repeat(100)), /Storage unavailable/);
  assert.equal(await store.getItem("auth"), "old session");
  assert.equal(values.size, 2);
});

const movement = (id, position = "Standing", phase = "Main", duration = 75) => ({
  id, title: id, position, phase, duration, cue: "Test cue",
});
const libraryMovement = (id, options = {}) => ({
  id, name: id, position: "Standing", level: "Beginner", equipment: "Mat",
  duration: MOVEMENT_DURATION_SECONDS, cues: ["Test cue"], ...options,
});
const plan = (movements = [], options = {}) => ({
  id: "test-plan", version: 1, status: "draft", sequenceMode: "auto",
  brief: { program: "Beginner Foundations", week: "Week 1", day: "Day 1",
    equipment: ["Mat"], energy: "Flowing" },
  movements, ...options,
});
const ids = (moves) => moves.map((move) => move.id);

const backupWorkspace = (overrides = {}) => ({
  account: { name: "Instructor", email: "coach@example.com", role: "instructor" },
  plan: plan(),
  hasActiveDraft: true,
  savedPlans: [],
  sessionHistory: [],
  schedule: [],
  libraryMovements: [],
  deletedMovementIds: [],
  recentlyDeleted: [],
  favourites: [],
  instructorPreferences: {
    teachingMode: "Guided", vibration: true,
    countdownSound: false, completionSound: true,
  },
  ...overrides,
});

test("sync combines independent edits without reviving a removed booking", () => {
  const saved = plan([movement("original")], { id: "saved", status: "saved" });
  const removed = { id: "removed", date: "2026-12-01", time: "09:00", status: "NEEDS PLAN" };
  const added = { id: "added", date: "2026-12-02", time: "10:00", status: "NEEDS PLAN" };
  const base = backupWorkspace({ hasActiveDraft: false, savedPlans: [saved], schedule: [removed] });
  const edited = { ...saved, movements: [movement("edited")] };
  const device = { ...base, savedPlans: [edited], schedule: [] };
  const online = { ...base, schedule: [removed, added], instructorPreferences: { ...base.instructorPreferences, vibration: false } };
  const result = mergeWorkspace(base, device, online);
  assert.deepEqual(result.conflicts, []);
  assert.deepEqual(result.data.savedPlans, [edited]);
  assert.deepEqual(result.data.schedule, [added]);
  assert.equal(result.data.instructorPreferences.vibration, false);
  assert.equal(sameWorkspaceValue({ a: 1, b: 2 }, { b: 2, a: 1, optional: undefined }), true);
});

test("sync reviews both versions of an overlapping plan edit and detects changes after review", () => {
  const saved = plan([movement("original")], { id: "saved", status: "saved" });
  const base = backupWorkspace({ hasActiveDraft: false, savedPlans: [saved] });
  const device = { ...base, savedPlans: [{ ...saved, movements: [movement("device")] }] };
  const online = { ...base, savedPlans: [{ ...saved, movements: [movement("online")] }] };
  const { conflicts } = mergeWorkspace(base, device, online);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].id, "plan:saved");
  assert.deepEqual(conflicts[0].device, device.savedPlans[0]);
  assert.deepEqual(conflicts[0].online, online.savedPlans[0]);
  const choice = new Map([[conflicts[0].id, { side: "online", conflict: conflicts[0] }]]);
  assert.deepEqual(mergeWorkspace(base, device, online, choice).data.savedPlans, online.savedPlans);
  const newer = { ...online, savedPlans: [{ ...saved, movements: [movement("changed again")] }] };
  assert.equal(mergeWorkspace(base, device, newer, choice).conflicts.length, 1);
});

test("workspace sync retains separate drafts created on different devices", () => {
  const base = backupWorkspace();
  const legacy = workspaceDrafts(base)[0];
  const mat = { ...legacy, id: "mat-draft" };
  const reformer = { ...legacy, id: "reformer-draft" };
  const local = { ...base, plan: mat, draftPlans: [mat, legacy] };
  const remote = { ...base, plan: reformer, draftPlans: [reformer, legacy] };
  const merged = mergeWorkspace(base, local, remote);
  assert.deepEqual(merged.conflicts, []);
  assert.deepEqual(new Set(workspaceDrafts(merged.data)), new Set([legacy, mat, reformer]));
  const afterDelete = { ...merged.data, plan: reformer, draftPlans: [reformer, legacy] };
  assert.deepEqual(workspaceDrafts(mergeWorkspace(merged.data, afterDelete, merged.data).data), [reformer, legacy]);
  const serialized = JSON.stringify(createWorkspaceBackupEnvelope(merged.data));
  assert.deepEqual(workspaceDrafts(parseWorkspaceBackup(serialized, merged.data.account)), workspaceDrafts(merged.data));
});

test("a legacy cache requires choices for different records when its original revision is unavailable", () => {
  const deviceBooking = { id: "device", date: "2026-12-01", time: "09:00", status: "NEEDS PLAN" };
  const onlineBooking = { ...deviceBooking, id: "online", time: "11:00" };
  const device = backupWorkspace({ schedule: [deviceBooking] });
  const online = { ...device, schedule: [onlineBooking] };
  const result = mergeWorkspace(undefined, device, online);
  assert.deepEqual(ids(result.conflicts), ["class:device", "class:online"]);
  const choices = new Map(result.conflicts.map((item) => [item.id, {
    side: item.device ? "device" : "online", conflict: item,
  }]));
  const merged = mergeWorkspace(undefined, device, online, choices);
  assert.deepEqual(merged.conflicts, []);
  assert.deepEqual(merged.data.schedule, [deviceBooking, onlineBooking]);
});

test("overlapping cross-device bookings keep the plan and offer the next safe start time", () => {
  const date = "2026-12-15";
  const now = new Date("2026-12-15T10:00:00+02:00");
  const saved = plan([], { id: "new-plan", status: "saved" });
  const taken = { id: "online", date, time: "14:00", classType: "Reformer", status: "NEEDS PLAN" };
  const requested = { id: "device", date, time: "14:15", status: "READY", planId: saved.id };
  const base = backupWorkspace({ hasActiveDraft: false });
  const online = { ...base, schedule: [taken] };
  const device = { ...base, savedPlans: [saved], schedule: [requested] };
  const review = mergeWorkspace(base, device, online, undefined, now);
  const [conflict] = review.conflicts;
  assert.equal(conflict.id, "booking-time:device");
  assert.deepEqual(conflict.bookingTime, { occupied: taken, alternative: { date, time: "15:00" } });
  assert.deepEqual(review.data.schedule, [taken]);
  assert.deepEqual(review.data.savedPlans, [saved]);
  const choice = new Map([[conflict.id, { side: "device", conflict }]]);
  const rescheduled = mergeWorkspace(base, device, online, choice, now);
  assert.deepEqual(rescheduled.conflicts, []);
  assert.deepEqual(rescheduled.data.schedule, [taken, { ...requested, time: "15:00" }]);
  const keepPlan = new Map([[conflict.id, { side: "online", conflict }]]);
  const dropped = mergeWorkspace(base, device, online, keepPlan, now);
  assert.deepEqual(dropped.conflicts, []);
  assert.deepEqual(dropped.data.schedule, [taken]);
  assert.deepEqual(dropped.data.savedPlans, [saved]);
  const newer = { ...online, schedule: [taken, { ...taken, id: "newer", time: "15:00" }] };
  assert.equal(mergeWorkspace(base, device, newer, choice, now).conflicts[0].bookingTime.alternative.time, "16:00");
});

test("keeping an original booking checks whether its old slot conflicts with another pending class", () => {
  const date = "2026-12-15";
  const now = new Date("2026-12-15T10:00:00+02:00");
  const original = { id: "original", date, time: "13:00", status: "NEEDS PLAN" };
  const replacement = { ...original, id: "replacement" };
  const taken = { ...original, id: "taken", time: "14:00" };
  const base = backupWorkspace({ schedule: [original] });
  const online = { ...base, schedule: [original, taken] };
  const device = { ...base, schedule: [replacement, { ...original, time: "14:15" }] };
  const review = mergeWorkspace(base, device, online, undefined, now);
  assert.deepEqual(ids(review.conflicts), ["booking-time:original", "booking-time:replacement"]);
  assert.deepEqual(review.data.schedule, [original, taken]);
});

test("keeping an edited movement also clears the competing deletion marker", () => {
  const source = libraryMovement("movement");
  const base = backupWorkspace({ libraryMovements: [source] });
  const device = { ...base, libraryMovements: [], deletedMovementIds: [source.id],
    recentlyDeleted: [{ id: "archive", kind: "movement", movement: source, deletedAt: 1 }] };
  const online = { ...base, libraryMovements: [{ ...source, name: "Edited online" }] };
  const result = mergeWorkspace(base, device, online);
  const [conflict] = result.conflicts;
  assert.equal(conflict.id, "movement:movement");
  const choices = new Map([[conflict.id, { side: "online", conflict }]]);
  const kept = mergeWorkspace(base, device, online, choices);
  assert.deepEqual(kept.data.libraryMovements, online.libraryMovements);
  assert.deepEqual(kept.data.deletedMovementIds, []);
  assert.deepEqual(kept.data.recentlyDeleted, []);
});

test("auth links use stable platform redirects and recover Supabase tokens", () => {
  assert.equal(authRedirectUrl("native"), "https://blush-bodies-production.up.railway.app/");
  assert.equal(
    authRedirectUrl("web", "https://example.com/"),
    "https://example.com/",
  );
  assert.deepEqual(
    authTokensFromUrl(
      "blushbodies://auth#access_token=access&refresh_token=refresh&type=recovery",
    ),
    { accessToken: "access", refreshToken: "refresh", type: "recovery" },
  );
  assert.equal(authTokensFromUrl("blushbodies://auth?type=signup"), null);
  assert.equal(authTokensFromUrl("https://example.com/?access_token=access&refresh_token=refresh&type=recovery"), null);
  assert.equal(authTokensFromUrl("https://example.com/?access_token=access#access_token=access&refresh_token=refresh&type=recovery"), null);
  assert.equal(isExpiredAuthLink("blushbodies://auth?error_code=otp_expired"), true);
  assert.equal(isExpiredAuthLink("https://example.com/#error_code=otp_expired"), true);
  assert.equal(isExpiredAuthLink("https://example.com/#type=recovery"), false);
});

test("password recovery errors give users an actionable message", () => {
  assert.match(
    passwordResetErrorMessage({
      code: "over_email_send_rate_limit",
      status: 429,
    }),
    /wait a few minutes/i,
  );
  assert.match(
    passwordResetErrorMessage({
      message: "Error sending recovery email",
      status: 500,
    }),
    /temporarily unavailable/i,
  );
});

test("workspace backups round-trip only for the signed-in account", () => {
  const workspace = backupWorkspace();
  const raw = JSON.stringify(createWorkspaceBackupEnvelope(workspace));
  assert.deepEqual(
    parseWorkspaceBackup(raw, { email: "COACH@example.com", role: "instructor" }),
    workspace,
  );
});

test("a cloud backup follows the account across email changes", () => {
  const account = { email: "coach@example.com", role: "instructor", authUserId: "original-account" };
  const workspace = backupWorkspace({ account });
  const raw = JSON.stringify(createWorkspaceBackupEnvelope(workspace));
  assert.deepEqual(parseWorkspaceBackup(raw, { ...account, email: "new@example.com" }), workspace);
  assert.throws(() => parseWorkspaceBackup(raw, { ...account, authUserId: "different-account" }),
    (error) => error instanceof WorkspaceBackupError && error.code === "wrong-account");
});

test("shared snapshots accept a new workspace and validate existing planner records", () => {
  const snapshot = backupWorkspace({ account: {} });
  assert.equal(isSharedWorkspaceSnapshot({}), true);
  assert.equal(isSharedWorkspaceSnapshot(snapshot), true);
  assert.equal(isSharedWorkspaceSnapshot({ plan: snapshot.plan }), true);
  assert.equal(isSharedWorkspaceSnapshot({ ...snapshot, schedule: [{ id: "unfinished" }] }), false);
  assert.equal(isSharedWorkspaceSnapshot({ savedPlans: snapshot.savedPlans }), false);
});

test("workspace backups preserve Reformer spring settings and reject invalid setup data", () => {
  const reformerSetup = { group: 1, springs: "Studio setting", equipment: ["Straps"] };
  const source = reformerReferenceMovements[0];
  const workspace = backupWorkspace({
    plan: plan([{ ...movement("reformer-card"), reformerSetup }]),
    libraryMovements: [source],
  });
  const raw = JSON.stringify(createWorkspaceBackupEnvelope(workspace));
  assert.deepEqual(parseWorkspaceBackup(raw, workspace.account), JSON.parse(JSON.stringify(workspace)));
  assert(isSharedWorkspaceSnapshot({ ...workspace, libraryMovements: reformerReferenceMovements }));
  assert(!isSharedWorkspaceSnapshot({ plan: plan([{ ...movement("card"), reformerSetup: { ...reformerSetup, springs: 4 } }]) }));
  assert(!isSharedWorkspaceSnapshot({
    ...workspace,
    libraryMovements: [{ ...source, reference: { ...source.reference, springCodes: { Beginner: 4 } } }],
  }));
});

test("a processed email link leaves the browser URL without auth data", () => {
  assert.equal(withoutAuthLinkParameters("https://example.test/?view=home&refresh_token=test#type=recovery"),
    "https://example.test/?view=home");
});

test("workspace backup validation rejects unreadable and unsupported files", () => {
  assert.throws(
    () => parseWorkspaceBackup("not-json", { email: "coach@example.com", role: "instructor" }),
    (error) => error instanceof WorkspaceBackupError && error.code === "invalid-json",
  );
  assert.throws(
    () => parseWorkspaceBackup(JSON.stringify({ format: "other", version: 99 }), {
      email: "coach@example.com", role: "instructor",
    }),
    (error) => error instanceof WorkspaceBackupError && error.code === "unsupported",
  );
});

test("workspace backup validation rejects damaged and wrong-account data", () => {
  const damaged = createWorkspaceBackupEnvelope(backupWorkspace({ schedule: {} }));
  assert.throws(
    () => parseWorkspaceBackup(JSON.stringify(damaged), {
      email: "coach@example.com", role: "instructor",
    }),
    (error) => error instanceof WorkspaceBackupError && error.code === "invalid-workspace",
  );
  const anotherAccount = createWorkspaceBackupEnvelope(backupWorkspace({
    account: { name: "Other", email: "other@example.com", role: "instructor" },
  }));
  assert.throws(
    () => parseWorkspaceBackup(JSON.stringify(anotherAccount), {
      email: "coach@example.com", role: "instructor",
    }),
    (error) => error instanceof WorkspaceBackupError && error.code === "wrong-account",
  );
});

test("workspace backup validation rejects damaged nested records before restore", () => {
  const account = { email: "coach@example.com", role: "instructor" };
  const booking = { id: "booked", date: "2026-12-04", time: "14:45", level: "Beginner", lesson: "Week 1", status: "READY" };
  const damaged = [
    { plan: plan([null]) },
    { savedPlans: [plan([movement("move", "Standing", "Main", -60)])] },
    { plan: { ...plan(), brief: { ...plan().brief, equipment: undefined } } },
    { schedule: [{ ...booking, date: "2026-02-30" }] },
    { schedule: [{ ...booking, time: "25:00" }] },
    { schedule: [{ ...booking, status: "UNKNOWN" }] },
    { sessionHistory: [{ startedAt: 1, endedAt: 2, completed: 0, total: 0, plannedSeconds: 1, actualSeconds: 1 }] },
    { libraryMovements: [libraryMovement("move", { cues: [null] })] },
    { libraryMovements: [libraryMovement("move", { manual: { document: "Manual" } })] },
  ];
  for (const overrides of damaged) {
    const raw = JSON.stringify(createWorkspaceBackupEnvelope(backupWorkspace(overrides)));
    assert.throws(() => parseWorkspaceBackup(raw, account), (error) => error.code === "invalid-workspace");
  }
});

test("restored movement image names cannot escape their storage directory", () => {
  assert.equal(safeBackupImageFileName("../../photo.jpg", "move-one"), "-.-photo.jpg");
  assert.equal(safeBackupImageFileName("...", "move one"), "move-one.jpg");
});

test("movement image cleanup preserves every live and recoverable reference", () => {
  const uri = (name) => `file:///documents/movement-images/${name}.jpg`;
  const references = referencedMovementImageUris({
    libraryMovements: [{ imageUri: uri("library") }],
    currentPlan: { movements: [{ imageUri: uri("viewed") }] },
    draftPlans: [{ movements: [{ imageUri: uri("draft") }] }],
    savedPlans: [{ movements: [{ imageUri: uri("saved") }] }],
    activePlan: { movements: [{ imageUri: uri("active") }] },
    sequenceHistory: [{ movements: [{ imageUri: uri("undo") }] }],
    recentlyDeleted: [
      { kind: "movement", movement: { imageUri: uri("deleted-movement") } },
      { kind: "plan", plan: { movements: [{ imageUri: uri("deleted-plan") }] } },
    ],
  });
  assert.deepEqual([...references].sort(), [
    "active", "deleted-movement", "deleted-plan", "draft",
    "library", "saved", "undo", "viewed",
  ].map(uri).sort());
});

test("movement image ownership is limited to the app image directory", () => {
  const root = "file:///documents/";
  assert.equal(
    isOwnedMovementImageUri(`${root}movement-images/custom.jpg`, root),
    true,
  );
  assert.equal(isOwnedMovementImageUri(`${root}other/custom.jpg`, root), false);
  assert.equal(isOwnedMovementImageUri(`${root}movement-images/restored-0-photo.webp`, root), true);
  for (const fileName of ["", ".", "..", "album/photo.jpg", "photo%20copy.jpg", "photo.jpg#preview", "photo.jpg?copy=1"]) {
    assert.equal(isOwnedMovementImageUri(`${root}movement-images/${fileName}`, root), false);
  }
  assert.equal(isOwnedMovementImageUri("data:image/jpeg;base64,AA==", root), false);
  assert.equal(isOwnedMovementImageUri(`${root}movement-images/`, root), false);
});

test("today's class times begin at the next quarter hour", () => {
  const now = new Date("2026-10-02T16:42:00+02:00");
  const today = scheduleTimeOptions("2026-10-02", now);
  assert.equal(today[0], "16:45");
  assert(!today.includes("08:00"));
  assert.deepEqual(scheduleTimeOptions("2026-10-01", now), []);
  assert.equal(scheduleTimeOptions("2026-10-03", now)[0], "00:00");
});

test("next available class slots follow live time and avoid 45-minute overlaps", () => {
  const now = new Date("2026-10-02T16:42:00+02:00");
  assert.deepEqual(nextAvailableClassSlot([], now), {
    date: "2026-10-02",
    time: "16:45",
  });
  assert.deepEqual(
    nextAvailableClassSlot([{ date: "2026-10-02", time: "16:45" }], now),
    { date: "2026-10-02", time: "17:30" },
  );
  assert.equal(
    isFutureScheduleSlot({ date: "2026-10-02", time: "16:30" }, now),
    false,
  );
});

test("next available class slots roll to the next studio day after closing", () => {
  const now = new Date("2026-10-02T20:01:00+02:00");
  assert.deepEqual(nextAvailableClassSlot([], now), {
    date: "2026-10-03",
    time: "08:00",
  });
});

test("rescheduling preserves class assignment data and rejects overlaps", () => {
  const scheduled = {
    id: "class-one",
    date: "2026-10-22",
    time: "08:00",
    status: "READY",
    planId: "plan-one",
  };
  assert.deepEqual(rescheduleSlot(scheduled, "2026-10-23", "10:15"), {
    ...scheduled,
    date: "2026-10-23",
    time: "10:15",
  });
  assert.equal(
    scheduleSlotsOverlap(
      { date: "2026-10-23", time: "10:15" },
      { date: "2026-10-23", time: "10:45" },
    ),
    true,
  );
  assert.equal(
    scheduleSlotsOverlap(
      { date: "2026-10-23", time: "10:15" },
      { date: "2026-10-23", time: "11:00" },
    ),
    false,
  );
});

test("scheduled class workflow preserves the plan from assignment through completion", () => {
  const unsorted = [
    { id: "later", date: "2026-10-23", time: "12:00", status: "NEEDS PLAN" },
  ];
  let schedule = upsertScheduleSlot(unsorted, {
    id: "class-one",
    date: "2026-10-22",
    time: "09:00",
    status: "NEEDS PLAN",
  });
  assert.deepEqual(schedule.map((slot) => slot.id), ["class-one", "later"]);

  schedule = assignSchedulePlan(schedule, "class-one", "plan-one");
  assert.deepEqual(schedule[0], {
    id: "class-one",
    date: "2026-10-22",
    time: "09:00",
    status: "READY",
    planId: "plan-one",
  });

  schedule = setScheduleStatus(schedule, "class-one", "IN PROGRESS");
  schedule = setScheduleStatus(schedule, "class-one", "COMPLETED");
  assert.equal(schedule[0].status, "COMPLETED");
  assert.equal(schedule[0].planId, "plan-one");
  assert.deepEqual(removeScheduleSlot(schedule, "later").map((slot) => slot.id), [
    "class-one",
  ]);
});

test("cancelling and undoing a class retain its plan assignment", () => {
  const original = {
    id: "class-one",
    date: "2026-10-22",
    time: "09:00",
    status: "READY",
    planId: "plan-one",
  };
  const cancelled = setScheduleStatus([original], original.id, "CANCELLED");
  assert.equal(cancelled[0].status, "CANCELLED");
  assert.equal(cancelled[0].planId, "plan-one");
  assert.deepEqual(upsertScheduleSlot(cancelled, original), [original]);
});

test("overlap checks include classes that cross midnight", () => {
  assert.equal(
    scheduleSlotsOverlap(
      { date: "2026-10-23", time: "23:45" },
      { date: "2026-10-24", time: "00:00" },
    ),
    true,
  );
  assert.equal(
    scheduleSlotsOverlap(
      { date: "2026-10-23", time: "23:00" },
      { date: "2026-10-24", time: "00:00" },
    ),
    false,
  );
});

test("recently deleted items expire after the retention window", () => {
  const day = 24 * 60 * 60 * 1000;
  const now = Date.UTC(2026, 9, 21, 12);
  const items = [
    { id: "current", deletedAt: now - 2 * day },
    { id: "expired", deletedAt: now - RECENTLY_DELETED_RETENTION_DAYS * day },
  ];
  assert.deepEqual(pruneRecentlyDeleted(items, now).map((item) => item.id), [
    "current",
  ]);
  assert.equal(recentlyDeletedDaysRemaining(items[0].deletedAt, now), 28);
  assert.equal(recentlyDeletedDaysRemaining(items[1].deletedAt, now), 0);
});

test("restoring a plan reconnects open classes without replacing newer assignments", () => {
  const schedule = [
    { id: "open", status: "NEEDS PLAN" },
    { id: "taken", status: "READY", planId: "newer-plan" },
    { id: "other", status: "NEEDS PLAN" },
  ];
  assert.deepEqual(
    restoreScheduleAssignments(
      schedule,
      [
        { id: "open", status: "READY" },
        { id: "taken", status: "IN PROGRESS" },
      ],
      "restored-plan",
    ),
    [
      { id: "open", status: "READY", planId: "restored-plan" },
      { id: "taken", status: "READY", planId: "newer-plan" },
      { id: "other", status: "NEEDS PLAN" },
    ],
  );
});

test("restoring a plan never reopens a class cancelled after deletion", () => {
  assert.deepEqual(
    restoreScheduleAssignments(
      [{ id: "cancelled", status: "CANCELLED" }],
      [{ id: "cancelled", status: "READY" }],
      "restored-plan",
    ),
    [{ id: "cancelled", status: "CANCELLED", planId: "restored-plan" }],
  );
});

test("schedule filters separate operational class states", () => {
  const now = new Date("2026-10-21T10:00:00+02:00");
  const schedule = [
    { id: "ready", date: "2026-10-22", time: "09:00", status: "READY" },
    { id: "complete", date: "2026-10-20", time: "09:00", status: "COMPLETED" },
    { id: "needed", date: "2026-10-23", time: "09:00", status: "NEEDS PLAN" },
    { id: "draft", date: "2026-10-24", time: "09:00", status: "DRAFT" },
    { id: "cancelled", date: "2026-10-25", time: "09:00", status: "CANCELLED" },
  ];
  assert.deepEqual(filterSchedule(schedule, "Upcoming", now).map((slot) => slot.id), [
    "ready", "needed", "draft",
  ]);
  assert.deepEqual(filterSchedule(schedule, "Completed", now).map((slot) => slot.id), ["complete"]);
  assert.deepEqual(filterSchedule(schedule, "Needs plan", now).map((slot) => slot.id), ["needed"]);
  assert.deepEqual(filterSchedule(schedule, "Drafts", now).map((slot) => slot.id), ["draft"]);
  assert.deepEqual(filterSchedule(schedule, "Cancelled", now).map((slot) => slot.id), ["cancelled"]);
});

test("today's ready classes stay in the schedule when their start time arrives", () => {
  const ready = { id: "ready", date: "2026-12-04", time: "14:45", status: "READY" };
  const active = { ...ready, id: "ongoing", date: "2026-12-03", status: "IN PROGRESS" };
  const prior = { ...ready, id: "prior", date: "2026-12-03" };
  for (const now of [new Date("2026-12-04T14:44:00+02:00"), new Date("2026-12-04T14:45:00+02:00"), new Date("2026-12-04T18:00:00+02:00")]) {
    assert.deepEqual(filterSchedule([ready, prior, active], "Upcoming", now).map((slot) => slot.id), ["ongoing", "ready"]);
  }
});

test("cancelled classes do not block the next available time", () => {
  const now = new Date("2026-10-21T08:00:00+02:00");
  assert.deepEqual(
    nextAvailableClassSlot(
      [{ date: "2026-10-21", time: "08:15", status: "CANCELLED" }],
      now,
    ),
    { date: "2026-10-21", time: "08:15" },
  );
});

test("native and web calendar events use studio time and preserve class duration", () => {
  const scheduledClass = {
    id: "class-one",
    date: "2026-10-22",
    time: "14:45",
    level: "Beginner",
    lesson: "Week 1 / Day 1",
  };
  const { startDate, endDate, title, notes } = classCalendarEvent(scheduledClass);
  assert.deepEqual(startDate, new Date("2026-10-22T12:45:00Z"));
  assert.deepEqual(endDate, new Date("2026-10-22T13:30:00Z"));
  assert.equal(title, "Blush Bodies Beginner Class");
  assert.equal(notes, "Week 1 / Day 1 / 45-minute class");
  const stamp = (date) => date.toISOString().replace(/[-:]/g, "").replace(/\.000Z$/, "Z");
  const ics = classCalendarIcs(scheduledClass, new Date("2026-10-21T10:00:00Z"));
  assert.match(ics, /BEGIN:VEVENT/);
  assert.match(ics, /SUMMARY:Blush Bodies Beginner Class/);
  assert(ics.includes(`DTSTART:${stamp(startDate)}\r\n`));
  assert(ics.includes(`DTEND:${stamp(endDate)}\r\n`));
  const googleUrl = new URL(googleCalendarUrl(scheduledClass));
  assert.equal(googleUrl.hostname, "calendar.google.com");
  assert.equal(googleUrl.searchParams.get("dates"), `${stamp(startDate)}/${stamp(endDate)}`);
  assert.equal(classCalendarEvent({ ...scheduledClass, classType: "Reformer" }).title,
    "Blush Bodies Beginner Reformer Class");
  const reformerEvent = classCalendarEvent({ ...scheduledClass, classType: "Reformer" });
  assert.equal(reformerEvent.endDate - reformerEvent.startDate, 50 * 60_000);
  assert.match(reformerEvent.notes, /50-minute class/);
  const overnight = classCalendarEvent({ ...scheduledClass, time: "23:45" });
  assert.equal(overnight.endDate.toISOString(), "2026-10-22T22:30:00.000Z");
  assert.deepEqual(scheduleTimeOptions("2026-10-22", overnight.endDate), []);
  assert.equal(scheduleTimeOptions("2026-10-23", overnight.endDate)[0], "00:45");
});

test("countdown cues play once at three, two and one seconds when enabled", () => {
  assert.equal(countdownCueSecond(4, null, true), null);
  assert.equal(countdownCueSecond(3, null, true), 3);
  assert.equal(countdownCueSecond(3, 3, true), null);
  assert.equal(countdownCueSecond(2, 3, true), 2);
  assert.equal(countdownCueSecond(1, 2, true), 1);
  assert.equal(countdownCueSecond(0, 1, true), null);
  assert.equal(countdownCueSecond(3, null, false), null);
});

test("fractional teaching ticks complete the final exercise at the class deadline", () => {
  const movements = Array.from({ length: 50 }, () => ({ duration: 60 }));
  const savedAt = 1_000_000;
  let position = { movementIndex: 0, remainingSeconds: 60 };
  position = advanceTeachingClock(position, movements, 58_317);
  position = recoverTeachingPosition({ ...position, held: true, savedAt }, movements, savedAt + 120_000);
  position = advanceTeachingClock(position, movements, 1_683);
  assert.deepEqual(position, { movementIndex: 1, remainingSeconds: 60 });
  position = advanceTeachingClock(position, movements, 2_940_000);
  assert.deepEqual(position, { movementIndex: 49, remainingSeconds: 0 });
});

test("interrupted teaching resumes at the elapsed movement position", () => {
  const movements = [{ duration: 75 }, { duration: 75 }, { duration: 75 }];
  const savedAt = 1_000_000;
  assert.deepEqual(recoverTeachingPosition({
    movementIndex: 0, remainingSeconds: 20, held: false, savedAt,
  }, movements, savedAt + 35_000), {
    movementIndex: 1,
    remainingSeconds: 60,
  });
  assert.deepEqual(recoverTeachingPosition({
    movementIndex: 1, remainingSeconds: 42, held: true, savedAt,
  }, movements, savedAt + 120_000), {
    movementIndex: 1,
    remainingSeconds: 42,
  });
});

test("older paused checkpoints estimate active time from the exercise clock", () => {
  const movements = [{ duration: 60 }, { duration: 60 }];
  const checkpoint = {
    movementIndex: 1, remainingSeconds: 27.5, held: true,
    startedAt: 1_000, savedAt: 51 * 60_000 + 1_000,
  };
  assert.equal(checkpointActiveMilliseconds(checkpoint, movements), 92_500);
  assert.equal(checkpointActiveMilliseconds({ ...checkpoint, activeMilliseconds: 48_125 }, movements), 48_125);
  assert.equal(checkpointActiveMilliseconds({ ...checkpoint, savedAt: 80_000 }, movements), 79_000);
});

test("teaching countdowns use the current movement and all later movements", () => {
  const movements = [{ duration: 60 }, { duration: 120 }, { duration: 90 }];
  const position = { movementIndex: 0, remainingSeconds: 15 };
  assert.deepEqual(teachingTimeRemaining(position, movements), {
    movementSeconds: 15, classSeconds: 225,
  });
  const advanced = advanceTeachingPosition(position, movements, 20);
  assert.deepEqual(teachingTimeRemaining(advanced, movements), {
    movementSeconds: 115, classSeconds: 205,
  });
  assert.deepEqual(teachingTimeRemaining({ movementIndex: 2, remainingSeconds: 90 }, movements), {
    movementSeconds: 90, classSeconds: 90,
  });
  assert.deepEqual(teachingTimeRemaining({ movementIndex: 2, remainingSeconds: 0 }, movements), {
    movementSeconds: 0, classSeconds: 0,
  });
});

test("damaged teaching checkpoints are rejected before opening the class", () => {
  const valid = {
    plan: {
      id: "plan-one",
      brief: { program: "Beginner" },
      movements: [{ id: "move-one", title: "Move one", duration: 75 }],
    },
    startedAt: 1,
    savedAt: 1,
    movementIndex: 0,
    remainingSeconds: 75,
    held: false,
  };
  assert.equal(isRecoverableTeachingSession(valid), true);
  assert.equal(isRecoverableTeachingSession({ ...valid, remainingSeconds: -1 }), false);
  assert.equal(isRecoverableTeachingSession({ ...valid, remainingSeconds: 76 }), false);
  assert.equal(isRecoverableTeachingSession({ ...valid, movementIndex: 1 }), false);
  assert.equal(isRecoverableTeachingSession({ ...valid, plan: { ...valid.plan, movements: [] } }), false);
  assert.equal(isRecoverableTeachingSession({ ...valid, savedAt: "yesterday" }), false);
});

test("a failed workspace save does not block the next save", async () => {
  const statuses = [];
  const writes = [];
  let latestGeneration = 1;
  const failed = enqueueWorkspaceSave({
    previous: Promise.resolve(),
    write: async () => { throw new Error("storage full"); },
    key: "workspace",
    value: "first",
    generation: 1,
    latestGeneration: () => latestGeneration,
    updateStatus: (status) => statuses.push(status),
  });
  await assert.rejects(failed.task);
  await failed.chain;

  latestGeneration = 2;
  const recovered = enqueueWorkspaceSave({
    previous: failed.chain,
    write: async (key, value) => { writes.push([key, value]); },
    key: "workspace",
    value: "second",
    generation: 2,
    latestGeneration: () => latestGeneration,
    updateStatus: (status) => statuses.push(status),
  });
  await recovered.task;
  assert.deepEqual(writes, [["workspace", "second"]]);
  assert.deepEqual(statuses, ["saving", "error", "saving", "saved"]);
});

test("an older failed save cannot replace the status of a newer request", async () => {
  let rejectFirst;
  const pendingWrite = new Promise((resolve, reject) => { rejectFirst = reject; });
  const statuses = [];
  let latestGeneration = 1;
  const first = enqueueWorkspaceSave({
    previous: Promise.resolve(),
    write: () => pendingWrite,
    key: "workspace",
    value: "first",
    generation: 1,
    latestGeneration: () => latestGeneration,
    updateStatus: (status) => statuses.push(status),
  });
  latestGeneration = 2;
  rejectFirst(new Error("late failure"));
  await assert.rejects(first.task);
  await first.chain;
  assert.deepEqual(statuses, ["saving"]);
});

test("auto order groups positions and phases without mutating the input", () => {
  const input = [movement("sitting-a", "Seated"), movement("standing-a"),
    movement("cool", "Supine", "Cool-down"), movement("sitting-b", "Seated"),
    movement("standing-b"), movement("warm", "Standing", "Warm-up")];
  const original = structuredClone(input);
  const sorted = orderMovementsByPosition(input);
  assert.deepEqual(ids(sorted), ["warm", "standing-a", "standing-b", "sitting-a", "sitting-b", "cool"]);
  assert.deepEqual(input, original);
  assert.deepEqual(sequenceWarnings(sorted), []);
  assert.equal(sorted.reduce((sum, item) => sum + item.duration, 0), 450);
});

test("position blocks run the right side first and mirror the exercise order on the left", () => {
  const sorted = orderMovementsByPosition([
    movement("side-leg-right", "Lying on right"), movement("clamshell-right", "Lying on right"),
    movement("side-leg-left", "Lying on left"), movement("clamshell-left", "Lying on left"),
  ]);
  assert.deepEqual(ids(sorted), ["side-leg-right", "clamshell-right", "side-leg-left", "clamshell-left"]);
});

test("position aliases and unknown groups do not lose movements", () => {
  assert.equal(positionGroup("Supine"), positionGroup("Lying on back"));
  assert.equal(positionGroup("Hands & knees"), "4-point kneeling");
  assert.equal(positionGroup("Sitting"), positionGroup("Seated"));
  assert.equal(positionGroup("Side-lying"), positionGroup("Lying on left"));
  const sorted = orderMovementsByPosition([movement("custom", "Custom position"), movement("stand")]);
  assert.deepEqual(ids(sorted), ["stand", "custom"]);
});

test("auto order groups custom positions consistently", () => {
  const sorted = orderMovementsByPosition([
    movement("a", "Custom one"), movement("b", "Custom two"), movement("c", "Custom one"),
  ]);
  assert.deepEqual(ids(sorted), ["a", "c", "b"]);
  assert.deepEqual(sequenceWarnings(sorted), []);
});

test("library additions insert into the phase and position group", () => {
  const original = plan([movement("warm", "Standing", "Warm-up"), movement("seated", "Seated"),
    movement("cool", "Supine", "Cool-down")]);
  const next = insertMovement(original, libraryMovement("reach", { imageUri: "file:///movement.jpg" }), "Main", "new-instance");
  assert.deepEqual(ids(next), ["warm", "new-instance", "seated", "cool"]);
  assert.equal(next[1].sourceMovementId, "reach");
  assert.equal(next[1].imageUri, "file:///movement.jpg");
  assert.equal(next[1].duration, 75);
  assert.equal(original.movements.length, 3);
});

test("movement photo changes propagate to existing class cards", () => {
  const existing = plan([{
    ...movement("instance"),
    sourceMovementId: "custom-jump-rope",
    imageUri: "file:///old.jpg",
  }]);
  const changed = syncMovementImage(existing, "custom-jump-rope", "file:///new.jpg");
  assert.equal(changed.movements[0].imageUri, "file:///new.jpg");
  assert.equal(existing.movements[0].imageUri, "file:///old.jpg");
  assert.equal(syncMovementImage(changed, "custom-jump-rope").movements[0].imageUri, undefined);
});

test("manual addition and teaching preserve instructor order", () => {
  const original = plan([movement("seated", "Seated"), movement("stand"),
    movement("cool", "Supine", "Cool-down")], { sequenceMode: "manual" });
  const next = insertMovement(original, libraryMovement("reach"), "Main", "new");
  assert.deepEqual(ids(next), ["seated", "stand", "new", "cool"]);
  assert.strictEqual(sequenceForTeaching({ ...original, movements: next }), next);
  assert.strictEqual(sequenceForTeaching(plan(next)), next);
});

test("legacy teaching checkpoints retain their original ordering", () => {
  const legacy = plan([movement("right", "Lying on right"), movement("left", "Lying on left"),
    movement("stand")], { sequenceMode: undefined });
  assert.deepEqual(ids(sequenceForTeaching(legacy)), ["stand", "left", "right"]);
  assert.deepEqual(ids(legacy.movements), ["right", "left", "stand"]);
});

test("edits fork a saved plan and retain the original for undo and scheduled classes", () => {
  const saved = plan([movement("old")], { status: "saved" });
  saved.brief.scheduledDate = "2026-10-31";
  saved.brief.scheduledTime = "09:00";
  const snapshot = structuredClone(saved);
  const updated = updatePlanSequence(saved, [movement("new")], "manual", 123);
  assert.equal(updated.id, "test-plan-v2-123");
  assert.equal(updated.version, 2);
  assert.equal(updated.status, "draft");
  assert.equal(updated.sequenceMode, "manual");
  assert.equal(updated.brief.scheduledDate, undefined);
  assert.deepEqual(saved, snapshot);
  assert.equal(updatePlanSequence(updated, []).id, updated.id);
});

test("draft edits preserve their schedule and survive a storage round trip", () => {
  const draft = plan([]);
  draft.brief.scheduledDate = "2026-10-31";
  const updated = updatePlanSequence(draft, [movement("new")]);
  assert.equal(updated.id, draft.id);
  assert.equal(updated.brief.scheduledDate, draft.brief.scheduledDate);
  assert.deepEqual(sequenceForTeaching(JSON.parse(JSON.stringify(updated))), updated.movements);
});

test("phase progress advances only when the target is met", () => {
  assert.equal(nextPlanningPhase(plan()), "Warm-up");
  const draft = plan([movement("warm", "Standing", "Warm-up", 300)]);
  assert.equal(phaseRemaining(draft, "Warm-up"), 0);
  assert.equal(nextPlanningPhase(draft), "Main");
  draft.movements.push(movement("main", "Seated", "Main", 2100));
  assert.equal(nextPlanningPhase(draft), "Cool-down");
  assert.equal(phaseTotal(draft, "Main"), 2100);
});

test("suggestions respect phase, level, equipment and remaining time", () => {
  const draft = plan([
    { ...movement("already-added", "Standing", "Warm-up", 120), sourceMovementId: "used" },
    { ...movement("already-in-main"), sourceMovementId: "used-in-main" },
  ]);
  const options = { phases: ["Warm-up"] };
  const library = [libraryMovement("valid", options), libraryMovement("used", options),
    libraryMovement("used-in-main", { phases: ["Warm-up", "Main"] }),
    libraryMovement("advanced", { ...options, level: "Advanced" }),
    libraryMovement("wrong-phase"), libraryMovement("band", { ...options, equipment: "Mat & Band" }),
    libraryMovement("unknown-level", { ...options, level: "Expert" })];
  const suggested = suggestMovements(draft, library, "Warm-up").map((item) => item.movement.id);
  assert.deepEqual(suggested, ["valid"]);
  assert.deepEqual(suggestMovements(draft, library, "Cool-down"), []);
});

test("suggestions prefer the current position, cap at three and stop at the phase limit", () => {
  const draft = plan([movement("existing", "Side-lying")]);
  const library = [libraryMovement("stand"), libraryMovement("sit", { position: "Seated" }),
    libraryMovement("side", { position: "Side-lying" }), libraryMovement("back", { position: "Supine" })];
  const suggestions = suggestMovements(draft, library, "Main");
  assert.equal(suggestions.length, 3);
  assert.equal(suggestions[0].movement.id, "side");
  assert.equal(suggestions[0].reason, "Same position group");
  assert.equal(suggestMovements(plan([movement("full", "Standing", "Main", 2100)]), library, "Main").length, 0);
  assert.equal(suggestMovements(plan([movement("over", "Standing", "Main", 2101)]), library, "Main").length, 0);
});

test("bodyweight and all listed equipment are recognised", () => {
  const draft = plan();
  draft.brief.equipment = ["Mat", "Band"];
  assert.equal(suggestMovements(draft, [libraryMovement("band", { equipment: "mat, BAND" }),
    libraryMovement("body", { equipment: "Bodyweight" })], "Main").length, 2);
});

test("manual suggestions do not reopen a previous position group", () => {
  const draft = plan([movement("standing"), movement("seated", "Seated")], { sequenceMode: "manual" });
  const library = [libraryMovement("new-standing"), libraryMovement("new-seated", { position: "Seated" })];
  assert.deepEqual(suggestMovements(draft, library, "Main").map((item) => item.movement.id), ["new-seated"]);
  assert.equal(suggestMovements({ ...draft, sequenceMode: "auto" }, library, "Main").length, 2);
});

test("legacy and new movement identities support suggestions and artwork", () => {
  assert.equal(movementSourceId({ id: "shoulder-rolls-1790841600000" }), "shoulder-rolls");
  assert.equal(movementSourceId({ id: "instance", sourceMovementId: "clamshell" }), "clamshell");
  assert.equal(movementSourceId({ id: "single-leg" }), "single-leg-stretch");
});

test("manual warnings flag repeated position transitions and phase reversals", () => {
  assert.match(sequenceWarnings([movement("a"), movement("b", "Seated"), movement("c")])[0], /returns to standing/);
  assert.match(sequenceWarnings([movement("a"), movement("b", "Standing", "Warm-up")])[0], /Phases/);
  assert.deepEqual(sequenceWarnings([movement("a"), movement("b", "Seated")]), []);
});

test("existing libraries receive new catalogue entries without replacing custom data", () => {
  const catalog = [libraryMovement("old", { phases: ["Warm-up"] }), libraryMovement("new")];
  const stored = [libraryMovement("old", { name: "My version", duration: 150 }), libraryMovement("custom")];
  const merged = mergeLibraryCatalog(catalog, stored);
  assert.deepEqual(merged.map((item) => item.id), ["old", "custom", "new"]);
  assert.equal(merged[0].name, "My version");
  assert.equal(merged[0].duration, 75);
  assert.deepEqual(merged[0].phases, ["Warm-up"]);
  assert.deepEqual(mergeLibraryCatalog(catalog, merged), merged);
  assert.equal(stored[0].phases, undefined);
});

test("deleted library movements stay excluded when the catalogue is merged", () => {
  const catalog = [libraryMovement("keep"), libraryMovement("remove")];
  const stored = [libraryMovement("custom"), libraryMovement("remove", { name: "Edited" })];
  const merged = mergeLibraryCatalog(catalog, stored, ["remove"]);
  assert.deepEqual(merged.map((item) => item.id), ["custom", "keep"]);
});

test("both sides produce linked cards with the correct supporting positions and total", () => {
  const source = libraryMovement("side-leg-lift", { position: "Side-lying", duration: 120, sideMode: "paired" });
  const next = insertMovement(plan(), source, "Main", "pair-one");
  assert.equal(selectionDuration(source), 150);
  assert.deepEqual(next.map((item) => [item.side, item.position, item.duration]), [
    ["right", "Left side-lying", 75], ["left", "Right side-lying", 75],
  ]);
  assert.equal(next[0].pairId, next[1].pairId);
  assert.notEqual(next[0].id, next[1].id);
  assert.equal(sideLabel(next[0]), "Right side");
  assert.equal(phaseTotal(plan(next), "Main"), 150);
});

test("a single side keeps its duration and remains repairable with the other side", () => {
  const source = libraryMovement("clamshell", { position: "Side-lying", sideMode: "paired" });
  const left = insertMovement(plan(), source, "Main", "left-instance", "left");
  assert.equal(selectionDuration(source, "left"), 75);
  assert.equal(left.length, 1);
  assert(classReadiness(plan(left)).errors.some((message) => message.includes("right side is missing")));
  const repaired = insertMovement(plan(left), source, "Main", "right-instance", "right");
  assert(!classReadiness(plan(repaired)).errors.some((message) => message.includes("side is missing")));
});

test("alternating movements add one card and are not doubled", () => {
  const source = libraryMovement("alternating", { sideMode: "alternating" });
  const next = insertMovement(plan(), source, "Main", "a");
  assert.equal(next.length, 1);
  assert.equal(phaseTotal(plan(next), "Main"), 75);
  assert.equal(sideLabel(next[0]), "Alternating sides");
});

test("working side never comes from the supporting side", () => {
  assert.equal(workingSide(movement("side-leg-left", "Right side-lying")), "left");
  assert.equal(workingSide(movement("unknown", "Left side-lying")), undefined);
  assert.equal(workingSide({ ...movement("legacy"), title: "Clamshell - Right" }), "right");
});

test("suggestions budget for both sides and surface pending review content", () => {
  const draft = plan([movement("existing", "Standing", "Main", 2025)]);
  const paired = libraryMovement("pair", { sideMode: "paired", duration: 60 });
  const sample = libraryMovement("sample", { reviewStatus: "needs-review" });
  const pending = suggestMovements(draft, [paired, sample], "Main");
  assert.deepEqual(pending.map((item) => item.movement.id), ["sample"]);
  assert.equal(pending[0].reason, "Review before adding");
  assert.equal(suggestMovements(draft, [{ ...paired, duration: 45 }], "Main").length, 0);
  assert.equal(suggestMovements(draft, [{ ...sample, reviewStatus: "reviewed" }], "Main").length, 1);
});

test("unique beginner suggestions fit the 35 minute main phase with matched side timings", () => {
  const base = [
    libraryMovement("side-leg-lift", { position: "Side-lying", duration: 120, sideMode: "paired" }),
    libraryMovement("clamshell", { position: "Side-lying", duration: 120, sideMode: "paired" }),
    libraryMovement("spine-twist", { position: "Seated", duration: 120 }),
  ];
  const library = [...base, ...additionalMovements];
  let draft = plan();
  let additions = 0;
  while (phaseRemaining(draft, "Main") > 0) {
    const suggestion = suggestMovements(draft, library, "Main")[0];
    if (!suggestion) break;
    const reviewed = { ...suggestion.movement, reviewStatus: "reviewed" };
    const movements = insertMovement(draft, reviewed, "Main", `suggested-${additions}`);
    draft = updatePlanSequence(draft, movements);
    additions += 1;
  }
  const fitted = { ...draft, movements: fitPhaseTiming(draft.movements, "Main") };
  assert.equal(phaseTotal(fitted, "Main"), 2100);
  assert.deepEqual(sequenceWarnings(fitted.movements), []);
  assert(fitted.movements.filter((card) => !card.kind).every((card) => card.duration === 75));
  const paired = fitted.movements.filter((card) => card.requiresPair);
  assert(paired.length > 0);
  assert(paired.every((card) => paired.some((other) =>
    card.pairId === other.pairId && card.side !== other.side && card.duration === other.duration)));
  assert(additions > 3);
});

test("manual additions prevent repeats and allow a matching side in the same phase", () => {
  const source = libraryMovement("side-card", { sideMode: "paired", phases: ["Main", "Cool-down"] });
  const [left] = insertMovement(plan(), source, "Main", "one", "left");
  const draft = plan([{ ...left, duration: 120 }]);
  assert.equal(insertMovement(draft, source, "Cool-down", "two"), draft.movements);
  const balanced = insertMovement(draft, source, "Main", "two");
  assert.deepEqual(balanced.map((card) => [card.side, card.duration, card.pairId]), [
    ["right", 120, "one"], ["left", 120, "one"],
  ]);
  assert.equal(insertMovement(plan(balanced), source, "Main", "three"), balanced);
  assert.deepEqual(sequenceWarnings(balanced), []);
  assert.match(sequenceWarnings([...balanced, { ...left, id: "legacy-repeat" }])[0], /appears more than once/);
});

test("completing a legacy Reformer pair keeps the existing spring setting and links both sides", () => {
  const setup = { group: 1, springs: "Studio setting", equipment: ["Straps"] };
  const source = libraryMovement("reformer-side", {
    equipment: "Reformer", sideMode: "paired", reformerSetup: { ...setup, springs: "Instructor sets" },
  });
  const original = {
    ...movement("legacy-right", "Side-lying", "Main", 60),
    sourceMovementId: source.id, side: "right", requiresPair: true, reformerSetup: setup,
  };
  const draft = plan([original], { brief: { ...plan().brief, equipment: ["Reformer"] } });
  const cards = insertMovement(draft, source, "Main", "paired-card");
  assert.deepEqual(cards.map(({ side, pairId, reformerSetup }) => [side, pairId, reformerSetup]), [
    ["right", "paired-card", setup], ["left", "paired-card", setup],
  ]);
  assert.deepEqual(sequenceWarnings(cards), []);
});

const completePlan = () => plan([
  ...Array.from({ length: 4 }, (_, index) =>
    movement(index ? `warm-${index}` : "warm", "Standing", "Warm-up")),
  ...Array.from({ length: 28 }, (_, index) =>
    movement(index ? `main-${index}` : "main", "Seated", "Main")),
  ...Array.from({ length: 4 }, (_, index) =>
    movement(index ? `cool-${index}` : "cool", "Supine", "Cool-down")),
]);

test("readiness checks every phase, invalid durations and incomplete cues", () => {
  assert.deepEqual(classReadiness(completePlan()), { ready: true, errors: [], warnings: [] });
  assert.equal(classReadiness(plan()).errors.length, 3);
  const draft = completePlan();
  draft.movements[4].duration = 74;
  assert(classReadiness(draft).errors.includes("Main is 0:01 short."));
  draft.movements[4].duration = NaN;
  draft.movements[4].cue = "";
  assert.equal(classReadiness(draft).ready, false);
  assert(classReadiness(draft).errors.some((message) => message.includes("positive number")));
  assert(classReadiness(draft).errors.some((message) => message.includes("complete the name")));
});

test("plan level remains stable when its display name changes", () => {
  const advanced = plan([], {
    brief: {
      program: "Advanced Strong Pilates",
      level: "Advanced",
      week: "Week 1",
      day: "Day 1",
      equipment: ["Mat"],
      energy: "Strong",
    },
  });
  advanced.brief.program = "Tuesday Flow";
  assert.equal(planLevel(advanced), "Advanced");
});

test("readiness enforces level and equipment for custom movements", () => {
  const draft = completePlan();
  draft.movements[4] = {
    ...draft.movements[4],
    sourceMovementId: "custom-band",
    title: "Custom band challenge",
  };
  const report = classReadiness(draft, [
    libraryMovement("custom-band", {
      name: "Custom band challenge",
      level: "Advanced",
      equipment: "Band",
      phases: ["Main"],
      reviewStatus: "reviewed",
    }),
  ]);
  assert(report.errors.some((message) => message.includes("requires an advanced class")));
  assert(report.errors.some((message) => message.includes("add Band")));
});

test("balanced cards are required even when total class timing is correct", () => {
  const draft = completePlan();
  draft.movements.splice(4, 2,
    { ...movement("left", "Side-lying", "Main", 60), sourceMovementId: "pair", side: "left", requiresPair: true },
    { ...movement("right", "Side-lying", "Main", 90), sourceMovementId: "pair", side: "right", requiresPair: true });
  assert.equal(phaseTotal(draft, "Main"), 2100);
  assert(classReadiness(draft).errors.some((message) => message.includes("matching time")));
  draft.movements[4].duration = 75;
  draft.movements[5].duration = 75;
  assert.equal(classReadiness(draft).ready, true);
  assert.equal(classReadiness(JSON.parse(JSON.stringify(draft))).ready, true);
});

test("a side in a different phase does not hide a missing counterpart", () => {
  const source = libraryMovement("paired", { sideMode: "paired" });
  const next = insertMovement(plan(), source, "Main", "pair");
  next[1].phase = "Cool-down";
  const errors = classReadiness(plan(next)).errors;
  assert(errors.some((message) => message.includes("right side is missing")));
  assert(errors.some((message) => message.includes("left side is missing")));
});

test("readiness separates sequence warnings from blocking phase order errors", () => {
  const draft = completePlan();
  draft.movements[4].position = "Standing";
  draft.movements[5].position = "Seated";
  draft.movements[6].position = "Standing";
  assert.equal(classReadiness(draft).ready, true);
  assert.equal(classReadiness(draft).warnings.length, 1);
  [draft.movements[0], draft.movements[35]] = [draft.movements[35], draft.movements[0]];
  assert(classReadiness(draft).errors.some((message) => message.includes("in that order")));
});

test("unreviewed library content cannot pass readiness", () => {
  const source = libraryMovement("main", { reviewStatus: "needs-review" });
  assert.equal(classReadiness(completePlan(), [source]).ready, false);
  assert.equal(classReadiness(completePlan(), [{ ...source, reviewStatus: "reviewed" }]).ready, true);
});

test("readiness blocks a movement assigned outside its approved phases", () => {
  const draft = completePlan();
  const source = libraryMovement("main", { phases: ["Warm-up"] });
  const report = classReadiness(draft, [source]);
  assert.equal(report.ready, false);
  assert(report.errors.includes("main: main is not an approved phase."));
  source.phases = ["Main"];
  assert.equal(classReadiness(draft, [source]).ready, true);
});

test("Reformer plans budget setup cards inside 50 minutes and keep each position together", () => {
  const library = [...additionalMovements, ...reformerMovements, ...reformerReferenceMovements];
  const matBrief = plan().brief;
  const reformerBrief = { ...matBrief, equipment: ["Reformer"], level: "Beginner" };
  const mat = createCataloguePlan(matBrief, library, "mat-only");
  const reformer = createCataloguePlan(reformerBrief, library, "reformer-only");
  assert(classReadiness(mat, library).ready);
  assert(mat.movements.filter(move => !move.kind).every(move => move.sourceMovementId.startsWith("manual-")));
  const exerciseCards = reformer.movements.filter(move => !move.kind);
  assert(exerciseCards.every(move => move.sourceMovementId.startsWith("reformer-") && move.duration === 60));
  assert.equal(reformer.movements.reduce((sum, move) => sum + move.duration, 0), 3000);
  assert.equal(phaseTotal(reformer, "Main"), 2400);
  const main = exerciseCards.filter(move => move.phase === "Main");
  assert(main.every(move => move.round === undefined));
  const positions = main.map(move => positionGroup(move.position))
    .filter((position, index, items) => index === 0 || position !== items[index - 1]);
  assert.equal(positions.length, new Set(positions).size);
  assert(!main.some(move => movementSourceId(move) === "reformer-seated-biceps"));
  assert.equal(hasRepeatedReformerRounds(reformer), false);
  assert.equal(new Set(reformer.movements.map(move => move.id)).size, reformer.movements.length);
  assert.equal(selectionDuration(reformerMovements.find(move => move.sideMode === "paired")), 120);
  const timed = fitPhaseTiming(reformer.movements, "Main", "Reformer");
  const setupCards = timed.filter(move => move.id.endsWith("-reformer-setup"));
  assert(setupCards.length > 0 && setupCards.every(move => move.duration === 30));
  assert.equal(timed, reformer.movements);
  assert(setupCards.every(move => !reformerSetupChanges(move, timed[timed.indexOf(move) + 1])));
  const readiness = classReadiness({ ...reformer, movements: timed }, library);
  assert(readiness.ready);
  assert(!readiness.warnings.some(message => message.includes("need time in the class timer")));
  const warmUp = exerciseCards.filter(move => move.phase === "Warm-up");
  assert.deepEqual(warmUp.slice(0, 3).map(movementSourceId),
    ["reformer-carriage-breathing", "reformer-pelvic-tilts", "reformer-bridge"]);
  assert(warmUp.some(move => move.reformerSetup?.springs === "2 red"));
  assert.equal(sideLabel(warmUp.at(-1)), "Both legs");
  assert(!readiness.warnings.some(message => message.includes("Set springs for")));
  const walking = reformerMovements.find(move => move.id === "reformer-running");
  assert.equal(walking.name, "Double Leg – Walking");
  assert(walking.aliases.includes("Running on the Reformer"));
  for (const level of ["Intermediate", "Advanced"]) {
    const draft = createCataloguePlan({ ...reformerBrief, level }, library, level);
    assert(classReadiness(draft, library).ready);
    assert.equal(draft.movements.reduce((sum, move) => sum + move.duration, 0), 3000);
    assert(draft.movements.every(move => (move.kind || move.duration === 60) && move.round === undefined));
  }
  assert.deepEqual(sequenceWarnings(reformer.movements), []);
  assert(classReadiness(reformer, library).ready);
  assert(!classReadiness(reformer, additionalMovements).ready);
  const pendingLibrary = reformerMovements.map(move => ({ ...move, reviewStatus: "needs-review" }));
  assert(!classReadiness(reformer, pendingLibrary).ready);
  assert.equal(createCataloguePlan(reformerBrief, pendingLibrary, "approved-only").movements.length, 0);
  assert(bookingMatchesPlan({ level: "Beginner" }, mat));
  assert(!bookingMatchesPlan({ level: "Beginner" }, reformer));
  assert(!bookingMatchesPlan({ level: "Beginner", classType: "Reformer" }, mat));
  assert(bookingMatchesPlan({ level: "Beginner", classType: "Reformer" }, reformer));
});

test("Reformer spring settings keep positions together and right sides first", () => {
  const straps = (springs) => ({ group: 1, equipment: ["Straps"], springs });
  const supine = { ...movement("supine", "Lying on back"), reformerSetup: straps("B") };
  const otherSupine = { ...movement("supine-other", "Lying on back"), reformerSetup: straps("R") };
  const seated = { ...movement("seated", "Seated"), reformerSetup: straps("B") };
  const sideCard = (family, side, springs) => ({
    ...movement(`${family}-${side}`, "Side-lying"), sourceMovementId: family, side, reformerSetup: straps(springs),
  });
  const scattered = [supine, seated, otherSupine, sideCard("clam", "left", "B"), sideCard("clam", "right", "B"),
    sideCard("sweep", "left", "R"), sideCard("sweep", "right", "R")];
  assert(sequenceWarnings(scattered).some((warning) => warning.includes("returns to lying on back")));
  const ordered = orderMovementsByPosition(scattered);
  assert.deepEqual(ordered.map((card) => card.id),
    ["supine", "supine-other", "clam-right", "sweep-right", "clam-left", "sweep-left", "seated"]);
  assert.deepEqual(sequenceWarnings(ordered), []);
  assert(reformerSetupChanges(undefined, supine));
  assert(reformerSetupChanges(supine, otherSupine));
  assert(!reformerSetupChanges(supine, seated));
  assert(!reformerSetupChanges(supine, { ...seated, reformerSetup: straps("Manual B") }));
  assert(!reformerSetupChanges(supine, { ...seated, reformerSetup: straps("1 blue") }));
  const kneeling = (id, springs, group) => ({
    ...movement(id, "Kneeling"), reformerSetup: { ...straps(springs), group },
  });
  const kneelingCards = [kneeling("one-blue", "1 blue", 3), kneeling("red-yellow", "Manual RY", 3),
    kneeling("manual-blue", "Manual B", 1)];
  assert.deepEqual(orderMovementsByPosition(kneelingCards).map(move => move.id),
    ["one-blue", "manual-blue", "red-yellow"]);
});

test("building a second Reformer round keeps the chosen first round and uses different exercises", () => {
  const library = [...reformerMovements, ...reformerReferenceMovements];
  const generated = createCataloguePlan({
    ...plan().brief, equipment: ["Reformer"], level: "Beginner", energy: "Calm", week: "Week 3", day: "Day 2",
  }, library, "rounds", { splitReformerMain: true });
  const first = generated.movements.filter(move => move.round === 1);
  const draft = {
    ...generated,
    sequenceMode: "manual",
    movements: generated.movements.filter(move => move.round !== 2).map(({ round, ...move }) => move),
  };
  assert(canBuildSecondReformerRound(draft));
  const movements = buildSecondReformerRound(draft, library, "round-two");
  assert.deepEqual(movements.filter(move => move.round === 1), first);
  assert.equal(movements.filter(move => move.round === 2).length, 20);
  assert.deepEqual(movements.filter(move => move.phase !== "Main"), draft.movements.filter(move => move.phase !== "Main"));
  assert.deepEqual(sequenceWarnings(movements.filter(move => move.round === 2)), []);
  assert(!hasRepeatedReformerRounds({ ...draft, movements }));
  assert(classReadiness({ ...draft, movements }, library).ready);
  const alreadyUsed = library.find(move => move.id === movementSourceId(first[0]));
  assert.equal(insertMovement({ ...draft, movements }, alreadyUsed, "Main", "duplicate", "both", 2), movements);
  const legacy = { ...draft, movements: [...draft.movements, ...first.map(move => ({ ...move, round: 2 })), ...first] };
  assert(hasRepeatedReformerRounds(legacy));
});

test("a depleted beginner library leaves the class short instead of recycling the first round", () => {
  const library = [...reformerMovements, ...reformerReferenceMovements].filter(move => move.id !== "reformer-reference-96");
  const draft = createCataloguePlan({ ...plan().brief, equipment: ["Reformer"], level: "Beginner" },
    library.filter(move => move.id !== "reformer-reference-97"), "short-round", { splitReformerMain: true });
  assert(phaseRemaining(draft, "Main") > 0);
  assert(!hasRepeatedReformerRounds(draft));
  assert(!classReadiness(draft, library).ready);
});

test("Reformer readiness reports the round with a timing error or a repeated exercise", () => {
  const library = [...reformerMovements, ...reformerReferenceMovements];
  const draft = createCataloguePlan({ ...plan().brief, equipment: ["Reformer"], level: "Beginner" }, library,
    "check-rounds", { splitReformerMain: true });
  const first = draft.movements.find(move => move.round === 1 && !move.requiresPair);
  const second = draft.movements.find(move => move.round === 2 && !move.requiresPair);
  const unequal = { ...draft, movements: draft.movements.map(move => move === first ? { ...move, round: 2 } : move) };
  assert.equal(phaseTotal(unequal, "Main"), 2400);
  const { report, issues } = inspectClassReadiness(unequal, library);
  assert.equal(report.ready, false);
  assert.equal(nextPlanningPhase(unequal), "Main");
  assert(issues.some(issue => issue.round === 1 && issue.message === "Round 1 is 1:00 short."));
  assert(issues.some(issue => issue.round === 2 && issue.message === "Round 2 is 1:00 over target."));
  const repeated = {
    ...draft, status: "saved",
    movements: draft.movements.map(move => move === second ? { ...first, id: second.id, round: 2 } : move),
  };
  const duplicate = inspectClassReadiness(repeated, library);
  assert.equal(duplicate.report.ready, false);
  assert(duplicate.issues.some(issue => issue.round === 2 && issue.movementId === second.id &&
    issue.message.includes("appears in both rounds")));
});

test("the picker uses each Reformer round's remaining time and keeps paired sides together", () => {
  const library = [...reformerMovements, ...reformerReferenceMovements];
  const draft = createCataloguePlan({ ...plan().brief, equipment: ["Reformer"], level: "Beginner" }, library,
    "fit-rounds", { splitReformerMain: true });
  const removed = [1, 2].map(round => draft.movements.find(move => move.round === round && !move.requiresPair));
  const short = { ...draft, movements: draft.movements.filter(move => !removed.includes(move)) };
  const single = library.find(move => move.id === movementSourceId(removed[0]));
  const paired = { ...library.find(move => move.id === "reformer-reference-96"), id: "custom-paired" };
  assert.equal(phaseRemaining(short, "Main"), 120);
  assert.deepEqual(suggestMovements(short, [single, paired], "Main").map(item => item.movement.id), [single.id]);
  assert.deepEqual(suggestMovements(short, [single, paired], "Main", undefined, 2).map(item => item.movement.id), [single.id]);
  assert.equal(insertMovement(short, paired, "Main", "both-sides", "both", 2), short.movements);
  const movements = insertMovement(short, single, "Main", "round-two-single", "both", 2);
  const added = movements.find(move => move.id === "round-two-single");
  assert.equal(added?.round, 2);
  assert.equal(added?.duration, 60);
  assert.equal(movementAddition({ ...short, movements }, paired, "Main", 2), null);
});

test("mixed Mat and Reformer bookings use the duration of each class", () => {
  const reformer = { classType: "Reformer", date: "2026-10-02", time: "09:00" };
  assert(scheduleSlotsOverlap(reformer, { ...reformer, classType: "Mat", time: "09:45" }));
  assert(!scheduleSlotsOverlap(reformer, { ...reformer, classType: "Mat", time: "09:50" }));
  assert(!scheduleSlotsOverlap({ ...reformer, classType: "Mat" }, { ...reformer, time: "09:45" }));
  assert.equal(nextAvailableClassSlot([reformer], new Date("2026-10-02T08:59:00+02:00")).time, "10:00");
});

test("reviewed Reformer reference cards track distinct pages and optional box equipment", () => {
  const pages = reformerReferenceMovements.map((movement) => movement.reference.page);
  assert.equal(pages.length, 114);
  assert.equal(new Set(pages).size, pages.length);
  assert(pages.every((page) => page >= 18 && page <= 163 && ![18, 19, 21, 29, 73, 85, 157, 160].includes(page)));
  assert(reformerReferenceMovements.every((movement) => movement.reviewStatus === "reviewed" && movement.cues[0]?.trim()));
  assert(reformerReferenceMovements.every((movement) => movement.reference.springCodes?.Beginner));

  const footwork = reformerReferenceMovements.find((movement) => movement.reference.page === 20);
  const armCircles = reformerReferenceMovements.find((movement) => movement.reference.page === 77);
  const footworkPlan = { ...plan(), movements: [], brief: { ...plan().brief, equipment: ["Reformer"] } };
  for (const [level, springs] of [["Beginner", "2 red"], ["Intermediate", "Manual GRR"]]) {
    const lesson = { ...footworkPlan, brief: { ...footworkPlan.brief, level } };
    assert.equal(insertMovement(lesson, footwork, footwork.phases[0], "footwork")[0].reformerSetup.springs, springs);
    const customised = { ...footwork, reformerSetup: { ...footwork.reformerSetup, springs: "Studio setting" } };
    assert.equal(insertMovement(lesson, customised, footwork.phases[0], "footwork")[0].reformerSetup.springs, "Studio setting");
  }
  const beginner = { ...footworkPlan, brief: { ...footworkPlan.brief, level: "Beginner" } };
  const [armCard] = insertMovement(beginner, armCircles, "Main", "arm-circles");
  assert.equal(armCard.reformerSetup.springs, "1 blue");
  assert.equal(sideLabel(armCard), "Both arms");

  const shortBox = reformerReferenceMovements.find((movement) => movement.reference.page === 133);
  const reformer = plan();
  reformer.brief = { ...reformer.brief, level: "Intermediate", equipment: ["Reformer"] };
  const pending = { ...shortBox, reviewStatus: "needs-review" };
  assert(movementCompatibility(reformer, pending, "Main").includes("instructor review is still needed."));
  assert(movementCompatibility(reformer, shortBox, "Main").includes("add Reformer Box to the class equipment."));
  reformer.brief.equipment.push("Reformer Box");
  assert.deepEqual(movementCompatibility(reformer, shortBox, "Main"), []);
});

test("all built-in cards have primary cues and movement-specific form checks", () => {
  const movements = [...additionalMovements, ...reformerMovements, ...reformerReferenceMovements];
  assert.equal(movements.length, 209);
  assert(movements.every(({ cues, formCheck, reviewStatus }) =>
    cues[0]?.trim() && formCheck?.trim() && reviewStatus === "reviewed"));
  assert.equal(new Set(movements.map((movement) => movement.formCheck)).size, movements.length);

  const savedEdits = [additionalMovements[0], reformerReferenceMovements[0]].map(
    ({ formCheck, ...movement }) => ({
      ...movement,
      cues: ["An instructor's customised cue."],
      reviewedBy: "Test instructor",
      reviewStatus: "reviewed",
    }),
  );
  const merged = mergeLibraryCatalog(movements, savedEdits);
  for (const edited of savedEdits) {
    const movement = merged.find(({ id }) => id === edited.id);
    assert.deepEqual(movement.cues, edited.cues);
    assert.equal(movement.reviewStatus, "reviewed");
    assert.equal(movement.formCheck, movements.find(({ id }) => id === edited.id).formCheck);
  }
});

test("every Mat manual card is reviewed and restricted variations are selectable at Advanced", () => {
  assert.equal(additionalMovements.length, 79);
  const detailed = additionalMovements.filter((item) => item.manual.coverage === "detailed");
  const references = additionalMovements.filter((item) => item.manual.coverage === "reference-only");
  assert.equal(detailed.length, 53);
  assert.equal(references.length, 26);
  assert(detailed.every((item) => item.cues.length && item.manual.setup && item.manual.movement));
  assert(additionalMovements.every((item) => item.cues[0]?.trim()));
  assert(additionalMovements.every((item) => item.reviewStatus === "reviewed"));
  assert(additionalMovements.every((item) => item.manual.pages.every((page) => page >= 12 && page <= 78)));
  const advanced = { ...plan(), brief: { ...plan().brief, level: "Advanced" } };
  for (const item of additionalMovements.filter((item) => item.manual.classification === "restricted")) {
    assert.equal(item.level, "Advanced");
    assert.deepEqual(movementCompatibility(advanced, item, item.phases[0]), []);
    assert(movementCompatibility(plan(), item, item.phases[0]).length);
    assert.deepEqual(suggestMovements(advanced, [item], item.phases[0]), []);
  }
  assert.equal(new Set(additionalMovements.map((item) => item.id)).size, additionalMovements.length);
  assert(additionalMovements.every((item) => item.duration === MOVEMENT_DURATION_SECONDS));
  assert(additionalMovements.every((item) => item.phases.length > 0));
  assert(additionalMovements.some((item) => item.phases.includes("Warm-up")));
  assert(additionalMovements.some((item) => item.phases.includes("Main")));
  assert(additionalMovements.some((item) => item.phases.includes("Cool-down")));
});

test("existing Mat and Reformer demonstrations map to matching cards", () => {
  const artworkSource = readFileSync(
    new URL("../src/aiMovementArtwork.ts", import.meta.url),
    "utf8",
  );
  const entries = [...artworkSource.matchAll(/"([^"]+)": require\("(\.\.\/assets\/ai-movements\/[^"]+\.jpg)"\)/g)];
  assert.deepEqual(
    entries.map(([, id]) => id).sort(),
    [...additionalMovements, ...reformerMovements, ...reformerReferenceMovements]
      .map((movement) => movement.id).sort(),
  );
  for (const [, id, path] of entries) {
    assert(path.endsWith(`/${id}.jpg`), `Wrong file for ${id}`);
    assert(existsSync(new URL(path, import.meta.url)), `Missing file for ${id}`);
  }
});

test("catalogue review and cues migrate into previously stored samples", () => {
  const curated = libraryMovement("hip-circles", {
    cues: ["Keep the pelvis controlled."],
    reviewStatus: "reviewed",
  });
  const storedSample = libraryMovement("hip-circles", {
    cues: [],
    reviewStatus: "needs-review",
  });
  const [merged] = mergeLibraryCatalog([curated], [storedSample]);
  assert.equal(merged.reviewStatus, "reviewed");
  assert.deepEqual(merged.cues, curated.cues);
});

test("cached Reformer reference cards receive the reviewed instructions and keep a saved photo", () => {
  const card = reformerReferenceMovements.find(({ reference }) => reference.page === 83);
  const cached = {
    ...card,
    cues: ["Old cue."],
    formCheck: "Old check.",
    reviewStatus: "needs-review",
    reference: { ...card.reference, reviewNote: "Awaiting review." },
    imageUri: "data:image/jpeg;base64,test",
  };
  const [updated] = mergeLibraryCatalog([card], [cached]);
  assert.deepEqual(updated, { ...card, imageUri: cached.imageUri });
});

test("a blank older instructor cue falls back to the reviewed catalogue cue", () => {
  const reference = additionalMovements.find((item) => item.id === "manual-corkscrew");
  const previous = { ...reference, cues: [" "], reviewStatus: "reviewed", reviewedBy: "Instructor" };
  const [updated] = mergeLibraryCatalog([reference], [previous]);
  assert.deepEqual(updated.cues, reference.cues);
  assert.equal(updated.reviewStatus, "reviewed");
  const ownCue = { ...previous, cues: ["My approved cue."] };
  const [approved] = mergeLibraryCatalog([reference], [ownCue]);
  assert.deepEqual(approved.cues, ownCue.cues);
  assert.equal(approved.reviewStatus, "reviewed");
});

test("older plans fill blank cues from matching approved sources and keep existing edits", () => {
  const approved = libraryMovement("shoulder-rolls", { cues: ["Roll the shoulders gently."], reviewStatus: "reviewed" });
  const pending = libraryMovement("reference", { cues: ["Suggested cue."], reviewStatus: "needs-review" });
  const original = plan([
    { ...movement("shoulder-rolls-1790841600000"), cue: "" },
    { ...movement("edited"), sourceMovementId: approved.id, cue: "My coaching cue." },
    { ...movement("pending"), sourceMovementId: pending.id, cue: " " },
    { ...movement("unmatched"), cue: "" },
  ], { status: "saved" });
  const restored = fillMissingPlanCues(original, [approved, pending]);
  assert.equal(restored.id, original.id);
  assert.equal(restored.version, original.version);
  assert.equal(restored.status, "saved");
  assert.deepEqual(restored.movements.map((move) => move.cue), [
    approved.cues[0], "My coaching cue.", " ", "",
  ]);
  assert.equal(original.movements[0].cue, "");
  assert.equal(fillMissingPlanCues(restored, [approved, pending]), restored);
});

test("catalogue merges preserve instructor approvals and explicit side choices", () => {
  const sample = libraryMovement("paired", { sideMode: "paired", reviewStatus: "needs-review" });
  const reviewed = { ...sample, sideMode: "together", reviewStatus: "reviewed", reviewedBy: "Test instructor", reviewedAt: 123 };
  const merged = mergeLibraryCatalog([sample], [reviewed]);
  const normalized = [{ ...reviewed, duration: MOVEMENT_DURATION_SECONDS }];
  assert.deepEqual(merged, normalized);
  assert.deepEqual(mergeLibraryCatalog([sample], JSON.parse(JSON.stringify(merged))), normalized);
});

test("manual migration removes retired defaults, preserves custom work and is idempotent", () => {
  const custom = libraryMovement("custom-instructor", { cues: ["My cue"] });
  const editedSample = libraryMovement("hip-circles", { reviewedBy: "Instructor", cues: ["My adapted exercise"] });
  const reviewed = { ...additionalMovements.find((item) => item.id === "manual-cleopatra"),
    reviewedBy: "Instructor", reviewStatus: "reviewed", cues: ["Approved cue"] };
  const deletedId = "manual-clam";
  const stored = [...retiredMovementIds.filter((id) => id !== editedSample.id).map((id) => libraryMovement(id)), custom, reviewed, editedSample];
  const snapshot = JSON.stringify(stored);
  const merged = mergeLibraryCatalog(additionalMovements, stored, [deletedId], retiredMovementIds);
  assert(!merged.some((item) => (retiredMovementIds.includes(item.id) && item.id !== editedSample.id) || item.id === deletedId));
  assert.deepEqual(merged.find((item) => item.id === custom.id), custom);
  assert.deepEqual(merged.find((item) => item.id === editedSample.id), editedSample);
  assert.deepEqual(merged.find((item) => item.id === reviewed.id), reviewed);
  assert.deepEqual(mergeLibraryCatalog(additionalMovements, merged, [deletedId], retiredMovementIds), merged);
  assert.equal(JSON.stringify(stored), snapshot);
});

test("manual templates fill all phases at each level with reviewed movements and balanced sides", () => {
  for (const level of ["Beginner", "Intermediate", "Advanced"]) {
    for (const energy of ["Calm", "Flowing", "Energising", "Strong"]) {
      const generated = createCataloguePlan({ ...plan().brief, level, energy }, additionalMovements, level);
      assert.equal(phaseTotal(generated, "Warm-up"), 300);
      assert.equal(phaseTotal(generated, "Main"), 2100);
      assert.equal(phaseTotal(generated, "Cool-down"), 300);
      assert.equal(new Set(generated.movements.map((item) => item.id)).size, generated.movements.length);
      assert(generated.movements.filter((item) => !item.kind).every((item) => item.sourceMovementId.startsWith("manual-")));
      const exercises = generated.movements.filter((item) => !item.kind);
      assert.equal(exercises.length, 34);
      assert(exercises.every((item) => item.duration === 75));
      assert.equal(generated.movements.filter((item) => item.kind).reduce((total, item) => total + item.duration, 0), 150);
      assert(exercises.every((item, index) => index === 0 || flowRank(item) >= flowRank(exercises[index - 1])));
      assert.deepEqual(classReadiness(generated, additionalMovements), { ready: true, errors: [], warnings: [] });
    }
  }
});

test("the catalogue uses kneeling for the 90/90 lunge and carries Reformer setups into teaching order", () => {
  const lunge = additionalMovements.find((move) => move.id === "manual-90-90-lunge");
  assert.equal(positionGroup(lunge.position), "Kneeling");
  assert.equal(lunge.duration, 75);
  const library = [...reformerMovements, ...reformerReferenceMovements];
  assert(library.every((move) => move.reformerSetup?.springs && Array.isArray(move.reformerSetup.equipment)));
  const reformer = createCataloguePlan({ ...plan().brief, level: "Intermediate",
    equipment: ["Reformer", "Reformer Box"] }, library, "reformer-flow", { splitReformerMain: true });
  const main = reformer.movements.filter((move) => move.phase === "Main");
  assert.equal(main.length, 40);
  assert(main.every((move) => move.duration === 60 && move.reformerSetup));
  assert(main.some((move) => move.reformerSetup.equipment.includes("Long box")));
});

test("energy choices produce distinct ready-to-teach sequences", () => {
  const energies = ["Calm", "Flowing", "Energising", "Strong"];
  const generated = energies.map((energy) =>
    createCataloguePlan(
      { ...plan().brief, level: "Beginner", energy },
      additionalMovements,
      energy,
    ),
  );
  const signatures = generated.map((item) =>
    item.movements.map((movement) => movement.sourceMovementId).join(","),
  );
  assert.equal(new Set(signatures).size, energies.length);
  assert(generated.every((item) => classReadiness(item, additionalMovements).ready));
});

test("every scheduled lesson varies the reviewed Mat template without repeats or timing gaps", () => {
  for (const level of ["Beginner", "Intermediate", "Advanced"]) {
    for (const energy of ["Calm", "Flowing", "Energising", "Strong"]) {
      const signatures = new Set();
      for (let week = 1; week <= 4; week++) {
        for (let day = 1; day <= 5; day++) {
          const generated = createCataloguePlan(
            { ...plan().brief, level, energy, week: `Week ${week}`, day: `Day ${day}` },
            additionalMovements,
            "lesson",
          );
          assert.deepEqual(classReadiness(generated, additionalMovements), { ready: true, errors: [], warnings: [] });
          signatures.add(generated.movements.map(({ sourceMovementId, side }) => [sourceMovementId, side]).flat().join(","));
        }
      }
      assert(signatures.size >= 16, `${level} ${energy}: ${signatures.size} distinct sequences`);
    }
  }
});

test("Beginner Mat weeks rotate the actual main movements while keeping 45-minute lessons", () => {
  for (const energy of ["Calm", "Flowing", "Energising", "Strong"]) {
    const exerciseSets = new Set();
    let previous;
    for (let week = 1; week <= 4; week++) {
      for (let day = 1; day <= 5; day++) {
        const generated = createCataloguePlan(
          { ...plan().brief, level: "Beginner", energy, week: `Week ${week}`, day: `Day ${day}` },
          additionalMovements, "beginner-mat-variety",
        );
        const signature = [...new Set(generated.movements.filter(move => move.phase === "Main" && !move.kind).map(movementSourceId))].sort().join(",");
        assert.notEqual(signature, previous);
        assert.deepEqual(["Warm-up", "Main", "Cool-down"].map(phase => phaseTotal(generated, phase)), [300, 2100, 300]);
        for (const move of generated.movements) {
          if (move.kind) continue;
          const source = additionalMovements.find(item => item.id === movementSourceId(move));
          assert.equal(source.reviewStatus, "reviewed");
          assert.deepEqual(movementCompatibility(generated, source, move.phase), []);
        }
        exerciseSets.add(signature);
        previous = signature;
      }
    }
    assert(exerciseSets.size >= 12, `${energy} has only ${exerciseSets.size} distinct main exercise sets`);
  }
});

test("the picker and saved plan identify the same incompatible movement and phase", () => {
  const source = libraryMovement("advanced-band", {
    level: "Advanced", equipment: "Band", phases: ["Main"], reviewStatus: "reviewed",
  });
  const original = plan();
  const selected = insertMovement(original, source, "Warm-up", "card");
  const compatibility = movementCompatibility(original, source, "Warm-up");
  assert.equal(compatibility.length, 3);
  const { report, issues } = inspectClassReadiness({ ...original, movements: selected }, [source]);
  assert.equal(report.ready, false);
  assert.deepEqual(issues.filter(({ movementId }) => movementId === "card"), compatibility.map((message) => ({
    phase: "Warm-up", movementId: "card", message: `${source.name}: ${message}`,
  })));
});

test("workspace sync metadata keeps the revision used by a locally pending save", () => {
  const pending = { workspaceId: "workspace", revision: 14, pending: true };
  assert.deepEqual(readWorkspaceSync(JSON.stringify(pending)), pending);
  assert.equal(readWorkspaceSync(null), undefined);
  assert.equal(readWorkspaceSync("{"), undefined);
  assert.equal(readWorkspaceSync(JSON.stringify({ ...pending, revision: -1 })), undefined);
});

test("classes ended early appear in history and cannot appear as upcoming", () => {
  const now = new Date("2026-11-25T08:00:00+02:00");
  const ended = { id: "early", status: "ENDED EARLY", date: "2026-11-26", time: "09:00" };
  assert.deepEqual(filterSchedule([ended], "Upcoming", now), []);
  assert.deepEqual(filterSchedule([ended], "Completed", now), [ended]);
});

test("templates respect removed movements and leave an incomplete draft for an empty library", () => {
  assert.deepEqual(createCataloguePlan(plan().brief, [], "empty").movements, []);
  const sparse = createCataloguePlan(plan().brief, [
    libraryMovement("only", { reviewStatus: "reviewed" }),
  ], "sparse");
  assert.equal(phaseTotal(sparse, "Main"), MOVEMENT_DURATION_SECONDS);
  assert.equal(classReadiness(sparse).ready, false);
  const available = additionalMovements.filter((item) => item.id !== "manual-squat");
  const generated = createCataloguePlan(plan().brief, available, "deleted");
  assert(!generated.movements.some((item) => item.sourceMovementId === "manual-squat"));
  assert.equal(classReadiness(generated, available).ready, true);
});

test("manual suggestions exclude pending reviews and respect phase-specific minimum levels", () => {
  const skater = additionalMovements.find((item) => item.id === "manual-skater");
  const cleopatra = additionalMovements.find((item) => item.id === "manual-cleopatra");
  assert.deepEqual(suggestMovements(plan(), [skater], "Main"), []);
  assert.deepEqual(suggestMovements(plan(), [{ ...cleopatra, reviewStatus: "needs-review" }], "Warm-up"), []);
  const draft = plan(insertMovement(plan(), skater, "Main", "test"));
  assert(classReadiness(draft, [skater]).errors.some((error) => error.includes("intermediate class")));
  assert(suggestMovements({ ...plan(), brief: { ...plan().brief, program: "Intermediate" } }, [skater], "Main").length);
});

test("replacements use the live catalogue and replace both sides without losing source data", () => {
  const original = createCataloguePlan(plan().brief, additionalMovements, "replace");
  const index = original.movements.findIndex((item) => item.requiresPair && item.phase === "Main");
  assert(index >= 0);
  const family = original.movements[index].sourceMovementId;
  const library = [...additionalMovements,
    libraryMovement("new-paired", { reviewStatus: "reviewed", sideMode: "paired" })];
  const choices = catalogueReplacementChoices(original, index, library);
  assert(choices.some((choice) => choice.id === "new-paired"));
  const chosen = replaceCatalogueMovement(original, index, library, "chosen", "new-paired");
  assert.equal(chosen.filter((card) => card.sourceMovementId === "new-paired").length, 2);
  assert.equal(replaceCatalogueMovement(original, index, library, "invalid", "missing"), original.movements);
  const next = replaceCatalogueMovement(original, index, library, "new");
  assert.equal(next.length, original.movements.length);
  assert(!next.some((item) => item.sourceMovementId === family));
  assert.deepEqual(next.map((item) => item.duration), original.movements.map((item) => item.duration));
  assert.deepEqual(classReadiness({ ...original, movements: orderMovementsByPosition(next) }, library),
    { ready: true, errors: [], warnings: [] });
  assert(next.every((item) => (item.kind || item.sourceMovementId) && item.cue));
  const legacyPair = {
    ...original,
    movements: original.movements.map((card) => card.sourceMovementId === family
      ? { ...card, pairId: card.id } : card),
  };
  const replacedLegacy = replaceCatalogueMovement(legacyPair, index, library, "legacy");
  assert.equal(replacedLegacy.filter((card) => card.sourceMovementId === "new-paired").length, 2);
  assert.equal(replaceCatalogueMovement(original, index, [], "none"), original.movements);
});
