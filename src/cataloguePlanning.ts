import {
  classTypeForEquipment, fitPhaseTiming, insertMovement, movementDurationSeconds, movementSourceId,
  phaseRemaining, phaseTotal, planLevel, reformerRoundSeconds, selectionDuration, suggestMovements, workingSide,
  type ClassPlan, type LibraryMovement, type Phase, type PlanBrief,
} from "./planning.ts";

const reviewedMovements = (library: LibraryMovement[]) =>
  library.filter((move) => move.cues.length && move.reviewStatus === "reviewed");

const fillCataloguePhase = (
  plan: ClassPlan, library: LibraryMovement[],
  target: { phase: Phase; seconds: number; round?: number },
  pick: (choices: LibraryMovement[]) => { movement: LibraryMovement; id: string },
) => {
  const { phase, round } = target;
  let seconds = target.seconds;
  while (seconds > 0) {
    const choices = suggestMovements(plan, library, phase, seconds, round).map(({ movement }) => movement);
    if (!choices.length) break;
    const { movement, id } = pick(choices);
    plan = { ...plan, movements: insertMovement(plan, movement, phase, id, "both", round) };
    seconds -= selectionDuration(movement);
  }
  return plan;
};

export const createCataloguePlan = (
  brief: PlanBrief, library: LibraryMovement[], id: string, { splitReformerMain = false } = {},
): ClassPlan => {
  let plan: ClassPlan = { id, version: 1, brief, status: "draft", sequenceMode: "auto", movements: [] };
  const classType = classTypeForEquipment(brief.equipment);
  const starterReformer = classType === "Reformer" && planLevel(plan) === "Beginner";
  const buildMainRounds = classType === "Reformer" && (starterReformer || splitReformerMain);
  const eligible = reviewedMovements(library);
  const energyOffset: Record<string, number> = {
    Flowing: 0,
    Calm: 1,
    Energising: 2,
    Strong: 2,
  };
  const week = Number(/^Week (\d+)$/.exec(brief.week)?.[1] ?? 1);
  const day = Number(/^Day (\d+)$/.exec(brief.day)?.[1] ?? 1);
  const lesson = Math.max(0, week - 1) * 5 + Math.max(0, day - 1);
  let count = 0;
  // Reserve warm-up and cool-down movements before filling the larger main phase.
  const phases: Phase[] = ["Warm-up", "Cool-down", "Main"];
  const pick = (choices: LibraryMovement[]) => {
    const offset = energyOffset[brief.energy] ?? 0;
    const energyIndex = brief.energy === "Strong" ? count * 2 + 1 : offset + count;
    const lessonOffset = Math.floor(lesson / 3 ** (count % 3)) % 3;
    return { movement: choices[(energyIndex + lessonOffset) % choices.length], id: `${id}-${++count}` };
  };
  for (const phase of phases) {
    if (buildMainRounds && phase === "Main") {
      for (const round of [1, 2])
        plan = fillCataloguePhase(plan, eligible, { phase, round, seconds: reformerRoundSeconds }, pick);
    } else {
      if (starterReformer && phase === "Warm-up") {
        // Reserve exercises that can also fill the main rounds until warm-up-only exercises are used.
        const warmUpOnly = eligible.filter((move) => move.phases?.length === 1 && move.phases[0] === phase);
        plan = fillCataloguePhase(plan, warmUpOnly, { phase, seconds: phaseRemaining(plan, phase) }, pick);
      }
      plan = fillCataloguePhase(plan, eligible, { phase, seconds: phaseRemaining(plan, phase) }, pick);
    }
    plan = { ...plan, movements: fitPhaseTiming(plan.movements, phase, classType) };
  }
  return plan;
};

export const canBuildSecondReformerRound = (plan: ClassPlan) =>
  classTypeForEquipment(plan.brief.equipment) === "Reformer" &&
  phaseTotal(plan, "Main") === reformerRoundSeconds &&
  plan.movements.every((move) => move.phase !== "Main" ||
    (!move.round && move.duration === movementDurationSeconds("Reformer")));

export const buildSecondReformerRound = (plan: ClassPlan, library: LibraryMovement[], id: string) => {
  if (!canBuildSecondReformerRound(plan)) return plan.movements;
  const firstRound = plan.movements.map((move) => move.phase === "Main" ? { ...move, round: 1 } : move);
  let count = 0;
  return fillCataloguePhase({ ...plan, movements: firstRound }, reviewedMovements(library),
    { phase: "Main", round: 2, seconds: reformerRoundSeconds },
    (choices) => ({ movement: choices[0], id: `${id}-${++count}` })).movements;
};

export const hasRepeatedReformerRounds = (plan: ClassPlan) => {
  if (classTypeForEquipment(plan.brief.equipment) !== "Reformer") return false;
  const firstRound = new Set(plan.movements.filter((move) => move.phase === "Main" && move.round === 1).map(movementSourceId));
  return plan.movements.some((move) => move.phase === "Main" && move.round === 2 && firstRound.has(movementSourceId(move)));
};

const replacementContext = (plan: ClassPlan, index: number, library: LibraryMovement[]) => {
  const current = plan.movements[index];
  if (!current) return;
  const family = movementSourceId(current);
  const side = workingSide(current);
  const paired = side === "left" || side === "right";
  const isPartner = (move: ClassPlan["movements"][number]) =>
    move.phase === current.phase && move.round === current.round && movementSourceId(move) === family &&
    workingSide(move) === (side === "left" ? "right" : "left");
  const linkedPartner = paired && current.pairId
    ? plan.movements.findIndex((move) => isPartner(move) && move.pairId === current.pairId) : -1;
  const partnerIndex = paired && linkedPartner < 0
    ? plan.movements.findIndex(isPartner) : linkedPartner;
  const replacing = (i: number) => i === index || i === partnerIndex;
  const remaining = plan.movements.filter((_, i) => !replacing(i));
  const candidates = library.filter((move) => move.id !== family &&
    move.reviewStatus === "reviewed" && move.cues.length &&
    (move.sideMode === "paired") === paired);
  const choices = suggestMovements(
    { ...plan, movements: remaining, sequenceMode: "auto" }, candidates, current.phase,
    movementDurationSeconds(classTypeForEquipment(plan.brief.equipment)) * (paired ? 2 : 1),
  ).map(({ movement }) => movement);
  return { choices, replacing, paired };
};

export const catalogueReplacementChoices = (plan: ClassPlan, index: number, library: LibraryMovement[]) =>
  replacementContext(plan, index, library)?.choices ?? [];

export const replaceCatalogueMovement = (
  plan: ClassPlan, index: number, library: LibraryMovement[], id: string, choiceId?: string,
) => {
  const context = replacementContext(plan, index, library);
  if (!context) return plan.movements;
  const { choices, replacing, paired } = context;
  const choice = choiceId ? choices.find((movement) => movement.id === choiceId) : choices[0];
  if (!choice) return plan.movements;
  return plan.movements.map((move, i) => {
    if (!replacing(i)) return move;
    const selectedSide = workingSide(move);
    const [replacement] = insertMovement({ ...plan, movements: [] }, choice, move.phase,
      `${id}-${i}`, selectedSide === "left" || selectedSide === "right" ? selectedSide : "both", move.round);
    return { ...replacement, duration: move.duration, pairId: paired ? id : undefined };
  });
};

export const isLegacyReformerPlan = (plan: ClassPlan) =>
  classTypeForEquipment(plan.brief.equipment) === "Reformer" &&
  plan.movements.some((move) => move.duration !== movementDurationSeconds("Reformer"));
