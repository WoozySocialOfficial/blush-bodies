import { manualMovements } from "./manualCatalogue.ts";
import { matFormChecks } from "./movementFormChecks.ts";
import type { LibraryMovement } from "./planning.ts";
import { movementDurationSeconds, positionGroup } from "./planning.ts";

const matSourceCorrections: Record<string, Partial<NonNullable<LibraryMovement["manual"]>>> = {
  "manual-cleopatra": {
    watchPoints: "Keep the ribs over the pelvis and the neck long as the arms open. Keep the shoulders relaxed and the wrists soft.",
    variations: "Extend the arms only as far as you can keep the shoulders relaxed.",
    additionalWatchPoints: undefined,
    muscles: "Rotator cuff and shoulder stabilisers",
  },
  "manual-90-90-lunge": {
    setup: "Begin in half-kneeling with the other foot planted in front and both knees near 90 degrees.",
    movement: "Press through the front foot to lift with control, then return to the half-kneeling position.",
    watchPoints: "Keep the hips square and the front knee tracking with the toes. Pad the rear knee if needed.",
  },
};

const matReviewNotes: Record<string, string> = {
  "manual-cleopatra": "The card follows the standing arm-opening sequence pictured on pages 20 and 65.",
  "manual-roll-over": "The Unit 2 overview identifies the full rollover as a specialist exercise. Select it individually in an advanced plan.",
  "manual-crab": "Page 30 shows the crossed-ankle variation. Select this specialist exercise individually in an advanced plan.",
  "manual-seal": "Page 30 shows the supported ankle hold and rounded rocking position. Select it individually in an advanced plan.",
  "manual-neck-pull": "Page 30 shows the forward curl and lowered position. The cue uses light hand support behind the head.",
  "manual-open-leg-rocker": "Page 31 shows the open-leg balance and return on the upper back. Select this specialist exercise individually in an advanced plan.",
  "manual-boomerang": "Page 31 illustrates the lifted balance and forward fold. This card cues the controlled transition between those positions.",
  "manual-jackknife": "The full lift pictured on page 38 uses the advanced classification from the unit overview.",
  "manual-high-scissors": "The card covers the supported full version on page 39. Lower-level preparations use a different setup.",
  "manual-high-bicycle": "The card covers the supported full version on page 40. Lower-level preparations use a different setup.",
  "manual-corkscrew": "The card uses a grounded leg-circle preparation based on the setup shown on page 44.",
  "manual-control-and-balance": "Page 44 shows the rollover setup and alternating long-leg reach. Select this specialist exercise individually in an advanced plan.",
  "manual-rocking": "Page 51 shows the prone ankle hold and lifted chest. Start with the supported shape before adding the small rock.",
  "manual-90-90-lunge": "The exercise starts from the half-kneeling 90/90 setup on page 72.",
  "manual-hamstring-stretch": "The seated stretch and hip hinge follow the written setup on page 76.",
  "manual-chest-opener-supine": "The cactus-arm position follows the written setup on page 77.",
  "manual-thread-the-needle": "Page 74 names this exercise. The card describes a supported rotation from hands and knees.",
  "manual-child-pose": "Page 74 names this exercise. The card describes the kneeling version with arms reaching on the mat.",
  "manual-hip-flexor-stretch": "Page 74 names this exercise. The card describes a supported half-kneeling stretch.",
  "manual-arm-opening-hold": "Page 74 names this exercise. The card describes a supine hold with both arms open and the feet grounded.",
};

const beginnerPreparations: {
  id: string;
  name: string;
  unit: string;
  page: number;
  position: string;
  sideMode: NonNullable<LibraryMovement["sideMode"]>;
  cue: string;
  formCheck: string;
}[] = [
  { id: "saw-prep", name: "Saw with Bent Knees", unit: "Spinal mobility", page: 22, position: "Seated", sideMode: "alternating",
    cue: "Sit tall with your knees bent. Turn a little, reach toward the opposite leg, then come back to centre and switch.",
    formCheck: "Keep both sitting bones grounded and make the turn small enough to stay upright." },
  { id: "spine-twist-prep", name: "Spine Twist with Bent Knees", unit: "Spinal mobility", page: 22, position: "Seated", sideMode: "alternating",
    cue: "With knees bent and feet grounded, lengthen through the spine. Rotate gently through the ribs and return before switching.",
    formCheck: "Keep the knees still and turn the ribs without pulling the shoulders back." },
  { id: "supported-c-curl", name: "Supported C-Curl", unit: "Spinal mobility", page: 22, position: "Seated", sideMode: "together",
    cue: "Hold behind your thighs with feet on the mat. Tip the pelvis back into a small C-curve, then stack back up.",
    formCheck: "Keep the feet heavy and the shoulders soft as you return to sitting." },
  { id: "side-abduction-prep", name: "Side-Lying Leg Abduction with Bent Bottom Knee", unit: "Side-lying", page: 56, position: "Side-lying", sideMode: "paired",
    cue: "Bend the lower knee for support. Lift the long top leg a little, then lower it without rolling the pelvis.",
    formCheck: "Keep the top hip above the bottom hip as the leg lifts." },
  { id: "side-kick-prep", name: "Bent-Knee Side Kick", unit: "Side-lying", page: 56, position: "Side-lying", sideMode: "paired",
    cue: "Keep both knees bent. Glide the top knee forward and back through a small range while the waist stays still.",
    formCheck: "Stop the sweep before the pelvis tips or the waist collapses." },
  { id: "side-bend-prep", name: "Bent-Knee Side Bend", unit: "Side-lying", page: 56, position: "Side-lying", sideMode: "paired",
    cue: "With the knees bent and the supporting arm steady, lift the waist a little, then return with control.",
    formCheck: "Set the shoulder over the supporting arm before lifting the waist." },
  { id: "swimming-leg-prep", name: "Swimming Prep with Single Leg Lift", unit: "Prone series", page: 45, position: "Lying on front", sideMode: "paired",
    cue: "Rest with your neck long. Reach one leg away and lift it slightly, then lower it without rocking the hips.",
    formCheck: "Keep both front hip points steady on the mat during the long-leg lift." },
  { id: "one-leg-kick-prep", name: "One Leg Kick Prep", unit: "Prone series", page: 45, position: "Lying on front", sideMode: "paired",
    cue: "Keep the head supported. Bend one knee to bring the heel toward the seat, then lengthen the leg back to the mat.",
    formCheck: "Keep the thigh supported and avoid arching the low back as the knee bends." },
  { id: "prone-chest-lift", name: "Prone Chest Lift", unit: "Prone series", page: 45, position: "Lying on front", sideMode: "together",
    cue: "Reach the crown of the head forward and lift the breastbone slightly. Lower slowly with the legs resting on the mat.",
    formCheck: "Keep the gaze low and distribute the lift through the upper back." },
  { id: "one-leg-circle-prep", name: "Bent-Knee One Leg Circle", unit: "Supine series", page: 32, position: "Lying on back", sideMode: "paired",
    cue: "Keep the other foot planted. Bring one bent knee over the hip, trace a small circle, then settle back to centre.",
    formCheck: "Keep the pelvis quiet and reduce the circle if the opposite hip lifts." },
  { id: "single-leg-extension-prep", name: "Bent-Knee Single Leg Extension", unit: "Supine series", page: 32, position: "Lying on back", sideMode: "alternating",
    cue: "Rest the head down and start with both knees bent. Lengthen one heel away along the mat, draw it back, then switch.",
    formCheck: "Shorten the reach if the ribs flare or the pelvis moves." },
  { id: "single-knee-hug", name: "Single Knee Hug", unit: "Supine series", page: 32, position: "Lying on back", sideMode: "alternating",
    cue: "Draw one bent knee in at a time while the head stays down. Return the foot to the mat before changing sides.",
    formCheck: "Guide the thigh gently without pulling the head or shoulders up." },
  { id: "teaser-prep", name: "Bent-Knee Teaser Prep", unit: "Supine series", page: 32, position: "Lying on back", sideMode: "alternating",
    cue: "With both knees bent and the upper body supported, float one foot at a time. Lower it quietly before switching.",
    formCheck: "Keep the other foot grounded and use a small lift that leaves the pelvis steady." },
  { id: "toe-tap-prep", name: "Hundred Prep with Toe Taps", unit: "Supine series", page: 32, position: "Lying on back", sideMode: "alternating",
    cue: "From a supported tabletop position, tap one foot toward the mat, return, then switch. Keep breathing evenly.",
    formCheck: "Reduce the tap range if the back arches as the foot lowers." },
];

const manualCatalogue = manualMovements.map((movement) => {
  const reviewNote = matReviewNotes[movement.id];
  const lunge = movement.id === "manual-90-90-lunge";
  return {
    ...movement,
    position: positionGroup(movement.position),
    duration: movementDurationSeconds("Mat"),
    ...(movement.id === "manual-cat-cow" ? { phases: ["Warm-up", "Main"] as LibraryMovement["phases"] } : {}),
    ...(movement.id === "manual-bird-dog" ? {
      sideMode: "paired" as const,
      cues: ["Reach the working leg and opposite arm long, then return with control. Finish this side before switching."],
    } : {}),
    ...(lunge ? {
      position: "Kneeling",
      cues: ["Start in half-kneeling with both knees near 90 degrees. Press through your front foot to lift, then lower with control."],
    } : {}),
    level: movement.manual?.classification === "restricted" ? "Advanced" : movement.level,
    formCheck: matFormChecks[movement.id],
    reviewStatus: "reviewed" as const,
    catalogueVersion: "mat-manual-v3",
    manual: movement.manual && reviewNote
      ? { ...movement.manual, ...matSourceCorrections[movement.id], notes: [reviewNote] }
      : movement.manual,
  };
});

export const additionalMovements: LibraryMovement[] = [
  ...manualCatalogue,
  ...beginnerPreparations.map(({ id, name, unit, page, position, sideMode, cue, formCheck }): LibraryMovement => ({
    id: `manual-prep-${id}`,
    name, position, sideMode, formCheck,
    equipment: "Mat",
    level: "Beginner",
    duration: movementDurationSeconds("Mat"),
    phases: ["Main"],
    cues: [cue],
    reviewStatus: "reviewed",
    catalogueVersion: "mat-manual-v3",
    manual: {
      document: "Level 3 Mat Pilates Exercise Manual",
      pages: [page],
      units: [unit],
      coverage: "reference-only",
      classification: "standard",
      levelNote: "Beginner version from the manual's progression table.",
      notes: [],
    },
  })),
];
export const retiredMovementIds = [
  "arm-circles",
  "bird-dog",
  "breath-centre",
  "bridge",
  "cat-cow",
  "chest-lift",
  "child-pose",
  "clamshell",
  "closing-breath",
  "dead-bug",
  "donkey-kick",
  "figure-four",
  "forearm-plank",
  "happy-baby",
  "heel-slides",
  "heel-toe-rocks",
  "hip-circles",
  "hundred",
  "knee-folds",
  "knee-sways",
  "mermaid-stretch",
  "mountain-breath",
  "pelvic-curl",
  "pelvic-tilt",
  "quadruped-rock-back",
  "roll-down",
  "seated-march",
  "seated-spine-stretch",
  "shoulder-rolls",
  "side-leg-lift",
  "single-leg-stretch",
  "spine-twist",
  "standing-heel-raise",
  "standing-hip-hinge",
  "standing-reach",
  "standing-side-bend",
  "supine-twist",
  "swan-prep",
  "swimming",
  "thoracic-rotation",
  "thread-the-needle",
  "toe-taps"
];
