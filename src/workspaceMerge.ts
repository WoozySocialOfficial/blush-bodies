import type { ClassPlan, LibraryMovement } from "./planning.ts";
import {
  bookingBlocksTime, nextTimeAfterBookingConflict, sameBookingTime, scheduleSlotsOverlap, upsertScheduleSlot,
  type BookingTime, type SchedulePoint,
} from "./scheduling.ts";

type Identified = { id: string };
type Booking = Identified & SchedulePoint & { planId?: string; status: string };
type DeletedItem = Identified & { kind: "movement" | "draft" | "plan"; movement?: Identified; plan?: Identified };
type WorkspaceContents = {
  plan: ClassPlan;
  hasActiveDraft: boolean;
  draftPlans?: ClassPlan[];
  savedPlans: ClassPlan[];
  schedule: Booking[];
  libraryMovements: LibraryMovement[];
  deletedMovementIds: string[];
  sessionHistory: { startedAt: number }[];
  recentlyDeleted: DeletedItem[];
  favourites: string[];
  instructorPreferences: Record<string, boolean | string>;
  activeTeachingSession?: unknown;
};

export type WorkspaceConflict = {
  id: string;
  section: "plan" | "draft" | "class" | "movement" | "session" | "teaching" | "deleted" | "favourite" | "preference";
  itemId: string;
  device: unknown;
  online: unknown;
  bookingTime?: { occupied: Booking; alternative?: BookingTime };
};

export type WorkspaceChoices = ReadonlyMap<string, {
  side: "device" | "online";
  conflict: WorkspaceConflict;
}>;

export const workspaceDrafts = (workspace: Partial<Pick<WorkspaceContents, "plan" | "hasActiveDraft" | "draftPlans">>) =>
  workspace.draftPlans ?? (workspace.plan?.status === "draft" && workspace.hasActiveDraft !== false ? [workspace.plan] : []);

// JSON objects can arrive with different key order from the database.
export const sameWorkspaceValue = (first: unknown, second: unknown): boolean => {
  if (first === second) return true;
  if (Array.isArray(first) || Array.isArray(second))
    return Array.isArray(first) && Array.isArray(second) && first.length === second.length &&
      first.every((item, index) => sameWorkspaceValue(item, second[index]));
  if (!first || !second || typeof first !== "object" || typeof second !== "object") return false;
  const left = first as Record<string, unknown>;
  const right = second as Record<string, unknown>;
  const leftKeys = Object.keys(left).filter((key) => left[key] !== undefined);
  const rightKeys = Object.keys(right).filter((key) => right[key] !== undefined);
  return leftKeys.length === rightKeys.length && leftKeys.every((key) =>
    Object.prototype.hasOwnProperty.call(right, key) && sameWorkspaceValue(left[key], right[key]));
};

export const mergeWorkspace = <T extends WorkspaceContents>(
  base: T | undefined, device: T, online: T, choices?: WorkspaceChoices, now = new Date(),
): { data: T; conflicts: WorkspaceConflict[] } => {
  const conflicts: WorkspaceConflict[] = [];
  const choose = <V,>(
    section: WorkspaceConflict["section"], itemId: string, before: V | undefined, local: V, remote: V,
  ): V => {
    if (sameWorkspaceValue(local, remote)) return local;
    if (base && sameWorkspaceValue(local, before)) return remote;
    if (base && sameWorkspaceValue(remote, before)) return local;
    const id = `${section}:${itemId}`;
    const choice = choices?.get(id);
    if (choice && sameWorkspaceValue(local, choice.conflict.device) && sameWorkspaceValue(remote, choice.conflict.online))
      return choice.side === "device" ? local : remote;
    conflicts.push({ id, section, itemId, device: local, online: remote });
    return local;
  };
  const mergeRecords = <V,>(
    section: WorkspaceConflict["section"], before: V[] | undefined, local: V[], remote: V[],
    key: (value: V) => string,
  ): V[] => {
    if (sameWorkspaceValue(local, remote)) return local;
    if (base && sameWorkspaceValue(local, before)) return remote;
    if (base && sameWorkspaceValue(remote, before)) return local;
    const index = (items: V[] = []) => new Map(items.map((item) => [key(item), item]));
    const baseItems = index(before);
    const localItems = index(local);
    const remoteItems = index(remote);
    const merged: V[] = [];
    for (const id of new Set([...localItems.keys(), ...remoteItems.keys()])) {
      const value = choose(section, id, baseItems.get(id), localItems.get(id), remoteItems.get(id));
      if (value !== undefined) merged.push(value);
    }
    return merged;
  };
  const id = (value: Identified) => value.id;
  const movementEntries = (state: T) => [
    ...state.libraryMovements.map((movement) => ({ id: movement.id, movement })),
    ...state.deletedMovementIds.map((id) => ({ id, movement: undefined })),
  ];
  const savedPlans = mergeRecords("plan", base?.savedPlans, device.savedPlans, online.savedPlans, id);
  const planIds = new Set(savedPlans.map(id));
  const draftPlans = mergeRecords("draft", base && workspaceDrafts(base), workspaceDrafts(device), workspaceDrafts(online), id)
    .map((draft) => planIds.has(draft.id) ? {
      ...draft,
      id: `${draft.id}-draft-${draft.version}`,
      sourcePlanId: draft.id,
      brief: { ...draft.brief, scheduledDate: undefined, scheduledTime: undefined },
    } : draft);
  const draft = draftPlans[0];
  const draftIds = new Set(draftPlans.map(id));
  const movements = mergeRecords("movement", base && movementEntries(base),
    movementEntries(device), movementEntries(online), id);
  const libraryMovements = movements.flatMap(({ movement }) => movement ? [movement] : []);
  const movementIds = new Set(libraryMovements.map(id));
  const favourites = mergeRecords("favourite", base?.favourites, device.favourites, online.favourites, (value) => value);
  const recentlyDeleted = mergeRecords("deleted", base?.recentlyDeleted, device.recentlyDeleted, online.recentlyDeleted, id)
    .filter((item) => item.kind === "movement" ? !movementIds.has(item.movement?.id ?? "")
      : item.kind === "draft" ? !draftIds.has(item.plan?.id ?? "") : !planIds.has(item.plan?.id ?? ""));
  let schedule = mergeRecords("class", base?.schedule, device.schedule, online.schedule, id)
    .map((slot) => slot.planId && slot.status === "READY" && !planIds.has(slot.planId) && !draftIds.has(slot.planId)
      ? { ...slot, planId: undefined, status: "NEEDS PLAN" } : slot);
  // A new booking can conflict with a different ID after both devices save independently.
  // Keep the confirmed schedule in place until the proposed change has a usable time.
  const onlineBookings = new Map(online.schedule.map((slot) => [slot.id, slot]));
  for (;;) {
    const slot = schedule.find((candidate) => bookingBlocksTime(candidate) &&
      !sameBookingTime(candidate, onlineBookings.get(candidate.id)) &&
      !conflicts.some(({ id }) => id === `class:${candidate.id}`) &&
      schedule.some((other) => other.id !== candidate.id && bookingBlocksTime(other) && scheduleSlotsOverlap(candidate, other)));
    if (!slot) break;
    const original = onlineBookings.get(slot.id);
    const others = schedule.filter((other) => other.id !== slot.id && bookingBlocksTime(other));
    const occupied = others.find((other) => scheduleSlotsOverlap(slot, other))!;
    const alternative = nextTimeAfterBookingConflict(slot, others, now);
    const conflict: WorkspaceConflict = {
      id: `booking-time:${slot.id}`, section: "class", itemId: slot.id,
      device: slot, online: original, bookingTime: { occupied, alternative },
    };
    const choice = choices?.get(conflict.id);
    const confirmed = choice && sameWorkspaceValue(choice.conflict, conflict);
    if (!confirmed || (choice.side === "device" && !alternative)) conflicts.push(conflict);
    schedule = schedule.filter((other) => other.id !== slot.id);
    if (confirmed && choice.side === "device" && alternative)
      schedule = upsertScheduleSlot(schedule, { ...slot, ...alternative });
    else if (original) schedule = upsertScheduleSlot(schedule, original);
  }
  const instructorPreferences = Object.fromEntries(Object.entries(device.instructorPreferences).map(([key, local]) =>
    [key, choose("preference", key, base?.instructorPreferences[key], local, online.instructorPreferences[key] ?? local)]));
  return {
    data: {
      ...device,
      hasActiveDraft: Boolean(draft),
      draftPlans,
      plan: draft ?? savedPlans.find((plan) => plan.id === device.plan.id) ?? device.plan,
      savedPlans,
      schedule,
      libraryMovements,
      deletedMovementIds: movements.filter(({ movement }) => !movement).map(id),
      sessionHistory: mergeRecords("session", base?.sessionHistory, device.sessionHistory, online.sessionHistory,
        (session) => String(session.startedAt)).slice().sort((first, second) => second.startedAt - first.startedAt),
      recentlyDeleted,
      favourites: favourites.filter((item) => movementIds.has(item)),
      instructorPreferences,
      activeTeachingSession: choose("teaching", "current",
        base?.activeTeachingSession, device.activeTeachingSession, online.activeTeachingSession),
    },
    conflicts,
  };
};
