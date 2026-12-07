import { classDurationMinutes, type ClassType } from "./planning.ts";

const localDateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export type SchedulePoint = { date: string; time: string; status?: string; classType?: ClassType };
export type BookingTime = Pick<SchedulePoint, "date" | "time">;
type ScheduleIdentity = { id: string };
type ScheduleSlot = ScheduleIdentity & { date: string; time: string };
type ScheduleAssignment = ScheduleIdentity & { status: string; planId?: string };

export type ScheduleFilter =
  | "Upcoming"
  | "Completed"
  | "Needs plan"
  | "Drafts"
  | "Cancelled";

export const scheduleSlotStartsAt = (slot: SchedulePoint) => {
  const [year, month, day] = slot.date.split("-").map(Number);
  const [hours, minutes] = slot.time.split(":").map(Number);
  return new Date(year, month - 1, day, hours, minutes, 0, 0);
};

export const isFutureScheduleSlot = (slot: SchedulePoint, now: Date) =>
  scheduleSlotStartsAt(slot).getTime() > now.getTime();

export const scheduleSlotsOverlap = (
  first: SchedulePoint,
  second: SchedulePoint,
) => {
  const firstStart = scheduleSlotStartsAt(first).getTime();
  const secondStart = scheduleSlotStartsAt(second).getTime();
  return (
    firstStart < secondStart + classDurationMinutes(second.classType) * 60_000 &&
    secondStart < firstStart + classDurationMinutes(first.classType) * 60_000
  );
};

export const bookingBlocksTime = (booking: SchedulePoint) => booking.status !== "CANCELLED";

export const sameBookingTime = (booking: SchedulePoint, other?: SchedulePoint) =>
  Boolean(other && booking.date === other.date && booking.time === other.time &&
    (booking.classType ?? "Mat") === (other.classType ?? "Mat") &&
    bookingBlocksTime(booking) === bookingBlocksTime(other));

export const rescheduleSlot = <T extends SchedulePoint>(
  slot: T,
  date: string,
  time: string,
): T => ({ ...slot, date, time });

export const isFinishedClass = (slot: { status?: string }) =>
  slot.status === "COMPLETED" || slot.status === "ENDED EARLY";

export const upsertScheduleSlot = <T extends ScheduleSlot>(
  schedule: readonly T[],
  slot: T,
): T[] =>
  [...schedule.filter((item) => item.id !== slot.id), slot].sort((first, second) =>
    `${first.date} ${first.time}`.localeCompare(`${second.date} ${second.time}`),
  );

export const removeScheduleSlot = <T extends ScheduleIdentity>(
  schedule: readonly T[],
  id: string,
): T[] => schedule.filter((slot) => slot.id !== id);

export const setScheduleStatus = <T extends ScheduleAssignment>(
  schedule: readonly T[],
  id: string,
  status: T["status"],
): T[] =>
  schedule.map((slot) => (slot.id === id ? { ...slot, status } : slot));

export const assignSchedulePlan = <T extends ScheduleAssignment>(
  schedule: readonly T[],
  id: string,
  planId: string,
): T[] =>
  schedule.map((slot) =>
    slot.id === id ? { ...slot, planId, status: "READY" } : slot,
  );

export const filterSchedule = <T extends SchedulePoint>(
  schedule: T[],
  filter: ScheduleFilter,
  now: Date,
) =>
  schedule
    .filter((slot) => {
      if (filter === "Upcoming")
        return (
          !isFinishedClass(slot) &&
          slot.status !== "CANCELLED" &&
          (slot.date >= localDateKey(now) || slot.status === "IN PROGRESS" ||
            scheduleSlotStartsAt(slot).getTime() + classDurationMinutes(slot.classType) * 60_000 > now.getTime())
        );
      if (filter === "Completed") return isFinishedClass(slot);
      if (filter === "Needs plan") return slot.status === "NEEDS PLAN";
      if (filter === "Drafts") return slot.status === "DRAFT";
      return slot.status === "CANCELLED";
    })
    .sort((first, second) =>
      `${first.date} ${first.time}`.localeCompare(`${second.date} ${second.time}`),
    );

export const timeFromMinutes = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export const scheduleTimeOptions = (date: string, now: Date) => {
  const today = localDateKey(now);
  if (date < today) return [];
  const isToday = date === today;
  const nextQuarterHour =
    Math.floor((now.getHours() * 60 + now.getMinutes()) / 15) * 15 + 15;

  return Array.from({ length: 24 * 4 }, (_, index) => index * 15)
    .filter((minutes) => !isToday || minutes >= nextQuarterHour)
    .map(timeFromMinutes);
};

export const nextAvailableClassSlot = (
  schedule: SchedulePoint[],
  now: Date,
  classType?: ClassType,
) => {
  const openingMinutes = 8 * 60;
  const latestStartMinutes = 20 * 60;
  const todayMinutes = now.getHours() * 60 + now.getMinutes();

  for (let dayOffset = 0; dayOffset <= 120; dayOffset += 1) {
    const day = new Date(now);
    day.setHours(12, 0, 0, 0);
    day.setDate(day.getDate() + dayOffset);
    const date = localDateKey(day);
    const firstStart = dayOffset === 0
      ? Math.max(
          openingMinutes,
          Math.floor(todayMinutes / 15) * 15 + 15,
        )
      : openingMinutes;
    const occupied = schedule
      .filter((slot) => slot.status !== "CANCELLED");

    for (
      let candidate = firstStart;
      candidate <= latestStartMinutes;
      candidate += 15
    ) {
      const overlaps = occupied.some((slot) =>
        scheduleSlotsOverlap({ date, time: timeFromMinutes(candidate), classType }, slot),
      );
      if (!overlaps) return { date, time: timeFromMinutes(candidate) };
    }
  }

  const fallback = new Date(now);
  fallback.setDate(fallback.getDate() + 121);
  return { date: localDateKey(fallback), time: timeFromMinutes(openingMinutes) };
};

export const nextTimeAfterBookingConflict = (
  requested: SchedulePoint, occupied: SchedulePoint[], now: Date,
): BookingTime | undefined => {
  const after = new Date(Math.max(now.getTime(), scheduleSlotStartsAt(requested).getTime()));
  if (!Number.isFinite(after.getTime())) return undefined;
  const lastBookableDate = new Date(now);
  lastBookableDate.setDate(lastBookableDate.getDate() + 120);
  const limit = localDateKey(lastBookableDate);
  const day = new Date(after);
  const blockers = occupied.filter(bookingBlocksTime);
  for (let date = localDateKey(day); date <= limit; date = localDateKey(day)) {
    const time = scheduleTimeOptions(date, after).find((time) =>
      !blockers.some((other) => scheduleSlotsOverlap({ date, time, classType: requested.classType }, other)));
    if (time) return { date, time };
    day.setDate(day.getDate() + 1);
  }
};
