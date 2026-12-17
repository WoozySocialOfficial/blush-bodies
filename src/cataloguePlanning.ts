import {
  classTypeForEquipment, fitPhaseTiming, flowRank, insertMovement, MAT_MAIN_TRANSITION_SECONDS, matPositionRank,
  movementDurationSeconds, movementSourceId,
  orderMovementsByPosition, positionGroup,
  PHASES, phaseRemaining, phaseTarget, phaseTotal, planLevel, reformerRounds, reformerRoundSeconds, repeatedReformerRoundMovements,
  selectionDuration, suggestMovements, workingSide,
  type ClassPlan, type LibraryMovement, type Phase, type PlanBrief, type PlanMovement,
} from "./planning.ts";

const reviewedMovements = (library: LibraryMovement[]) =>
  library.filter((move) => move.cues.length && move.reviewStatus === "reviewed");

const matExerciseSet = (choices: LibraryMovement[], cards: number, lesson: number) => {
  const cost = choices.map((move) => move.sideMode === "paired" ? 2 : 1);
  // Count exact-length sets without enumerating combinations in large custom libraries.
  const counts = Array.from({ length: choices.length + 1 }, () => Array<number>(cards + 1).fill(0));
  counts[choices.length][0] = 1;
  for (let i = choices.length - 1; i >= 0; i -= 1) {
    for (let remaining = 0; remaining <= cards; remaining += 1) {
      counts[i][remaining] = Math.min(1_000_000,
        counts[i + 1][remaining] + (counts[i + 1][remaining - cost[i]] ?? 0));
    }
  }
  if (!counts[0][cards]) return [];
  let index = lesson % counts[0][cards];
  return choices.filter((_, i) => {
    const withMovement = counts[i + 1][cards - cost[i]] ?? 0;
    if (index < withMovement) {
      cards -= cost[i];
      return true;
    }
    index -= withMovement;
    return false;
  });
};

const alignReformerRounds = (plan: ClassPlan) => {
  const roundLength = reformerRoundSeconds / movementDurationSeconds("Reformer");
  const main = plan.movements.filter((move) => move.phase === "Main");
  if (main.length !== roundLength * 2) return plan;
  const blocks = new Map<string, PlanMovement[]>();
  const sorted = orderMovementsByPosition(main.map((move) => ({ ...move, round: undefined })));
  for (const move of sorted) {
    const key = positionGroup(move.position);
    const block = blocks.get(key) ?? [];
    block.push(move);
    blocks.set(key, block);
  }
  const rounds: PlanMovement[][] = [[], []];
  for (const block of blocks.values()) {
    const space = roundLength - rounds[0].length;
    if (rounds[1].length || space === 0) rounds[1].push(...block);
    else if (block.length <= space) rounds[0].push(...block);
    else {
      const families = new Map<string, PlanMovement[]>();
      for (const move of block) {
        const id = move.pairId ?? movementSourceId(move);
        const family = families.get(id) ?? [];
        family.push(move);
        families.set(id, family);
      }
      const singles = [...families.values()].filter((family) => family.length === 1);
      const pairs = [...families.values()].filter((family) => family.length === 2);
      const pairsNeeded = Math.min(Math.floor(space / 2), pairs.length);
      const singlesNeeded = space - pairsNeeded * 2;
      if (singlesNeeded > singles.length) return plan;
      const first = new Set([...pairs.slice(0, pairsNeeded), ...singles.slice(0, singlesNeeded)].flat().map((move) => move.id));
      rounds[0].push(...block.filter((move) => first.has(move.id)));
      rounds[1].push(...block.filter((move) => !first.has(move.id)));
    }
  }
  const movements = rounds.flatMap((round, index) => round.map((move) => ({ ...move, round: index + 1 })));
  return { ...plan, movements: orderMovementsByPosition([
    ...plan.movements.filter((move) => move.phase === "Warm-up"), ...movements,
    ...plan.movements.filter((move) => move.phase === "Cool-down"),
  ]) };
};

const fillCataloguePhase = (
  plan: ClassPlan, library: LibraryMovement[],
  target: { phase: Phase; seconds: number; round?: number; limit?: number },
  pick: (choices: LibraryMovement[]) => { movement: LibraryMovement; id: string },
) => {
  const { phase, round, limit } = target;
  let seconds = target.seconds;
  while (seconds > 0) {
    const choices = suggestMovements(plan, library, phase, seconds, round, limit).map(({ movement }) => movement);
    if (!choices.length) break;
    const { movement, id } = pick(choices);
    plan = { ...plan, movements: insertMovement(plan, movement, phase, id, "both", round) };
    seconds -= selectionDuration(movement);
  }
  return plan;
};

const budgetReformerSetup = (plan: ClassPlan) => {
  // Leave a genuinely depleted class for the instructor to complete.
  if (PHASES.some((phase) => phaseRemaining(plan, phase) > (phase === "Main" ? 60 : 0))) return plan;
  let exercises = plan.movements;
  for (const phase of PHASES) {
    const target = phaseTarget(phase, "Reformer");
    const total = (movements: PlanMovement[]) => phaseTotal({ ...plan, movements }, phase);
    exercises = fitPhaseTiming(exercises, phase, "Reformer", { allowReformerReset: true });
    while (total(exercises) > target) {
      const section = exercises.filter((move) => move.phase === phase && !move.kind);
      const positionCounts = new Map<string, number>();
      for (const move of section) {
        const position = positionGroup(move.position);
        positionCounts.set(position, (positionCounts.get(position) ?? 0) + 1);
      }
      // Cut from fuller position blocks and keep left/right pairs together.
      const candidates = [...new Map(section.map((move) => [movementSourceId(move), move])).values()]
        .filter((move) => phase !== "Warm-up" ||
          !["reformer-carriage-breathing", "reformer-pelvic-tilts", "reformer-bridge"].includes(movementSourceId(move)))
        .sort((a, b) => positionCounts.get(positionGroup(b.position))! - positionCounts.get(positionGroup(a.position))!);
      let best: PlanMovement[] | undefined;
      let bestDistance = Infinity;
      let bestSetupChanges = Infinity;
      let bestRemovedPosition = true;
      for (const candidate of candidates) {
        const sourceId = movementSourceId(candidate);
        const without = exercises.filter((move) => move.phase !== phase || movementSourceId(move) !== sourceId);
        const timed = fitPhaseTiming(without, phase, "Reformer", { allowReformerReset: true });
        const distance = Math.abs(total(timed) - target);
        if (distance > bestDistance) continue;
        const position = positionGroup(candidate.position);
        const removedPosition = !without.some((move) =>
          move.phase === phase && !move.kind && positionGroup(move.position) === position);
        const setupChanges = timed.filter((move) => move.phase === phase && move.kind &&
          move.id.endsWith("-reformer-setup")).length;
        if (distance === bestDistance && ((removedPosition && !bestRemovedPosition) ||
            (removedPosition === bestRemovedPosition && setupChanges >= bestSetupChanges))) continue;
        best = timed;
        bestDistance = distance;
        bestSetupChanges = setupChanges;
        bestRemovedPosition = removedPosition;
      }
      if (!best) break;
      exercises = best;
    }
  }
  return { ...plan, movements: exercises };
};

export const createCataloguePlan = (
  brief: PlanBrief, library: LibraryMovement[], id: string, { splitReformerMain = false } = {},
): ClassPlan => {
  let plan: ClassPlan = { id, version: 1, brief, status: "draft", sequenceMode: "auto", movements: [] };
  const classType = classTypeForEquipment(brief.equipment);
  const beginner = planLevel(plan) === "Beginner";
  const mat = classType === "Mat";
  const buildMainRounds = classType === "Reformer" && splitReformerMain;
  const reviewed = reviewedMovements(library);
  const eligible = !mat && !buildMainRounds && reviewed.some((move) => move.id === "reformer-reference-39")
    ? reviewed.filter((move) => move.id !== "reformer-seated-biceps") : reviewed;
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
  const pickBeginnerMain = (choices: LibraryMovement[]) => {
    // Spread each lesson's picks through the whole eligible pool while keeping previews repeatable.
    const seed = Math.imul(lesson + 1, 0x9e3779b1) ^ Math.imul(count + 1, 0x85ebca6b);
    const energy = brief.energy === "Strong" ? 3 : energyOffset[brief.energy] ?? 0;
    const index = ((seed >>> 0) + energy) % choices.length;
    return { movement: choices[index], id: `${id}-${++count}` };
  };
  const reformerLimits = [7, 19, 25, 35, 40];
  let reformerCards = 0;
  let reformerGroup = 0;
  const pickReformerMain = (choices: LibraryMovement[]) => {
    const desired = reformerLimits.findIndex((limit) => reformerCards < limit);
    const groups = [...new Set(choices.map(flowRank))].sort((a, b) => a - b);
    const position = groups.findLast((group) => group >= reformerGroup && group <= desired &&
      choices.filter((move) => flowRank(move) >= group)
        .reduce((total, move) => total + selectionDuration(move) / movementDurationSeconds("Reformer"), 0) >= 40 - reformerCards)
      ?? groups.find((group) => group >= reformerGroup) ?? groups[0];
    const next = pick(choices.filter((move) => flowRank(move) === position));
    reformerCards += selectionDuration(next.movement) / movementDurationSeconds("Reformer");
    reformerGroup = position;
    return next;
  };
  for (const phase of phases) {
    if (mat) {
      const warm = plan.movements.find((move) => move.phase === "Warm-up" && !move.kind);
      const cool = plan.movements.find((move) => move.phase === "Cool-down" && !move.kind);
      const min = warm ? matPositionRank(warm.position) : 0;
      const max = cool ? matPositionRank(cool.position) : Infinity;
      const pool = eligible.filter((move) => {
        const rank = matPositionRank(move.position);
        return rank >= min && rank <= max && (beginner || !move.id.startsWith("manual-prep-"));
      });
      const cardSeconds = movementDurationSeconds("Mat");
      const transitionTime = phase === "Main" ? MAT_MAIN_TRANSITION_SECONDS : 0;
      const seconds = Math.floor((phaseRemaining(plan, phase) - transitionTime) / cardSeconds) * cardSeconds;
      const candidates = suggestMovements(plan, pool, phase, seconds, undefined, Infinity).map(({ movement }) => movement);
      const seed = lesson + 7 * (brief.energy === "Strong" ? 3 : energyOffset[brief.energy] ?? 0);
      const cards = seconds / cardSeconds;
      let exactSet: LibraryMovement[] = [];
      if (phase === "Main" && beginner) exactSet = matExerciseSet(candidates, cards, seed);
      if (phase !== "Main" && candidates.length) {
        const ranks = candidates.map((movement) => matPositionRank(movement.position));
        const rank = phase === "Warm-up" ? Math.min(...ranks) : Math.max(...ranks);
        const block = candidates.filter((movement) => matPositionRank(movement.position) === rank);
        exactSet = matExerciseSet(block.filter((movement) => movement.phases?.length === 1), cards, seed);
        if (!exactSet.length) exactSet = matExerciseSet(block, cards, seed);
      }
      if (exactSet.length) {
        for (const movement of exactSet)
          plan = { ...plan, movements: insertMovement(plan, movement, phase, `${id}-${++count}`) };
      } else plan = fillCataloguePhase(plan, pool, { phase, seconds, limit: Infinity }, (choices) => {
        if (phase === "Main") return pickBeginnerMain(choices);
        const ranks = choices.map((move) => matPositionRank(move.position));
        const rank = phase === "Warm-up" ? Math.min(...ranks) : Math.max(...ranks);
        const candidates = choices.filter((move) => matPositionRank(move.position) === rank);
        const phaseOnly = candidates.filter((move) => move.phases?.length === 1);
        return pick(phaseOnly.length ? phaseOnly : candidates);
      });
    } else if (buildMainRounds && phase === "Main") {
      for (const round of reformerRounds)
        plan = fillCataloguePhase(plan, eligible, { phase, round, seconds: reformerRoundSeconds, limit: Infinity }, pickReformerMain);
    } else {
      if (phase === "Warm-up") {
        for (const sourceId of ["reformer-carriage-breathing", "reformer-pelvic-tilts", "reformer-bridge"]) {
          const prep = eligible.find((move) => move.id === sourceId);
          if (prep && suggestMovements(plan, [prep], phase).length)
            plan = { ...plan, movements: insertMovement(plan, prep, phase, `${id}-${++count}`) };
        }
        const footwork = eligible.filter((move) => move.reformerSetup?.bothLimbs === "legs" &&
          move.reformerSetup.group === 0 && move.phases?.includes(phase));
        plan = fillCataloguePhase(plan, footwork, { phase, seconds: phaseRemaining(plan, phase) }, pick);
        const phaseOnly = eligible.filter((move) => move.phases?.length === 1 && move.phases[0] === phase);
        plan = fillCataloguePhase(plan, phaseOnly, { phase, seconds: phaseRemaining(plan, phase) }, pick);
      }
      plan = fillCataloguePhase(plan, eligible, { phase, seconds: phaseRemaining(plan, phase), limit: Infinity },
        phase === "Main" ? pickReformerMain : pick);
    }
    if (mat) plan = { ...plan, movements: fitPhaseTiming(plan.movements, phase, classType) };
  }
  return mat ? plan : buildMainRounds ? alignReformerRounds(plan) : budgetReformerSetup(plan);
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
  const { movements } = fillCataloguePhase({ ...plan, movements: firstRound }, reviewedMovements(library),
    { phase: "Main", round: 2, seconds: reformerRoundSeconds },
    (choices) => ({ movement: choices[0], id: `${id}-${++count}` }));
  const start = movements.findIndex((move) => move.round === 2);
  if (start < 0) return movements;
  const end = movements.findLastIndex((move) => move.round === 2) + 1;
  return [
    ...movements.slice(0, start),
    ...orderMovementsByPosition(movements.slice(start, end)),
    ...movements.slice(end),
  ];
};

export const hasRepeatedReformerRounds = (plan: ClassPlan) => repeatedReformerRoundMovements(plan).length > 0;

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
  plan.movements.some((move) => !move.kind && move.duration !== movementDurationSeconds("Reformer"));
