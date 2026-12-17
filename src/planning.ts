// cspell:words footbar RBGY
export type Phase = "Warm-up" | "Main" | "Cool-down";
export type SequenceMode = "auto" | "manual";
export type SideSelection = "both" | "left" | "right";
export type WorkingSide = SideSelection | "alternating";
export type ClassLevel = "Beginner" | "Intermediate" | "Advanced";
export type ClassType = "Mat" | "Reformer";
export const MOVEMENT_DURATION_SECONDS = 75;
export const MAT_MAIN_TRANSITION_SECONDS = 150;
export type ReformerSetup = { group: number; springs: string; equipment: string[]; bothLimbs?: "arms" | "legs" };
const REFORMER_MOVEMENT_SECONDS = 60;
const REFORMER_SETUP_SECONDS = 30;
const REFORMER_RESET_LIMIT = 150;
export const classDurationMinutes = (type: ClassType = "Mat") => type === "Reformer" ? 50 : 45;
export type PlanBrief = {
  program: string;
  level?: ClassLevel;
  week: string;
  day: string;
  scheduledDate?: string;
  scheduledTime?: string;
  energy: string;
  equipment: string[];
};
export type PlanMovement = {
  id: string;
  sourceMovementId?: string;
  imageUri?: string;
  side?: WorkingSide;
  requiresPair?: boolean;
  pairId?: string;
  round?: number;
  kind?: "transition";
  reformerSetup?: ReformerSetup;
  title: string;
  position: string;
  duration: number;
  phase: Phase;
  cue: string;
};
export type ClassPlan = {
  id: string;
  sourcePlanId?: string;
  version: number;
  brief: PlanBrief;
  movements: PlanMovement[];
  status: "draft" | "saved";
  sequenceMode?: SequenceMode;
};
export type LibraryMovement = {
  id: string;
  name: string;
  imageUri?: string;
  position: string;
  level: string;
  reformerSetup?: ReformerSetup;
  equipment: string;
  beginnerSprings?: string;
  duration: number;
  cues: string[];
  formCheck?: string;
  phases?: Phase[];
  sideMode?: "together" | "paired" | "alternating";
  reviewStatus?: "needs-review" | "reviewed";
  reviewedBy?: string;
  reviewedAt?: number;
  catalogueVersion?: string;
  aliases?: string[];
  mainLevel?: string;
  reference?: {
    document: string;
    page: number;
    reviewNote?: string;
    springCodes?: Partial<Record<ClassLevel, string>>;
  };
  manual?: {
    document: string;
    pages: number[];
    units: string[];
    coverage: "detailed" | "reference-only";
    classification: "standard" | "restricted";
    levelNote: string;
    setup?: string;
    movement?: string;
    watchPoints?: string;
    progressions?: string;
    regressions?: string;
    variations?: string;
    additionalWatchPoints?: string;
    muscles?: string;
    purpose?: string;
    notes: string[];
  };
};

export const mergeLibraryCatalog = (
  catalog: LibraryMovement[],
  stored: LibraryMovement[],
  deletedMovementIds: string[] = [],
  retiredMovementIds: string[] = [],
) => {
  const deleted = new Set(deletedMovementIds);
  const retired = new Set(retiredMovementIds);
  // An instructor-edited sample is personal work, even when its bundled default is retired.
  const availableStored = stored.filter((movement) => !deleted.has(movement.id) &&
    (!retired.has(movement.id) || !!movement.reviewedBy));
  const existing = new Set(availableStored.map((movement) => movement.id));
  return [
    ...availableStored.map((movement) => {
      const baseline = catalog.find((item) => item.id === movement.id);
      const storedCues = (movement.cues ?? []).filter((cue) => typeof cue === "string" && cue.trim());
      const cues = storedCues.length ? storedCues : baseline?.cues ?? [];
      // Refresh bundled source data, preserving explicit instructor edits and approvals.
      if (baseline?.catalogueVersion) return movement.reviewedBy
        ? {
          ...baseline, ...movement, cues,
          reviewStatus: storedCues.length ? movement.reviewStatus ?? baseline.reviewStatus : baseline.reviewStatus,
          ...(baseline.manual ? { manual: baseline.manual } : {}),
          ...(baseline.reference ? { reference: baseline.reference } : {}),
          catalogueVersion: baseline.catalogueVersion,
        }
        : { ...baseline, ...(movement.imageUri ? { imageUri: movement.imageUri } : {}) };
      const phases = movement.phases ?? baseline?.phases;
      const sideMode = movement.sideMode ?? baseline?.sideMode;
      const reviewStatus = baseline?.reviewStatus === "reviewed"
        ? "reviewed"
        : movement.reviewStatus ?? baseline?.reviewStatus;
      return baseline ? { ...baseline, ...movement,
        ...(phases ? { phases } : {}),
        ...(sideMode ? { sideMode } : {}),
        cues,
        ...(reviewStatus ? { reviewStatus } : {}),
      } : movement;
    }),
    ...catalog.filter((movement) =>
      !deleted.has(movement.id) && !existing.has(movement.id)),
  ].map((movement) => ({ ...movement, duration: movementDurationSeconds(classTypeForEquipment(movement.equipment)) }));
};

export const syncMovementImage = (
  plan: ClassPlan,
  movementId: string,
  imageUri?: string,
): ClassPlan => ({
  ...plan,
  movements: plan.movements.map((movement) =>
    movementSourceId(movement) === movementId
      ? { ...movement, imageUri }
      : movement),
});

export const PHASES: Phase[] = ["Warm-up", "Main", "Cool-down"];
export const phaseTarget = (phase: Phase, type: ClassType = "Mat") =>
  (phase === "Main" ? classDurationMinutes(type) - 10 : 5) * 60;
export const reformerRoundSeconds = phaseTarget("Main", "Reformer") / 2;
export const reformerRounds = [1, 2] as const;
export const hasReformerRounds = (plan: ClassPlan) =>
  classTypeForEquipment(plan.brief.equipment) === "Reformer" &&
  plan.movements.some((move) => move.phase === "Main" && move.round !== undefined);
export const reformerRoundRemaining = (plan: ClassPlan, round: number) =>
  reformerRoundSeconds - plan.movements.reduce((sum, move) =>
    sum + (move.phase === "Main" && move.round === round ? move.duration : 0), 0);
export const repeatedReformerRoundMovements = (plan: ClassPlan) => {
  if (!hasReformerRounds(plan)) return [];
  const first = new Set(plan.movements.filter((move) => move.phase === "Main" && move.round === 1).map(movementSourceId));
  const repeated = new Map<string, PlanMovement>();
  for (const move of plan.movements) {
    const source = movementSourceId(move);
    if (move.phase === "Main" && move.round === 2 && first.has(source) && !repeated.has(source))
      repeated.set(source, move);
  }
  return [...repeated.values()];
};

export const phaseTotal = (plan: ClassPlan, phase: Phase) =>
  plan.movements.reduce((sum, move) => sum + (move.phase === phase ? move.duration : 0), 0);
export const phaseRemaining = (plan: ClassPlan, phase: Phase) =>
  phaseTarget(phase, classTypeForEquipment(plan.brief.equipment)) - phaseTotal(plan, phase);
export const nextPlanningPhase = (plan: ClassPlan): Phase =>
  PHASES.find((phase) => phaseRemaining(plan, phase) > 0 ||
    (phase === "Main" && hasReformerRounds(plan) &&
      reformerRounds.some((round) => reformerRoundRemaining(plan, round) !== 0))) ?? "Cool-down";
export const planLevel = (plan: ClassPlan) => {
  if (plan.brief.level) return plan.brief.level;
  const program = plan.brief.program.toLowerCase();
  if (program.includes("advanced") || program.includes("strong")) return "Advanced";
  if (program.includes("intermediate")) return "Intermediate";
  return "Beginner";
};
export const classTypeForEquipment = (equipment: string | readonly string[]): ClassType => {
  const items = typeof equipment === "string" ? movementEquipment(equipment) : equipment;
  return items.some((item) => item.trim().toLowerCase() === "reformer") ? "Reformer" : "Mat";
};
export const movementDurationSeconds = (type: ClassType) =>
  type === "Reformer" ? REFORMER_MOVEMENT_SECONDS : MOVEMENT_DURATION_SECONDS;

export const sameSequenceSection = (a: PlanMovement, b?: PlanMovement) =>
  a.phase === b?.phase && a.round === b.round;
export const bookingMatchesPlan = (
  booking: { level: string; classType?: ClassType },
  plan: ClassPlan,
) => booking.level === planLevel(plan) &&
  (booking.classType ?? "Mat") === classTypeForEquipment(plan.brief.equipment);
const legacyPositionGroup = (position: string) => {
  const normalized = position.toLowerCase();
  if (normalized.includes("standing")) return "Standing";
  if (normalized.includes("kneeling") || normalized.includes("knees")) return "Kneeling";
  if (normalized.includes("seated") || normalized.includes("sitting")) return "Seated";
  if (/side-lying|sidelying|lying on (left|right)/.test(normalized)) return "Side-lying";
  if (normalized.includes("back") || normalized.includes("supine")) return "Lying on back";
  if (normalized.includes("front") || normalized.includes("prone") || normalized.includes("plank"))
    return "Lying on front";
  return position;
};
export const positionGroup = (position: string) =>
  /hands\s*(?:&|and)\s*knees|all fours|quadruped|(?:four|4)[ -]point/i.test(position)
    ? "4-point kneeling" : /plank/i.test(position) ? "Plank" : legacyPositionGroup(position);
export const movementPositions = [
  "Standing", "Kneeling", "4-point kneeling", "Plank", "Seated", "Side-lying", "Lying on front", "Lying on back",
];
export const matPositionRank = (position: string) => {
  const rank = movementPositions.indexOf(positionGroup(position));
  return rank < 0 ? movementPositions.length : rank;
};
const positionOrder: Record<Phase, string[]> = {
  "Warm-up": ["Standing", "Kneeling", "Seated", "Side-lying", "Lying on back", "Lying on front"],
  Main: ["Standing", "Kneeling", "Side-lying", "Seated", "Lying on front", "Lying on back"],
  "Cool-down": ["Seated", "Kneeling", "Side-lying", "Lying on front", "Lying on back", "Standing"],
};
const positionRank = (position: string, phase: Phase) => {
  const rank = positionOrder[phase].indexOf(legacyPositionGroup(position));
  return rank < 0 ? positionOrder[phase].length : rank;
};
export const movementSourceId = (movement: { id: string; sourceMovementId?: string }) => {
  if (movement.sourceMovementId) return movement.sourceMovementId;
  const id = movement.id.replace(/-\d{10,}.*$/, "");
  if (["side-leg-right", "side-leg-left"].includes(id)) return "side-leg-lift";
  if (["clamshell-right", "clamshell-left"].includes(id)) return "clamshell";
  return id === "single-leg" ? "single-leg-stretch" : id;
};

export const fillMissingPlanCues = (plan: ClassPlan, library: LibraryMovement[]): ClassPlan => {
  const sources = new Map(library
    .filter((movement) => movement.reviewStatus !== "needs-review")
    .map((movement) => [movement.id, movement]));
  let changed = false;
  const movements = plan.movements.map((move) => {
    const source = sources.get(movementSourceId(move));
    if (!source) return move;
    const correctLunge = plan.sequenceMode && source.id === "manual-90-90-lunge" &&
      source.position === "Kneeling" && move.position === "Standing";
    const oldLungeCue = correctLunge && move.cue ===
      "From a stable split stance, lower both knees as far as you can control. Press through the whole front foot to rise.";
    const cue = !move.cue?.trim() || oldLungeCue ? source.cues?.find((value) => value.trim()) ?? move.cue : move.cue;
    const reformerSetup = move.reformerSetup ?? source.reformerSetup;
    if (!correctLunge && cue === move.cue && reformerSetup === move.reformerSetup) return move;
    changed = true;
    return { ...move, cue, ...(correctLunge ? { position: source.position } : {}),
      ...(reformerSetup ? { reformerSetup } : {}) };
  });
  return changed ? { ...plan, movements } : plan;
};

export const flowRank = (move: Pick<PlanMovement, "position" | "reformerSetup">) =>
  move.reformerSetup?.group ?? matPositionRank(move.position);
export const REFORMER_KEEP_SPRINGS = "Keep current springs";
const springNames: Record<string, string> = { R: "red", B: "blue", G: "green", Y: "yellow" };
export const reformerSpringLabel = (value: string) => {
  const match = /^(?:Manual )?([RBGY]+)$/.exec(value.trim());
  if (!match) return value;
  const colors = [...new Set(match[1])];
  return colors.map((color) =>
    `${[...match[1]].filter((letter) => letter === color).length} ${springNames[color]}`).join(" + ");
};

const reformerSpringKey = (springs: string) => reformerSpringLabel(springs)
  .toLowerCase().split("+").map((part) => part.trim()).sort().join("+");
export const setupKey = (move: Pick<PlanMovement, "reformerSetup">) =>
  move.reformerSetup ? [
    ...move.reformerSetup.equipment.map((item) => item.toLowerCase().trim()).sort(),
    reformerSpringKey(move.reformerSetup.springs),
  ].join("/") : "";
const isReformerSetupCard = (move: PlanMovement) => move.kind === "transition" &&
  /-reformer-(setup|reset)$/.test(move.id);
const isReformerReset = (move: PlanMovement) => move.kind === "transition" && move.id.endsWith("-reformer-reset");
export const reformerSetupChanges = (previous: PlanMovement | undefined, next: PlanMovement) =>
  Boolean(next.reformerSetup && next.reformerSetup.springs !== REFORMER_KEEP_SPRINGS &&
    !(previous?.kind && previous.id === `${next.id}-reformer-setup`) &&
    (!previous?.reformerSetup || setupKey(previous) !== setupKey(next)));

const reformerResetAllowance = (movements: PlanMovement[], phase: Phase) =>
  Math.max(REFORMER_SETUP_SECONDS, ...movements.filter((move) => move.phase === phase && isReformerReset(move))
    .map((move) => move.duration));

const timeReformerSetup = (movements: PlanMovement[], phase: Phase, resetAllowance = reformerResetAllowance(movements, phase)) => {
  const existing = movements.filter((move) => move.phase === phase && isReformerSetupCard(move));
  const untimed = movements.filter((move) => move.phase !== phase || !isReformerSetupCard(move));
  let previous: PlanMovement | undefined;
  const timed = untimed.flatMap((move): PlanMovement[] => {
    if (move.kind) return [move];
    const setup = move.reformerSetup;
    const needsSetup = move.phase === phase && previous?.reformerSetup && reformerSetupChanges(previous, move);
    previous = move;
    if (!needsSetup || !setup) return [move];
    const details = [...setup.equipment, `Springs: ${reformerSpringLabel(setup.springs)}`].join(" · ");
    const setupCard: PlanMovement = {
      id: `${move.id}-reformer-setup`, kind: "transition", title: "Reformer setup change",
      position: move.position, duration: REFORMER_SETUP_SECONDS, phase, round: move.round,
      cue: `Park the carriage and prepare for ${move.title}. ${details}.`,
    };
    return [setupCard, move];
  });
  const targetPhase = timed.filter((move) => move.phase === phase);
  for (const round of new Set(targetPhase.map((move) => move.round))) {
    const section = targetPhase.filter((move) => move.round === round);
    const goal = round ? reformerRoundSeconds : phaseTarget(phase, "Reformer");
    const time = section.reduce((total, move) => total + move.duration, 0);
    const slack = goal - time;
    if (slack <= 0 || slack > Math.min(resetAllowance, REFORMER_RESET_LIMIT) || slack % REFORMER_SETUP_SECONDS !== 0) continue;
    const last = section[section.length - 1];
    timed.splice(timed.indexOf(last) + 1, 0, {
      id: `${last.id}-reformer-reset`, kind: "transition", title: "Breathing and reset",
      position: last.position, duration: slack, phase, round,
      cue: "Take a few easy breaths and prepare for what comes next.",
    });
  }
  if (!existing.length && timed.length === movements.length) return movements;
  const same = timed.length === movements.length && timed.every((move, index) => {
    const old = movements[index];
    return old === move || (isReformerSetupCard(move) && isReformerSetupCard(old) &&
      old.id === move.id && old.position === move.position && old.round === move.round &&
      old.duration === move.duration && old.cue === move.cue);
  });
  return same ? movements : timed;
};
const sideRank = (move: PlanMovement) => workingSide(move) === "right" ? 1 : workingSide(move) === "left" ? 2 : 0;
const reformerPositions = ["Lying on back", "Side-lying", "Lying on front", "Seated", "4-point kneeling", "Kneeling", "Plank", "Standing"];
const positionWithinSetup = (move: PlanMovement) => {
  if (!move.reformerSetup) return matPositionRank(move.position);
  const rank = reformerPositions.indexOf(positionGroup(move.position));
  return rank < 0 ? reformerPositions.length : rank;
};
const reformerWarmUpRank = (move: PlanMovement) => {
  const order = ["reformer-carriage-breathing", "reformer-pelvic-tilts", "reformer-bridge"];
  const rank = order.indexOf(movementSourceId(move));
  return rank < 0 ? order.length : rank;
};
const reformerMainSetupOrder = (a: PlanMovement, b: PlanMovement) => {
  const position = positionGroup(a.position);
  if (position === "Lying on back") {
    return Number(!a.reformerSetup?.equipment.includes("Footbar")) -
      Number(!b.reformerSetup?.equipment.includes("Footbar"));
  }
  if (position === "Kneeling") {
    return reformerSpringKey(a.reformerSetup?.springs ?? "").localeCompare(reformerSpringKey(b.reformerSetup?.springs ?? "")) ||
      Number(!a.reformerSetup?.equipment.includes("Hands in straps")) -
      Number(!b.reformerSetup?.equipment.includes("Hands in straps"));
  }
  return 0;
};
export const transitionCue = (previous: PlanMovement | undefined, next: PlanMovement) => {
  if (!previous || previous.kind || next.kind) return "";
  const position = positionGroup(next.position);
  if (previous.reformerSetup && reformerSetupChanges(previous, next))
    return "Park the carriage and confirm the next spring and equipment setup.";
  if (position === positionGroup(previous.position))
    return position === "Side-lying" && workingSide(previous) === "right" && workingSide(next) === "left"
      ? "Roll over once for the left-side exercises." : "";
  return ({
    Standing: "Come up to standing with control.",
    Kneeling: "Come into kneeling and settle your balance.",
    "4-point kneeling": "Come onto all fours.",
    Plank: "Set up your support for the plank.",
    Seated: "Come to a comfortable seated position.",
    "Side-lying": "Lower onto your side and settle your alignment.",
    "Lying on front": "Roll onto your front and get comfortable.",
    "Lying on back": "Lower onto your back and settle your shoulders.",
  } as Record<string, string>)[position] ?? "";
};

export const orderMovementsByPosition = (movements: PlanMovement[]) => {
  const ordered = PHASES.flatMap((phase) => {
    const phaseMoves = movements.filter((move) => move.phase === phase && !move.kind);
    // Keep each movement family together without changing the order of unrelated families.
    const families = new Map<string, number>();
    const groups = new Map<string, number>();
    for (const move of phaseMoves) {
      const family = move.pairId ?? movementSourceId(move);
      if (!families.has(family)) families.set(family, families.size);
      const group = positionGroup(move.position);
      if (!groups.has(group)) groups.set(group, groups.size);
    }
    const reformer = phaseMoves.some((move) => move.reformerSetup);
    return [...phaseMoves].sort((a, b) =>
      (a.round ?? 0) - (b.round ?? 0) ||
      (reformer && phase === "Warm-up" ? reformerWarmUpRank(a) - reformerWarmUpRank(b) : 0) ||
      (reformer ? 0 : flowRank(a) - flowRank(b)) ||
      positionWithinSetup(a) - positionWithinSetup(b) ||
      groups.get(positionGroup(a.position))! - groups.get(positionGroup(b.position))! ||
      sideRank(a) - sideRank(b) ||
      (reformer && phase === "Main" ? reformerMainSetupOrder(a, b) : 0) ||
      setupKey(a).localeCompare(setupKey(b)) ||
      families.get(a.pairId ?? movementSourceId(a))! -
        families.get(b.pairId ?? movementSourceId(b))!,
    );
  });
  return PHASES.reduce((result, phase) => {
    if (movements.some((move) => move.phase === phase && isReformerSetupCard(move))) {
      return timeReformerSetup(result, phase, reformerResetAllowance(movements, phase));
    }
    const reservedTransitionTime = movements.reduce((seconds, move) =>
      seconds + (move.kind && move.phase === phase ? move.duration : 0), 0);
    return reservedTransitionTime > 0
      ? fitPhaseTiming(result, phase, "Mat", { reservedTransitionTime }) : result;
  }, ordered);
};

export const sequenceForTeaching = (plan: ClassPlan) => {
  if (plan.sequenceMode) return plan.movements;
  // Old checkpoints use the previous position ordering; retain their movement indices.
  return PHASES.flatMap((phase) => plan.movements
    .filter((move) => move.phase === phase)
    .sort((a, b) => positionRank(a.position, phase) - positionRank(b.position, phase) ||
      a.position.localeCompare(b.position)));
};

export const updatePlanSequence = (
  plan: ClassPlan, movements: PlanMovement[], mode: SequenceMode = plan.sequenceMode ?? "auto",
  timestamp = Date.now(),
): ClassPlan => ({
  ...plan,
  id: plan.status === "saved" ? `${plan.id}-v${plan.version + 1}-${timestamp}` : plan.id,
  ...(plan.status === "saved" ? { sourcePlanId: plan.id } : {}),
  version: plan.version + 1,
  status: "draft",
  sequenceMode: mode,
  movements: PHASES.reduce((result, phase) =>
    plan.movements.some((move) => move.phase === phase && isReformerSetupCard(move))
      ? timeReformerSetup(result, phase) : result, movements),
  brief: plan.status === "saved"
    ? { ...plan.brief, scheduledDate: undefined, scheduledTime: undefined }
    : plan.brief,
});

export const selectionDuration = (movement: LibraryMovement, side: SideSelection = "both") =>
  movementDurationSeconds(classTypeForEquipment(movement.equipment)) *
  (movement.sideMode === "paired" && side === "both" ? 2 : 1);

export const workingSide = (movement: PlanMovement): WorkingSide | undefined => {
  if (movement.side) return movement.side;
  // Legacy cards encode the working limb in the ID/title, not the supporting position.
  if (/(?:-|\s)left$/i.test(movement.title) || /-left$/.test(movement.id)) return "left";
  if (/(?:-|\s)right$/i.test(movement.title) || /-right$/.test(movement.id)) return "right";
  return undefined;
};
export const sideLabel = (movement: PlanMovement) => {
  const side = workingSide(movement);
  if (side === "both" && movement.reformerSetup) {
    return movement.reformerSetup.bothLimbs === "arms" ? "Both arms" :
      movement.reformerSetup.bothLimbs === "legs" ? "Both legs" : "";
  }
  if (movement.reformerSetup && positionGroup(movement.position) === "Side-lying") {
    if (side === "left") return "Left side working";
    if (side === "right") return "Right side working";
  }
  return side === "left" ? "Left side" : side === "right" ? "Right side" :
    side === "alternating" ? "Alternating sides" : side === "both" ? "Both sides" : "";
};

const movementAdditionInRound = (plan: ClassPlan, movement: LibraryMovement, phase: Phase, round?: number) => {
  const existing = plan.movements.filter((card) => movementSourceId(card) === movement.id);
  if (!existing.length) return { side: "both" as const, seconds: selectionDuration(movement, "left"), round };

  // A single side can be completed in its original phase at the same duration.
  const matching = existing.filter((card) => card.phase === phase && card.round === round);
  const card = matching[0];
  const side = card && workingSide(card);
  if (movement.sideMode === "paired" && matching.length === 1 && (side === "left" || side === "right"))
    return { side: side === "left" ? "right" as const : "left" as const, seconds: card.duration, partner: card, round };
  return null;
};

export const movementAddition = (
  plan: ClassPlan, movement: LibraryMovement, phase: Phase, round?: number, selection: SideSelection = "both",
) => {
  if (phase !== "Main" || (round === undefined && !hasReformerRounds(plan)))
    return movementAdditionInRound(plan, movement, phase);

  const rounds = round === undefined ? [...reformerRounds].sort((a, b) =>
    reformerRoundRemaining(plan, b) - reformerRoundRemaining(plan, a)) : [round];
  for (const number of rounds) {
    const addition = movementAdditionInRound(plan, movement, phase, number);
    if (!addition) continue;
    const seconds = addition.side === "both" ? selectionDuration(movement, selection) : addition.seconds;
    if (seconds <= reformerRoundRemaining(plan, number))
      return addition;
  }
  return null;
};

export const insertMovement = (
  plan: ClassPlan, movement: LibraryMovement, phase: Phase, id: string, selection: SideSelection = "both",
  round?: number,
) => {
  const addition = movementAddition(plan, movement, phase, round, selection);
  if (!addition) return plan.movements;
  if (addition.side !== "both") selection = addition.side;
  const sides: (WorkingSide | undefined)[] = movement.sideMode === "paired"
    ? selection === "both" ? ["right", "left"] : [selection]
    : [movement.sideMode === "alternating" ? "alternating" : "both"];
  const level = planLevel(plan);
  const referenceSpring = movement.reference?.springCodes?.[level];
  const studioSpring = level === "Beginner" ? movement.beginnerSprings : undefined;
  const setup = movement.reformerSetup;
  const defaultSpring = studioSpring ?? (referenceSpring ? `Manual ${referenceSpring}` : undefined);
  const reformerSetup = addition.partner?.reformerSetup ?? (setup && setup.springs === "Instructor sets" && defaultSpring
    ? { ...setup, springs: defaultSpring } : setup);
  const added = sides.map((side): PlanMovement => ({
    id: sides.length > 1 ? `${id}-${side}` : id,
    sourceMovementId: movement.id,
    imageUri: movement.imageUri,
    title: movement.name,
    position: movement.sideMode === "paired" && positionGroup(movement.position) === "Side-lying"
      ? side === "left" ? "Right side-lying" : "Left side-lying" : movement.position,
    duration: addition.seconds, phase, cue: movement.cues[0] ?? "", side,
    ...(reformerSetup ? { reformerSetup } : {}),
    ...(addition.round ? { round: addition.round } : {}),
    requiresPair: movement.sideMode === "paired",
    pairId: movement.sideMode === "paired" ? addition.partner?.pairId ?? id : undefined,
  }));
  const next = plan.movements.map((card) => card === addition.partner && !card.pairId
    ? { ...card, pairId: id } : card);
  const lastInPhase = next.findLastIndex((move) => move.phase === phase && move.round === addition.round);
  const nextPhase = next.findIndex((move) => PHASES.indexOf(move.phase) > PHASES.indexOf(phase) ||
    (move.phase === phase && (move.round ?? 0) > (addition.round ?? 0)));
  const index = lastInPhase >= 0 ? lastInPhase + 1 : nextPhase >= 0 ? nextPhase : next.length;
  next.splice(index, 0, ...added);
  return plan.sequenceMode === "manual" ? next : orderMovementsByPosition(next);
};

export const fitPhaseTiming = (
  movements: PlanMovement[], phase: Phase, type: ClassType = "Mat",
  options: { reservedTransitionTime?: number; allowReformerReset?: boolean } = {},
) => {
  if (type === "Reformer") return timeReformerSetup(movements, phase, options.allowReformerReset ? REFORMER_RESET_LIMIT : undefined);
  const cards = movements.filter((card) => card.phase === phase && !card.kind);
  const target = phaseTarget(phase);
  const preserveExerciseTimes = options.reservedTransitionTime !== undefined;
  const exerciseTime = cards.reduce((seconds, card) => seconds +
    (preserveExerciseTimes ? card.duration : MOVEMENT_DURATION_SECONDS), 0);
  let remaining = target - exerciseTime;
  if (!cards.length || remaining < 0) return movements;
  const transitionBudget = options.reservedTransitionTime ??
    (phase === "Main" ? MAT_MAIN_TRANSITION_SECONDS : MOVEMENT_DURATION_SECONDS - 1);
  const addTime = remaining <= transitionBudget;
  let previous = movements.slice(0, movements.indexOf(cards[0])).findLast((move) => !move.kind);
  const fitted: PlanMovement[] = [];
  for (const card of cards) {
    const cue = transitionCue(previous, card);
    if (addTime && remaining > 0 && cue) {
      const duration = Math.min(30, remaining);
      fitted.push({ id: `${card.id}-transition-in`, kind: "transition", phase, title: "Position transition",
        position: card.position, duration, cue });
      remaining -= duration;
    }
    fitted.push(preserveExerciseTimes ? card : { ...card, duration: MOVEMENT_DURATION_SECONDS });
    previous = card;
  }
  if (addTime && remaining > 0) {
    const card = cards[cards.length - 1];
    fitted.push({ id: `${card.id}-phase-reset`, kind: "transition", phase,
      title: phase === "Cool-down" ? "Closing breaths" : "Breathing and reset",
      position: card.position, duration: remaining,
      cue: phase === "Cool-down" ? "Finish with easy breaths and allow time to get up when ready." :
        "Take a few easy breaths and give the class time to prepare for what comes next." });
  }
  const first = movements.findIndex((move) => move.phase === phase);
  const result = [
    ...movements.slice(0, first), ...fitted,
    ...movements.slice(first).filter((move) => move.phase !== phase),
  ];
  return JSON.stringify(result) === JSON.stringify(movements) ? movements : result;
};

export const sequenceWarnings = (movements: PlanMovement[]) => {
  const warnings: string[] = [];
  const exercises = movements.filter((move) => !move.kind);
  if (!exercises.some((move) => !!move.reformerSetup)) {
    const seen = new Set<string>();
    let last = "";
    for (const move of exercises) {
      const group = move.reformerSetup ? `${setupKey(move)} / ${positionGroup(move.position)}` : positionGroup(move.position);
      if (group !== last && seen.has(group)) {
        warnings.push(`The class returns to ${group.toLowerCase()} after leaving that position.`);
        break;
      }
      seen.add(group);
      last = group;
    }
  }
  const sideBlocks = new Map<string, { right: string[]; left: string[]; movedLeft: boolean; broken: boolean }>();
  for (const move of exercises) {
    const side = workingSide(move);
    if (side !== "left" && side !== "right") continue;
    const key = [move.phase, move.round, positionGroup(move.position)].join("/");
    const block = sideBlocks.get(key) ?? { right: [], left: [], movedLeft: false, broken: false };
    if (side === "left") block.movedLeft = true;
    if (side === "right" && block.movedLeft) block.broken = true;
    block[side].push(movementSourceId(move));
    sideBlocks.set(key, block);
  }
  if ([...sideBlocks.values()].some((block) => block.broken ||
    (block.right.length === block.left.length && block.right.some((id, i) => id !== block.left[i]))))
    warnings.push("Within each block, teach the right-side exercises first and repeat them in the same order on the left.");
  let previousPhase = -1;
  for (const move of movements) {
    const phase = PHASES.indexOf(move.phase);
    if (phase < previousPhase) {
      warnings.push("Phases are out of order.");
      break;
    }
    previousPhase = phase;
  }
  for (const phase of PHASES) {
    const seen = new Set<string>();
    let previous = "";
    let round: number | undefined;
    for (const move of movements.filter((item) => item.phase === phase && !item.kind)) {
      if (move.round !== round) {
        seen.clear();
        previous = "";
        round = move.round;
      }
      const position = positionGroup(move.position);
      const group = position;
      if (group !== previous && seen.has(group)) {
        const repeatedClassPosition = `The class returns to ${position.toLowerCase()} after leaving that position.`;
        const index = warnings.indexOf(repeatedClassPosition);
        if (index >= 0) warnings.splice(index, 1);
        warnings.push(`${phase} returns to ${position.toLowerCase()} after a different position.`);
        break;
      }
      seen.add(group);
      previous = group;
    }
  }
  const seen = new Map<string, PlanMovement>();
  const repeated = new Set<string>();
  for (const move of movements) {
    if (move.kind) continue;
    const key = `${movementSourceId(move)}:${move.round ? `${move.phase}:${move.round}` : ""}`;
    const previous = seen.get(key);
    if (!previous) {
      seen.set(key, move);
      continue;
    }
    const previousSide = workingSide(previous);
    const side = workingSide(move);
    if (previous.phase === move.phase &&
        ((previousSide === "left" && side === "right") ||
         (previousSide === "right" && side === "left"))) {
      // A third card from the same movement is still a repeat.
      seen.set(key, { ...previous, side: "alternating" });
    } else {
      repeated.add(previous.title);
    }
  }
  for (const title of repeated) warnings.push(`${title} appears more than once in this class.`);
  return warnings;
};

export const suggestMovements = (
  plan: ClassPlan, library: LibraryMovement[], phase: Phase, timeLimit?: number, round?: number, limit = 3,
) => {
  const splitMain = phase === "Main" && hasReformerRounds(plan);
  const remaining = timeLimit ?? (splitMain
    ? Math.max(...(round === undefined ? reformerRounds : [round]).map((number) => reformerRoundRemaining(plan, number)))
    : phaseRemaining(plan, phase));
  if (remaining <= 0) return [];
  const levels = ["Beginner", "Intermediate", "Advanced"];
  const level = levels.indexOf(planLevel(plan));
  const classType = classTypeForEquipment(plan.brief.equipment);
  const cardSeconds = movementDurationSeconds(classType);
  const equipment = new Set(plan.brief.equipment.map((item) => item.toLowerCase()));
  const phaseMoves = plan.movements.filter((move) => move.phase === phase && (round === undefined || move.round === round));
  const last = phaseMoves[phaseMoves.length - 1];
  const used = new Set(plan.movements.map(movementSourceId));
  const candidates = library
    .filter((move) => !used.has(move.id) && (move.phases ?? ["Main"]).includes(phase) &&
      classTypeForEquipment(move.equipment) === classType &&
      (!move.manual || (move.reviewStatus !== "needs-review" && move.manual.classification !== "restricted")) &&
      levels.indexOf(move.level) >= 0 && levels.indexOf(move.level) <= level &&
      (phase !== "Main" || !move.mainLevel || levels.indexOf(move.mainLevel) <= level) &&
      move.equipment.split(/[,/&+]/).every((item) =>
        ["none", "bodyweight"].includes(item.trim().toLowerCase()) || equipment.has(item.trim().toLowerCase())) &&
      selectionDuration(move) <= remaining && (!splitMain || Boolean(movementAddition(plan, move, phase, round))))
    .filter((move) => plan.sequenceMode !== "manual" || !last ||
      positionGroup(move.position) === positionGroup(last.position) ||
      !phaseMoves.some((existing) => positionGroup(existing.position) === positionGroup(move.position)));
  const singles = candidates.filter((move) => move.sideMode !== "paired").length;
  const availableCards = singles + (candidates.length - singles) * 2;
  const scored = candidates
    .map((movement) => {
      const rank = positionRank(movement.position, phase);
      const samePosition = !!last && positionGroup(last.position) === positionGroup(movement.position);
      const backtrack = !!last && rank < positionRank(last.position, phase);
      const paired = movement.sideMode === "paired";
      const cards = paired ? 2 : 1;
      const remainder = Math.floor(remaining / cardSeconds) - cards;
      const completesPhase = Number.isInteger(remainder) &&
        remainder <= availableCards - cards && (remainder % 2 === 0 || singles > (paired ? 0 : 1));
      return {
        movement,
        reason: movement.reviewStatus === "needs-review" ? "Review before adding" :
          samePosition ? "Same position group" : backtrack ? "Fits an earlier position group" :
          last ? "Next position group" : "First movement",
        completesPhase,
        score: (samePosition ? 100 : backtrack ? -50 : 0) - rank -
          ((movement.phases?.length ?? 1) - 1) * 10 +
          (selectionDuration(movement) === remaining ? 20 : 0) + (completesPhase ? 1000 : 0),
      };
    })
    .sort((a, b) => b.score - a.score);
  const completable = scored.filter((item) => item.completesPhase);
  return (completable.length ? completable : scored)
    .slice(0, limit);
};

export type ReadinessReport = { errors: string[]; warnings: string[]; ready: boolean };
const timeLabel = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
const legacyPairedFamilies = new Set(["side-leg-lift", "clamshell", "donkey-kick", "figure-four", "supine-twist"]);

export const movementEquipment = (equipment: string) => equipment
  .split(/[,/&+]/).map((item) => item.trim())
  .filter((item) => item && !["none", "bodyweight"].includes(item.toLowerCase()));

export const movementCompatibility = (plan: ClassPlan, source: LibraryMovement, phase: Phase) => {
  const errors: string[] = [];
  if (source.reviewStatus === "needs-review") errors.push("instructor review is still needed.");
  if (source.phases?.length && !source.phases.includes(phase))
    errors.push(`${phase.toLowerCase()} is not an approved phase.`);
  const levels = ["Beginner", "Intermediate", "Advanced"];
  const required = phase === "Main" ? source.mainLevel ?? source.level : source.level;
  if (levels.indexOf(required) > levels.indexOf(planLevel(plan)))
    errors.push(`this version requires ${required === "Beginner" ? "a" : "an"} ${required.toLowerCase()} class.`);
  const available = new Set(plan.brief.equipment.map((item) => item.trim().toLowerCase()));
  const movementType = classTypeForEquipment(source.equipment);
  if (movementType !== classTypeForEquipment(plan.brief.equipment)) {
    errors.push(`choose a ${movementType} class to use this movement.`);
  } else {
    const missing = movementEquipment(source.equipment).filter((item) => !available.has(item.toLowerCase()));
    if (missing.length) errors.push(`add ${missing.join(" and ")} to the class equipment.`);
  }
  return errors;
};

export const inspectClassReadiness = (plan: ClassPlan, library: LibraryMovement[] = []) => {
  const issues = new Map<string, { message: string; phase?: Phase; movementId?: string; round?: number }>();
  const addIssue = (message: string, phase?: Phase, movementId?: string, round?: number) => {
    if (!issues.has(message)) issues.set(message, { message, phase, movementId, ...(round ? { round } : {}) });
  };
  const warnings = sequenceWarnings(plan.movements);
  if (classTypeForEquipment(plan.brief.equipment) === "Reformer") {
    const exercises = plan.movements.filter((move) => !move.kind);
    const unresolved = exercises.filter((move) => !move.reformerSetup?.springs.trim() ||
      /^instructor sets$/i.test(move.reformerSetup.springs.trim()));
    if (unresolved.length) warnings.push(`Set springs for ${unresolved.length} exercise cards before teaching.`);
    if (planLevel(plan) === "Beginner") {
      const starterSettings = new Map(library.filter((move) => move.beginnerSprings)
        .map((move) => [move.id, move.beginnerSprings]));
      for (const move of exercises) {
        const studioSetting = starterSettings.get(movementSourceId(move));
        if (studioSetting && /^manual /i.test(move.reformerSetup?.springs ?? "")) {
          warnings.push(`${move.title}: the studio's Beginner setting is ${studioSetting}.`);
        }
      }
    }
    let previous: PlanMovement | undefined;
    let untimed = 0;
    for (const [index, move] of plan.movements.entries()) {
      if (move.kind) continue;
      const timer = plan.movements[index - 1];
      if (previous?.reformerSetup && reformerSetupChanges(previous, move) &&
          !(timer?.kind && timer.id === `${move.id}-reformer-setup` && timer.duration === REFORMER_SETUP_SECONDS)) untimed++;
      previous = move;
    }
    if (untimed) warnings.push(`${untimed} setup changes need time in the class timer (${timeLabel(untimed * REFORMER_SETUP_SECONDS)} total).`);
    const warmUp = exercises.filter((move) => move.phase === "Warm-up");
    const firstFootwork = warmUp.findIndex((move) => move.reformerSetup?.equipment.includes("Footbar") &&
      movementSourceId(move) !== "reformer-bridge");
    if (firstFootwork >= 0 && warmUp.slice(firstFootwork + 1).some((move) => reformerWarmUpRank(move) < 3)) {
      warnings.push("Put breathing, pelvic tilts and Bridge before the warm-up footwork.");
    }
    const visited = new Set<string>();
    let lastPosition: string | undefined;
    for (const move of exercises.filter((move) => move.phase === "Main")) {
      const position = positionGroup(move.position);
      if (position === lastPosition) continue;
      if (visited.has(position)) {
        warnings.push(`Main returns to ${position.toLowerCase()} after leaving that position.`);
        break;
      }
      visited.add(position);
      lastPosition = position;
    }
    const curlIds = new Set(exercises.map(movementSourceId));
    if (curlIds.has("reformer-seated-biceps") && curlIds.has("reformer-reference-39")) {
      warnings.push("Seated Biceps Curl and Bicep Curl repeat the same arm pattern.");
    }
  }
  if (warnings.includes("Phases are out of order.")) {
    addIssue("Put warm-up, main and cool-down in that order.");
    warnings.splice(warnings.indexOf("Phases are out of order."), 1);
  }
  const splitMain = hasReformerRounds(plan);
  for (const phase of PHASES) {
    if (phase === "Main" && splitMain) continue;
    const moves = plan.movements.filter((move) => move.phase === phase);
    if (!moves.length) addIssue(`${phase} has no movements.`, phase);
    else {
      const difference = phaseRemaining(plan, phase);
      if (Number.isFinite(difference) && difference !== 0)
        addIssue(`${phase} is ${timeLabel(Math.abs(difference))} ${difference > 0 ? "short" : "over target"}.`, phase);
    }
  }
  if (splitMain) {
    for (const round of reformerRounds) {
      const difference = reformerRoundRemaining(plan, round);
      if (Number.isFinite(difference) && difference !== 0)
        addIssue(`Round ${round} is ${timeLabel(Math.abs(difference))} ${difference > 0 ? "short" : "over target"}.`,
          "Main", undefined, round);
    }
    if (plan.movements.some((move) => move.phase === "Main" && move.round !== 1 && move.round !== 2))
      addIssue("Every main movement needs a round.", "Main");
    for (const move of repeatedReformerRoundMovements(plan))
      addIssue(`${move.title} appears in both rounds. Replace it in Round 2.`, "Main", move.id, 2);
  }
  const balanced = new Map<string, { name: string; phase: Phase; left: number[]; right: number[] }>();
  const reformer = classTypeForEquipment(plan.brief.equipment) === "Reformer";
  for (const move of plan.movements) {
    const flag = (message: string) => addIssue(message, move.phase, move.id);
    if (!PHASES.includes(move.phase)) flag(`${move.title}: choose a valid phase.`);
    if (!Number.isInteger(move.duration) || move.duration <= 0)
      flag(`${move.title}: duration must be a positive number of seconds.`);
    else if (reformer && isReformerSetupCard(move)) {
      if (isReformerReset(move) ? move.duration > REFORMER_RESET_LIMIT || move.duration % REFORMER_SETUP_SECONDS !== 0
        : move.duration !== REFORMER_SETUP_SECONDS)
        flag(`${move.title}: check the Reformer transition time.`);
    } else if (reformer && move.duration !== REFORMER_MOVEMENT_SECONDS) {
      flag(`${move.title}: set Reformer movement time to 1:00.`);
    }
    if (!move.title.trim() || !move.position.trim() || !move.cue?.trim())
      flag(`${move.title || "Unnamed movement"}: complete the name, position and cue.`);
    if (move.kind) continue;
    const family = movementSourceId(move);
    const source = library.find((item) => item.id === family);
    if (source) {
      for (const message of movementCompatibility(plan, source, move.phase)) flag(`${source.name}: ${message}`);
    } else if (plan.status === "draft" && family.startsWith("reformer-")) {
      flag(`${move.title}: restore the library movement or replace it before saving.`);
    }
    const side = workingSide(move);
    if (move.requiresPair || source?.sideMode === "paired" || legacyPairedFamilies.has(family) || side === "left" || side === "right") {
      if (side === "alternating") continue;
      if (!side || side === "both") {
        flag(`${move.title}: choose the working side or alternating sides.`);
        continue;
      }
      const key = `${move.phase}:${move.round ?? ""}:${family}`;
      if (!balanced.has(key)) balanced.set(key, { name: source?.name ?? move.title, phase: move.phase, left: [], right: [] });
      balanced.get(key)![side].push(move.duration);
    }
  }
  for (const group of balanced.values()) {
    if (!group.left.length || !group.right.length) {
      addIssue(`${group.name} (${group.phase}): ${group.left.length ? "right" : "left"} side is missing.`, group.phase);
    } else if (group.left.length !== group.right.length ||
      group.left.reduce((a, b) => a + b, 0) !== group.right.reduce((a, b) => a + b, 0)) {
      addIssue(`${group.name} (${group.phase}): left and right sides need matching time and card counts.`, group.phase);
    }
  }
  const report: ReadinessReport = { errors: [...issues.keys()], warnings, ready: issues.size === 0 };
  return { report, issues: [...issues.values()] };
};

export const classReadiness = (plan: ClassPlan, library: LibraryMovement[] = []) =>
  inspectClassReadiness(plan, library).report;
