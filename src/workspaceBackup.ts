import { PHASES } from "./planning.ts";
import { isRecoverableTeachingSession } from "./teaching.ts";

export const WORKSPACE_BACKUP_FORMAT = "blush-bodies-workspace-backup";
export const WORKSPACE_BACKUP_VERSION = 1;

type BackupAccount = {
  email: string;
  role: string;
  authUserId?: string;
};

type BackupEnvelope = {
  format: typeof WORKSPACE_BACKUP_FORMAT;
  version: typeof WORKSPACE_BACKUP_VERSION;
  exportedAt: string;
  workspace: Record<string, unknown>;
};

export type WorkspaceBackupErrorCode =
  | "invalid-json"
  | "unsupported"
  | "wrong-account"
  | "invalid-workspace";

export class WorkspaceBackupError extends Error {
  readonly code: WorkspaceBackupErrorCode;

  constructor(
    code: WorkspaceBackupErrorCode,
    message: string,
  ) {
    super(message);
    this.code = code;
    this.name = "WorkspaceBackupError";
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isString = (value: unknown): value is string =>
  typeof value === "string";

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const isStringList = (value: unknown) => Array.isArray(value) && value.every(isString);
const optionalStrings = (record: Record<string, unknown>, keys: string[]) =>
  keys.every((key) => record[key] === undefined || isString(record[key]));
const isDate = (value: unknown) => isString(value) && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  new Date(`${value}T00:00:00Z`).toJSON()?.slice(0, 10) === value;
const isTime = (value: unknown) => isString(value) && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
const isStatus = (value: unknown) => isString(value) &&
  ["READY", "NEEDS PLAN", "DRAFT", "IN PROGRESS", "COMPLETED", "ENDED EARLY", "CANCELLED"].includes(value);
const isPhase = (value: unknown) => PHASES.some((phase) => phase === value);
const isReformerSetup = (value: unknown) =>
  isRecord(value) && isFiniteNumber(value.group) && isString(value.springs) && isStringList(value.equipment) &&
  (value.bothLimbs === undefined || value.bothLimbs === "arms" || value.bothLimbs === "legs");

const isPlanMovement = (value: unknown) =>
  isRecord(value) && isString(value.id) && isString(value.title) && isString(value.position) &&
  isPhase(value.phase) && isFiniteNumber(value.duration) && value.duration > 0 &&
  (value.reformerSetup === undefined || isReformerSetup(value.reformerSetup)) &&
  optionalStrings(value, ["cue", "sourceMovementId", "imageUri", "pairId", "side"]);

const isPlan = (value: unknown) =>
  isRecord(value) &&
  isString(value.id) &&
  isRecord(value.brief) &&
  isString(value.brief.program) &&
  isString(value.brief.week) &&
  isString(value.brief.day) &&
  isString(value.brief.energy) && isStringList(value.brief.equipment) &&
  (value.brief.scheduledDate === undefined || isDate(value.brief.scheduledDate)) &&
  (value.brief.scheduledTime === undefined || isTime(value.brief.scheduledTime)) &&
  (value.status === "saved" || value.status === "draft") &&
  (value.sequenceMode === undefined || value.sequenceMode === "auto" || value.sequenceMode === "manual") &&
  isFiniteNumber(value.version) && value.version >= 1 &&
  Array.isArray(value.movements) && value.movements.every(isPlanMovement);

const isScheduleSlot = (value: unknown) =>
  isRecord(value) &&
  isString(value.id) &&
  isDate(value.date) && isTime(value.time) && isStatus(value.status) &&
  isString(value.level) && isString(value.lesson) &&
  (value.classType === undefined || value.classType === "Mat" || value.classType === "Reformer") &&
  (value.planId === undefined || isString(value.planId));

const isSession = (value: unknown) =>
  isRecord(value) &&
  isFiniteNumber(value.startedAt) &&
  isFiniteNumber(value.endedAt) && value.endedAt >= value.startedAt &&
  isFiniteNumber(value.completed) &&
  isFiniteNumber(value.total) && Number.isInteger(value.total) && value.total > 0 &&
  Number.isInteger(value.completed) && value.completed >= 0 && value.completed <= value.total &&
  isFiniteNumber(value.plannedSeconds) && value.plannedSeconds > 0 &&
  isFiniteNumber(value.actualSeconds) && value.actualSeconds >= 0 &&
  (value.elapsedSeconds === undefined || (isFiniteNumber(value.elapsedSeconds) && value.elapsedSeconds >= 0)) &&
  (value.endedEarly === undefined || typeof value.endedEarly === "boolean") &&
  (value.timeLimitReached === undefined || typeof value.timeLimitReached === "boolean") &&
  optionalStrings(value, ["notes", "planId", "program", "scheduledClassId"]);

const isBase64 = (value: string) =>
  value.length > 0 &&
  value.length % 4 === 0 &&
  /^[A-Za-z0-9+/]*={0,2}$/.test(value);

const isBackupImage = (value: unknown) =>
  isRecord(value) &&
  isString(value.fileName) &&
  value.fileName.length > 0 &&
  value.fileName.length <= 255 &&
  isString(value.base64) &&
  isBase64(value.base64);

const isReference = (value: unknown) => isRecord(value) &&
  isString(value.document) && isFiniteNumber(value.page) && optionalStrings(value, ["reviewNote"]) &&
  (value.springCodes === undefined ||
    (isRecord(value.springCodes) && Object.values(value.springCodes).every(isString)));
const isManual = (value: unknown) => isRecord(value) &&
  isString(value.document) && isStringList(value.units) && isStringList(value.notes) &&
  Array.isArray(value.pages) && value.pages.every(isFiniteNumber) &&
  optionalStrings(value, ["levelNote", "setup", "movement", "watchPoints", "progressions", "regressions",
    "variations", "additionalWatchPoints", "muscles", "purpose"]);

const isLibraryMovement = (value: unknown) =>
  isRecord(value) &&
  isString(value.id) &&
  isString(value.name) &&
  isString(value.position) &&
  isString(value.equipment) && isString(value.level) &&
  isFiniteNumber(value.duration) && value.duration > 0 &&
  isStringList(value.cues) &&
  (value.reformerSetup === undefined || isReformerSetup(value.reformerSetup)) &&
  (value.phases === undefined || (Array.isArray(value.phases) && value.phases.every(isPhase))) &&
  optionalStrings(value, ["imageUri", "formCheck", "mainLevel", "reviewedBy"]) &&
  (value.reference === undefined || isReference(value.reference)) &&
  (value.manual === undefined || isManual(value.manual)) &&
  (value.backupImage === undefined || isBackupImage(value.backupImage));

const isRecentlyDeletedItem = (value: unknown) => {
  if (!isRecord(value) || !isString(value.id) || !isString(value.kind))
    return false;
  if (!isFiniteNumber(value.deletedAt)) return false;
  if (value.kind === "movement") return isLibraryMovement(value.movement);
  if (value.kind === "draft" || value.kind === "plan")
    return isPlan(value.plan) && Array.isArray(value.assignments) && value.assignments.every((assignment) =>
      isRecord(assignment) && isString(assignment.id) && isStatus(assignment.status));
  return false;
};

const isPreferences = (value: unknown) =>
  isRecord(value) &&
  (value.teachingMode === "Guided" || value.teachingMode === "Minimal") &&
  typeof value.vibration === "boolean" &&
  typeof value.countdownSound === "boolean" &&
  typeof value.completionSound === "boolean";

const isDraftPlanList = (value: unknown) => Array.isArray(value) &&
  value.every((item) => isPlan(item) && item.status === "draft") &&
  new Set(value.map((item) => item.id)).size === value.length;

const isWorkspace = (value: unknown): value is Record<string, unknown> =>
  isRecord(value) &&
  isRecord(value.account) &&
  isString(value.account.email) &&
  isString(value.account.role) &&
  optionalStrings(value.account, ["name", "phone", "authUserId"]) &&
  isPlan(value.plan) &&
  typeof value.hasActiveDraft === "boolean" &&
  (value.draftPlans === undefined || isDraftPlanList(value.draftPlans)) &&
  Array.isArray(value.savedPlans) &&
  value.savedPlans.every(isPlan) &&
  Array.isArray(value.sessionHistory) &&
  value.sessionHistory.every(isSession) &&
  Array.isArray(value.schedule) &&
  value.schedule.every(isScheduleSlot) &&
  Array.isArray(value.libraryMovements) &&
  value.libraryMovements.every(isLibraryMovement) &&
  Array.isArray(value.deletedMovementIds) &&
  value.deletedMovementIds.every(isString) &&
  Array.isArray(value.recentlyDeleted) &&
  value.recentlyDeleted.every(isRecentlyDeletedItem) &&
  Array.isArray(value.favourites) &&
  value.favourites.every(isString) &&
  (value.activeTeachingSession === undefined || (isRecord(value.activeTeachingSession) &&
    isPlan(value.activeTeachingSession.plan) && isRecoverableTeachingSession(value.activeTeachingSession))) &&
  isPreferences(value.instructorPreferences);

const workspaceCollections = [
  ["savedPlans", isPlan],
  ["sessionHistory", isSession],
  ["schedule", isScheduleSlot],
  ["libraryMovements", isLibraryMovement],
  ["recentlyDeleted", isRecentlyDeletedItem],
  ["deletedMovementIds", isString],
  ["favourites", isString],
] as const;

export const isSharedWorkspaceSnapshot = (value: unknown): value is Record<string, unknown> => {
  if (!isRecord(value)) return false;
  // A workspace provisioned by Auth starts with an empty snapshot.
  if (Object.keys(value).length === 0) return true;
  if (!isPlan(value.plan)) return false;
  if (value.draftPlans !== undefined && !isDraftPlanList(value.draftPlans)) return false;
  if (value.account !== undefined && (!isRecord(value.account) ||
      !optionalStrings(value.account, ["email", "name", "role", "phone", "authUserId"]))) return false;
  return workspaceCollections.every(([key, isItem]) => {
    const entries = value[key];
    return entries === undefined || (Array.isArray(entries) && entries.every(isItem));
  });
};

export const parseWorkspaceBackup = <T>(
  raw: string,
  expectedAccount: BackupAccount,
): T => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new WorkspaceBackupError(
      "invalid-json",
      "The selected file is not a readable Blush Bodies backup.",
    );
  }

  if (
    !isRecord(parsed) ||
    parsed.format !== WORKSPACE_BACKUP_FORMAT ||
    parsed.version !== WORKSPACE_BACKUP_VERSION
  )
    throw new WorkspaceBackupError(
      "unsupported",
      "This backup version is not supported by this app.",
    );

  if (!isWorkspace(parsed.workspace))
    throw new WorkspaceBackupError(
      "invalid-workspace",
      "This backup is incomplete or damaged.",
    );

  const backupAccount = parsed.workspace.account as BackupAccount;
  const sameAccount = backupAccount.authUserId && expectedAccount.authUserId
    ? backupAccount.authUserId === expectedAccount.authUserId
    : backupAccount.email.toLowerCase() === expectedAccount.email.toLowerCase();
  if (
    !sameAccount ||
    backupAccount.role !== expectedAccount.role
  )
    throw new WorkspaceBackupError(
      "wrong-account",
      "This backup belongs to a different account.",
    );

  return parsed.workspace as T;
};

export const createWorkspaceBackupEnvelope = <T>(workspace: T): BackupEnvelope => ({
  format: WORKSPACE_BACKUP_FORMAT,
  version: WORKSPACE_BACKUP_VERSION,
  exportedAt: new Date().toISOString(),
  workspace: workspace as Record<string, unknown>,
});

export const safeBackupImageFileName = (
  fileName: string,
  fallbackId: string,
) => {
  const safe = fileName
    .replace(/[^a-z0-9._-]/gi, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/^\.+/, "")
    .slice(0, 120);
  if (safe && safe !== ".") return safe;
  const fallback = fallbackId.replace(/[^a-z0-9_-]/gi, "-").slice(0, 80);
  return `${fallback || "movement"}.jpg`;
};
