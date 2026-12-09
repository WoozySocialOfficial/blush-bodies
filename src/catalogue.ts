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

export const additionalMovements = manualMovements.map((movement) => {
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
