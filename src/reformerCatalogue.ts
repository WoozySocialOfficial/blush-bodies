import { movementDurationSeconds, positionGroup, REFORMER_KEEP_SPRINGS, type LibraryMovement, type Phase } from "./planning.ts";
import { reformerStarterFormChecks } from "./movementFormChecks.ts";
// cspell:words footbar

type ReformerExercise = {
  id: string;
  name: string;
  position: string;
  phase: Phase | Phase[];
  cue: string;
  sideMode?: LibraryMovement["sideMode"];
};

const starterExercises: ReformerExercise[] = [
  {
    id: "carriage-breathing", name: "Carriage Breathing", position: "Supine", phase: "Warm-up",
    cue: "Settle on the carriage with steady foot support. Let the ribs widen as you breathe in and soften as you breathe out.",
  },
  {
    id: "pelvic-tilts", name: "Carriage Pelvic Tilts", position: "Supine", phase: "Warm-up",
    cue: "Rock the pelvis through a small range while the carriage stays still. Finish midway between the two positions.",
  },
  {
    id: "footwork-heels", name: "Parallel Heel Footwork", position: "Supine", phase: ["Warm-up", "Main"],
    cue: "Keep both heels steady on the footbar. Follow the line of your toes with your knees and slow the carriage on its way home.",
  },
  {
    id: "footwork-toes", name: "Parallel Toe Footwork", position: "Supine", phase: ["Warm-up", "Main"],
    cue: "Press through the balls of both feet and keep both heels level as the carriage travels.",
  },
  {
    id: "footwork-v", name: "Pilates V Footwork", position: "Supine", phase: "Main",
    cue: "Choose a small turnout from the hips. Keep the knees over the toes as you press away and return.",
  },
  {
    id: "running", name: "Double Leg – Walking", position: "Supine", phase: "Main", sideMode: "alternating",
    cue: "Alternate the heels one at a time. Keep the pelvis quiet and make each change smooth.",
  },
  {
    id: "bridge", name: "Reformer Bridge", position: "Supine", phase: ["Warm-up", "Main"],
    cue: "Confirm the headrest is flat. Keep the carriage steady as you lift the hips and lower them with control.",
  },
  {
    id: "arm-press", name: "Frontal Pull Down", position: "Supine", phase: "Main",
    cue: "With the loops secure, press the arms toward your sides. Keep the ribs settled as the hands return.",
  },
  {
    id: "frog-press", name: "Frog Press in Straps", position: "Supine", phase: "Main",
    cue: "Press both feet away evenly in the loops. Bend the knees to return before the pelvis starts to tip.",
  },
  {
    id: "leg-circles", name: "Leg Circles in Straps", position: "Supine", phase: "Main",
    cue: "Draw matching circles with both feet. Choose a range that lets your pelvis stay level.",
  },
  {
    id: "seated-row", name: "Seated Strap Row", position: "Seated", phase: "Main",
    cue: "Sit tall and draw your elbows back as the straps take tension. Release slowly without leaning back.",
  },
  {
    id: "seated-biceps", name: "Seated Biceps Curl", position: "Seated", phase: "Main",
    cue: "Keep your upper arms steady as the elbows bend. Let the arms lengthen at the same pace on both sides.",
  },
  {
    id: "mermaid", name: "Mermaid", position: "Seated", phase: "Cool-down", sideMode: "paired",
    cue: "Use the footbar for support and reach up before bending to the side. Return upright as the carriage comes in.",
  },
  {
    id: "hip-flexor-stretch", name: "Hip Opener (Lunge Stretch)", position: "Standing", phase: "Cool-down", sideMode: "paired",
    cue: "Set up with the instructor's support. Keep the hips facing forward and use a small range you can return from smoothly.",
  },
  {
    id: "calf-stretch", name: "Footbar Calf Stretch", position: "Supine", phase: "Cool-down",
    cue: "Keep your forefeet supported on the bar. Lower the heels gently and bring them back to level before you release.",
  },
  {
    id: "closing-breath", name: "Reformer Closing Breath", position: "Seated", phase: "Cool-down",
    cue: "With the carriage parked, sit tall and let your breathing slow. Check that the carriage is still before stepping off.",
  },
];

const manualSetups: Record<string, [number, string, string]> = {
  "footwork-heels": [18, "GRB", "GRR"],
  "footwork-toes": [19, "GRB", "GRR"],
  running: [21, "GRB", "GRR"],
  bridge: [29, "RRY", "RBY"],
  "arm-press": [73, "R", "RY"],
  "frog-press": [85, "RBY", "GBY"],
  "leg-circles": [83, "RBY", "GBY"],
  "seated-row": [47, "B", "BY"],
  "seated-biceps": [39, "B", "BY"],
  mermaid: [157, "B", "B"],
  "hip-flexor-stretch": [160, "B", "B"],
};

const previousNames: Record<string, string> = {
  running: "Running on the Reformer",
  "arm-press": "Supine Arm Press",
  mermaid: "Reformer Mermaid",
  "hip-flexor-stretch": "Reformer Hip Flexor Stretch",
};

export const reformerMovements: LibraryMovement[] = starterExercises.map(({ id, name, position, phase, cue, sideMode }) => ({
  id: `reformer-${id}`,
  name,
  position: positionGroup(position),
  equipment: "Reformer",
  level: "Beginner",
  duration: movementDurationSeconds("Reformer"),
  phases: Array.isArray(phase) ? phase : [phase],
  cues: [cue],
  ...(previousNames[id] ? { aliases: [previousNames[id]] } : {}),
  formCheck: reformerStarterFormChecks[id],
  sideMode: sideMode ?? "together",
  reformerSetup: {
    group: phase === "Cool-down" ? 5 : /bridge|arm-press|frog-press|leg-circles|seated-/.test(id) ? 1 : 0,
    springs: /^(carriage-breathing|pelvic-tilts|closing-breath)$/.test(id) ? REFORMER_KEEP_SPRINGS : "Instructor sets",
    equipment: /arm-press|seated-/.test(id) ? ["Hands in straps"]
      : /frog-press|leg-circles/.test(id) ? ["Feet in straps"]
      : /breathing|pelvic-tilts|closing-breath/.test(id) ? [] : ["Footbar"],
    ...(/^footwork-|^(bridge|frog-press|leg-circles)$/.test(id) ? { bothLimbs: "legs" as const }
      : /^(arm-press|seated-row|seated-biceps)$/.test(id) ? { bothLimbs: "arms" as const } : {}),
  },
  reviewStatus: "reviewed",
  ...(/^footwork-|^running$/.test(id) ? { beginnerSprings: "2 red" }
    : id === "arm-press" ? { beginnerSprings: "1 blue" } : {}),
  ...(manualSetups[id] ? { reference: {
    document: "Contemporary Reformer Pilates Exercise Manual", page: manualSetups[id][0],
    springCodes: { Beginner: manualSetups[id][1], Intermediate: manualSetups[id][2] },
  } } : {}),
  catalogueVersion: "reformer-catalogue-v2",
}));
