import {
  movementDurationSeconds,
  positionGroup,
  type ClassLevel,
  type LibraryMovement,
  type Phase,
} from "./planning.ts";
import { reformerReferenceFormChecks } from "./movementFormChecks.ts";

// cspell:words footbar glutes kickaway

type ReferenceExercise = {
  page: number;
  name: string;
  cue: string;
  position?: string;
  level?: ClassLevel;
  phases?: Phase[];
  sideMode?: LibraryMovement["sideMode"];
  reviewNote?: string;
};

type ReferenceSeries = {
  name: string;
  position: string;
  level: ClassLevel;
  phase: Phase | Phase[];
  box?: boolean;
  exercises: ReferenceExercise[];
};

const referenceSeries: ReferenceSeries[] = [
  {
    name: "Footwork",
    position: "Supine",
    level: "Beginner",
    phase: ["Warm-up", "Main"],
    exercises: [
      {
        page: 20, name: "Footbar Heel Raises",
        cue: "With both forefeet on the bar, lower the heels together, then rise through both feet at the same pace.",
      },
      {
        page: 22, name: "Turned-Out Heel Footwork",
        cue: "Set both heels on the bar in a comfortable turnout. Let each knee follow its toes as you press and return.",
      },
      {
        page: 23, name: "Turned-In Toe Footwork",
        cue: "Start with the forefeet turned slightly inward. Press out smoothly toward parallel and let the knees track with the feet.",
      },
      {
        page: 24, name: "Single-Leg Heel Press with Tabletop", sideMode: "paired",
        cue: "Press through the supported heel while the other thigh stays in tabletop. Keep both sides of the pelvis level.",
      },
      {
        page: 25, name: "Single-Leg Footbar Weave", level: "Intermediate", sideMode: "paired", phases: ["Warm-up"],
        cue: "Keep the working heel supported on the footbar. As the carriage comes in, guide the free leg over the bar with enough room to clear it.",
        reviewNote: "This version combines the supported heel from the setup with the manual’s over-bar variation.",
      },
      {
        page: 26, name: "Side-Lying Parallel Footwork", position: "Side-lying", sideMode: "paired",
        cue: "Keep the hips stacked as the top foot presses the bar. Bend the working leg to bring the carriage back under control.",
      },
      {
        page: 27, name: "Side-Lying Turned-Out Footwork", position: "Side-lying", sideMode: "paired",
        cue: "Turn the top thigh out just enough to follow the foot on the bar. Keep that alignment as the leg presses and bends.",
      },
    ],
  },
  {
    name: "Bridges",
    position: "Supine",
    level: "Intermediate",
    phase: "Main",
    exercises: [
      {
        page: 30, name: "Single-Leg Reformer Bridge", sideMode: "paired",
        cue: "With the headrest down, lift through the supported heel and keep the free leg lifted. Keep the hips level as you lower.",
      },
      {
        page: 31, name: "Bridge with Carriage Press",
        cue: "Set the headrest flat before bridging. Hold the hip height as the legs send the carriage away and draw it back.",
      },
    ],
  },
  {
    name: "Seated Strap Work",
    position: "Seated",
    level: "Beginner",
    phase: "Main",
    exercises: [
      {
        page: 33, name: "Offering",
        cue: "Begin with elbows bent and palms up. Reach both handles forward together, keeping your chest tall as the elbows return.",
      },
      {
        page: 39, name: "Bicep Curl",
        cue: "Face the pulleys with legs long. Keep the upper arms lifted while the elbows bend to bring the handles toward eye level.",
      },
      {
        page: 40, name: "Shoulder Retraction",
        cue: "Reach both arms forward. Bring the shoulder blades slightly closer together with the elbows still long, then release slowly.",
      },
      {
        page: 47, name: "Long-Sit Narrow Row",
        cue: "Sit with legs long facing the pulleys. Slide both elbows back close to the ribs and resist the handles as they return.",
      },
      {
        page: 48, name: "Long-Sit Wide Row",
        cue: "Draw both elbows out and back while the torso stays tall. Keep the shoulders low as the arms reach forward again.",
      },
      {
        page: 49, name: "Long-Sit Bow and Arrow", sideMode: "paired",
        cue: "Sit tall with your chest facing the pulleys. Keep one arm reaching as the other elbow draws back, then return slowly.",
      },
      {
        page: 51, name: "Long-Sit Strap Rollback",
        cue: "Lead the rollback with a small pelvic tuck. Bring the handles toward the chest as the lower back rounds, then sit tall again.",
      },
      {
        page: 52, name: "Long-Sit Rollback with Rotation", level: "Intermediate", sideMode: "paired",
        cue: "Find the rounded rollback first. Rotate through the ribcage while the pelvis stays facing the pulleys, then return through centre.",
      },
    ],
  },
  {
    name: "Kneeling Strap Work",
    position: "Kneeling",
    level: "Intermediate",
    phase: "Main",
    exercises: [
      {
        page: 34, name: "Kneeling Chest Fly",
        cue: "Keep a small bend in both elbows. Open the arms evenly and bring the handles back together in front of the chest.",
      },
      {
        page: 35, name: "Kneeling Forward Arm Raise",
        cue: "From tall kneeling, lift both arms forward to shoulder level. Lower the handles without leaning or lifting the ribs.",
      },
      {
        page: 36, name: "Low-Kneeling Incline Press", level: "Beginner",
        cue: "Keep the hips low in the kneel as the handles press forward. Bring both elbows back with control.",
      },
      {
        page: 37, name: "Overhead Kneeling Triceps Extension",
        cue: "Keep the upper arms beside the ears as the elbows straighten. Bring the handles back to the bend without moving the torso.",
      },
      {
        page: 41, name: "Rear-Facing Windmill",
        cue: "Face the pulleys and hold your height in kneeling. Let the shoulders turn the forearms apart without swinging the trunk.",
      },
      {
        page: 42, name: "Rear-Facing Triceps Press",
        cue: "Hinge slightly forward from the hips. Keep the upper arms close to the waist as you press the handles behind you.",
      },
      {
        page: 43, name: "Big Yawn Strap Arc",
        cue: "Begin with the forearms together. Lift the elbows into a smooth overhead arc, then open the arms and return with control.",
      },
      {
        page: 44, name: "Kneeling Dumbwaiter",
        cue: "Hold palms up with elbows tucked. Turn the forearms apart from the shoulders, then return without moving the ribs.",
      },
      {
        page: 45, name: "Kneeling Cleopatra",
        cue: "Open the forearms first, then lengthen both arms sideways. Fold the elbows back in before returning the handles.",
      },
      {
        page: 59, name: "Front-Facing Bow and Arrow", sideMode: "paired",
        cue: "Keep the supporting arm long as the loaded elbow draws back. Follow the pull with a small turn through the upper back.",
      },
      {
        page: 60, name: "High-Kneeling Bow and Arrow", sideMode: "paired",
        cue: "From tall kneeling, draw the working elbow back as the chest turns. Keep pressure even through both knees during the return.",
        reviewNote: "The card uses the tall kneeling position shown in the photographs.",
      },
      {
        page: 62, name: "Side-Facing Strap Rotation", sideMode: "paired",
        cue: "Keep the hips facing sideways. Rotate the ribcage toward the bar with the hands held in front, then return slowly.",
      },
      {
        page: 63, name: "Kneeling Shoulder Internal Rotation", sideMode: "paired",
        cue: "Set up with the strap pulling the hand outward. Keep the elbow by the waist and draw the hand inward across the front of the body, then return slowly.",
        reviewNote: "This variation uses the inward rotation named in the heading. The written movement sequence repeats page 64.",
      },
      {
        page: 64, name: "Kneeling Shoulder External Rotation", sideMode: "paired",
        cue: "Set up with the strap pulling the hand inward. With the elbow by the ribs, rotate the forearm away from the body, then return slowly.",
        reviewNote: "This variation follows the outward rotation described in the movement instructions.",
      },
      {
        page: 65, name: "Draw the Sword", sideMode: "paired",
        cue: "Draw the handle diagonally up and out. Keep the shoulder down and follow the same path back as the elbow folds.",
      },
      {
        page: 66, name: "Kneeling Long-Arm Lateral Raise", sideMode: "paired",
        cue: "Lift the outside arm to the side with a soft elbow. Check that the ribcage stays centred as you lower the handle.",
      },
      {
        page: 67, name: "Kneeling Strap Side Bend", sideMode: "paired",
        cue: "Lengthen first, then bend through the side of the ribs. Return to tall kneeling without shifting the hips.",
      },
    ],
  },
  {
    name: "Footbar Presses",
    position: "Plank",
    level: "Intermediate",
    phase: "Main",
    exercises: [
      {
        page: 54, name: "Kneeling Footbar Chest Press",
        cue: "From a supported half plank, bend both elbows to bring the chest toward the bar. Press back in one piece.",
      },
      {
        page: 55, name: "Footbar Shoulder Circle",
        cue: "Send the carriage away from the shoulders first, then bend both elbows toward the bar. Keep the two motions smooth as you return.",
      },
      {
        page: 56, name: "Reverse Footbar Shoulder Circle",
        cue: "Begin with the elbow bend. Lengthen the arms and send the carriage out, then draw it back with the ribs steady.",
      },
    ],
  },
  {
    name: "Four-Point Strap Work",
    position: "Hands & knees",
    level: "Intermediate",
    phase: "Main",
    exercises: [
      {
        page: 57, name: "Carriage Kickaway", sideMode: "paired",
        cue: "Reach the lifted leg back from the hip. Keep your weight centred over the supporting hand and knee as you return.",
      },
      {
        page: 69, name: "Four-Point Single-Arm Curl", sideMode: "paired",
        cue: "Keep the support hand grounded as the working elbow folds. Let the arm lengthen without twisting the torso.",
      },
      {
        page: 70, name: "Four-Point Single-Arm Press", sideMode: "paired",
        cue: "Press the handle forward toward the bar. Keep the supporting shoulder steady and guide the handle back under control.",
      },
      {
        page: 71, name: "Four-Point Long-Arm Circle", sideMode: "paired",
        cue: "Sweep the loaded arm in a clear arc from forward to the hip. Keep the shoulder supported and the pelvis quiet.",
      },
    ],
  },
  {
    name: "Supine Arm Straps",
    position: "Supine",
    level: "Intermediate",
    phase: "Main",
    exercises: [
      {
        page: 74, name: "Hundred Prep with Chest Lift", level: "Beginner",
        cue: "Press the handles toward the hips as the chest curls up. Lower the head and return the arms together.",
      },
      {
        page: 75, name: "Hundred Prep with Single-Leg Reach", sideMode: "alternating",
        cue: "Meet the arm press with a small chest lift and reach one leg away. Return to tabletop before switching sides.",
      },
      {
        page: 76, name: "Reformer Hundred",
        cue: "Hold a steady chest lift over tabletop legs. Pulse the arms in a small range while keeping tension even through both straps.",
      },
      {
        page: 77, name: "Supine Strap Arm Circles", level: "Beginner",
        cue: "Guide both handles in even arcs within a comfortable shoulder range. Keep the ribs quiet as the arms circle.",
      },
      {
        page: 78, name: "Supine Triceps Extension", level: "Beginner",
        cue: "Let only the elbows bend and straighten. Keep the upper arms hovering in the same place beside the torso.",
      },
      {
        page: 79, name: "Supine Strap Lateral Raise", level: "Beginner",
        cue: "Open both straight arms out to the sides, then bring them back along a level path. Keep the shoulders relaxed.",
      },
      {
        page: 80, name: "Tabletop Hip Twist with Straps", sideMode: "alternating",
        cue: "Hold the handles steady over the shoulders. Allow both knees to travel to one side and bring them back together before switching.",
      },
    ],
  },
  {
    name: "Feet in Straps",
    position: "Supine",
    level: "Intermediate",
    phase: "Main",
    exercises: [
      {
        page: 82, name: "Straight-Leg Hamstring Press", level: "Beginner",
        cue: "Lie face up with both feet in the loops. Press your heels toward the footbar with long knees, keeping the pelvis steady.",
        reviewNote: "The face-up setup follows the photographs.",
      },
      {
        page: 83, name: "Inward Leg Circles in Straps",
        cue: "Lie face up with feet in the loops. Lower the legs together, sweep them out and up, then bring the heels together at the top.",
        reviewNote: "The setup follows the face-up photos. The inward sweep brings the legs together at the top.",
      },
      {
        page: 84, name: "Outward Leg Circles in Straps",
        cue: "Lie face up with feet in the loops. Open both legs at the top, sweep them down to meet and lift back through centre.",
        reviewNote: "The setup follows the face-up photos. The outward sweep starts at the top.",
      },
      {
        page: 86, name: "Stag in Straps", sideMode: "alternating",
        cue: "Lie face up with feet in the loops. Bend one knee and reach the other leg long. Bring both legs to centre before switching.",
        reviewNote: "The card follows the face-up stag position in the photographs.",
      },
      {
        page: 87, name: "Outward Backstroke in Straps",
        cue: "Lie face up with feet in the loops. Raise both legs together, then open and sweep them down. Bring the heels together with a gentle turnout.",
        reviewNote: "The face-up setup follows the photographs. This variation opens as the legs lower.",
      },
      {
        page: 88, name: "Inward Backstroke in Straps",
        cue: "Lie face up with feet in the loops. Open the legs from the lower position, sweep up and bring the heels together at the top with a gentle turnout.",
        reviewNote: "The written sequence repeats page 87. This variation reverses the path to match the inward direction named here.",
      },
    ],
  },
  {
    name: "Spine Series",
    position: "Supine",
    level: "Advanced",
    phase: "Main",
    exercises: [
      {
        page: 90, name: "Long Spine Jackknife",
        cue: "Start with the headrest flat. Roll up through the spine as the legs lift, then lower slowly with the weight supported across the shoulders.",
      },
      {
        page: 91, name: "Long Spine Roll Over",
        cue: "Start with the headrest flat. Guide the strapped legs overhead in a smooth arc, then lower the spine in stages as the legs reach away.",
      },
      {
        page: 92, name: "Short Spine Massage",
        cue: "Start with the headrest flat. Guide the legs up in the straps, roll through the spine and fold the knees. Lower the pelvis slowly before pressing away.",
      },
    ],
  },
  {
    name: "Side-Lying Leg Straps",
    position: "Side-lying",
    level: "Intermediate",
    phase: "Main",
    exercises: [
      {
        page: 94, name: "Side-Lying Strap Leg Press", level: "Beginner", sideMode: "paired",
        cue: "Press the strapped top foot away by straightening the knee and hip. Bend back in without letting the waist sink.",
      },
      {
        page: 95, name: "Side-Lying Straight-Leg Strap Sweep", level: "Beginner", sideMode: "paired",
        cue: "Sweep the long top leg a short distance forward and back. Keep both hips stacked and the strap under control.",
      },
      {
        page: 96, name: "Side-Lying Strap Clam", level: "Beginner", sideMode: "paired",
        cue: "Keep the heels together as the top knee opens. Stop the opening before the hips roll backward.",
      },
      {
        page: 97, name: "Strap Clam with Heels Lifted", sideMode: "paired",
        cue: "Lift the paired heels slightly, then open and close the top knee. Keep the heels at a steady height throughout.",
      },
      {
        page: 98, name: "Side-Lying Bent-Leg Strap Lift", sideMode: "paired",
        cue: "Lift the entire bent top leg together rather than opening only at the knee. Lower it without shifting the pelvis.",
      },
    ],
  },
  {
    name: "Four-Point Leg Straps",
    position: "Hands & knees",
    level: "Intermediate",
    phase: "Main",
    exercises: [
      {
        page: 100, name: "Four-Point Strap Kickback Press", sideMode: "paired",
        cue: "Press the strapped foot back as the working knee straightens. Let the knee return beneath the hip without rocking forward.",
      },
      {
        page: 101, name: "Four-Point Straight-Leg Strap Lift", sideMode: "paired",
        cue: "Lower the extended leg a little and sweep it back to hip height. Keep both front hip bones facing the carriage.",
      },
      {
        page: 102, name: "Four-Point Bent-Knee Side Lift", sideMode: "paired",
        cue: "Keep the working knee bent as the thigh opens to the side. Bring it back without rotating the support side.",
      },
    ],
  },
  {
    name: "Standing Platform Work",
    position: "Standing",
    level: "Intermediate",
    phase: "Main",
    exercises: [
      {
        page: 104, name: "Front-Facing Standing Split", sideMode: "paired",
        cue: "Spread the feet through a controlled carriage glide. Keep the chest tall and draw the carriage back without turning the hips.",
      },
      {
        page: 105, name: "Standing Side Split", sideMode: "paired",
        cue: "Glide the carriage to the side while both feet stay grounded. Control the return through the inner thighs.",
      },
      {
        page: 106, name: "Reformer Standing Squat", sideMode: "paired",
        cue: "Send the hips back with one foot on the platform and the other on the carriage. Rise evenly through both legs.",
      },
      {
        page: 107, name: "Reformer Skater", sideMode: "paired",
        cue: "Keep the platform leg in its squat as the carriage leg bends and straightens. Stay centred over the platform foot.",
      },
    ],
  },
  {
    name: "Carriage Core Work",
    position: "Plank",
    level: "Intermediate",
    phase: "Main",
    exercises: [
      {
        page: 109, name: "Kneeling Wheelbarrow", position: "Kneeling", level: "Beginner",
        cue: "Send the carriage away with straight arms and a long torso. Draw it back before your ribs or pelvis shift.",
      },
      {
        page: 110, name: "Kneeling Carriage Knee Stretch", position: "Kneeling", level: "Beginner",
        cue: "Keep your shoulders steady at the footbar. Draw the carriage underneath by folding at the hips and knees.",
      },
      {
        page: 111, name: "Footbar Star Prep with Two Bent Knees", sideMode: "paired",
        cue: "Set the side support with both knees bent. Glide the carriage from the supporting shoulder and keep the hips lifted.",
      },
      {
        page: 112, name: "Footbar Star Prep with Long Top Leg", sideMode: "paired",
        cue: "Ground the lower knee and reach the top leg long. Keep the same side-plank shape through the carriage glide.",
      },
      {
        page: 114, name: "Reformer Plank to Pike",
        cue: "Guide the carriage out into a long plank. Pull it back by lifting the hips, keeping pressure even through both hands.",
      },
      {
        page: 115, name: "Reformer Plank Knee Tuck",
        cue: "Draw both knees under the body without moving the shoulders. Lengthen the legs back out before the hips drop.",
      },
      {
        page: 116, name: "Full Footbar Star", level: "Advanced", sideMode: "paired",
        cue: "Set a long side support before the carriage moves. Keep the supporting shoulder steady and the hips lifted as you return.",
      },
      {
        page: 117, name: "Reformer Long Stretch",
        cue: "Move the carriage from the shoulders in one long plank. Keep the ribs over the pelvis until you return to the bar.",
      },
      {
        page: 118, name: "Reformer Flamingo", level: "Advanced", sideMode: "paired",
        cue: "Keep your hand support even as the hips fold into the carriage glide. Draw the carriage home before changing the leg position.",
      },
      {
        page: 119, name: "Reformer Flying Split", level: "Advanced", sideMode: "paired",
        cue: "Find the split with hands firmly supported. Keep the carriage travel smooth and shorten the range if the hips turn.",
      },
    ],
  },
  {
    name: "Unilateral Standing Work",
    position: "Standing",
    level: "Intermediate",
    phase: "Main",
    exercises: [
      {
        page: 121, name: "Floor-Supported Reformer Arabesque", sideMode: "paired",
        cue: "Hinge over the foot on the floor as the carriage leg lengthens behind you. Return without turning the pelvis.",
      },
      {
        page: 122, name: "Scooter in Neutral", level: "Beginner", sideMode: "paired",
        cue: "Hold the floor leg in a small squat. Bend and straighten the carriage leg without changing the supporting knee angle.",
      },
      {
        page: 123, name: "Floor-Supported Curtsy Lunge", sideMode: "paired",
        cue: "Let the floor-side knee bend as the carriage leg reaches behind. Keep the chest over the standing leg as you return.",
      },
      {
        page: 124, name: "Floor-Supported Turned-Out Scooter", sideMode: "paired",
        cue: "Hold a comfortable turnout as the carriage leg presses back. Keep the knee aligned with the foot on the floor.",
      },
      {
        page: 126, name: "Platform Reformer Arabesque", sideMode: "paired",
        cue: "Hinge over the platform foot while the carriage leg lengthens. Keep your hips square and control the carriage back to the stop.",
      },
      {
        page: 127, name: "Platform Parallel Scooter", sideMode: "paired",
        cue: "Settle into the platform leg. Keep that leg still while the other knee bends to bring the carriage in, then straightens to press away.",
      },
      {
        page: 128, name: "Platform Upright Split Squat", sideMode: "paired",
        cue: "Bend both knees as the carriage slides away. Keep the torso upright and rise smoothly as the knees straighten.",
      },
      {
        page: 129, name: "Platform Lunge with Hamstring Reach", sideMode: "paired",
        cue: "Start in a stable split stance with the front foot on the platform. Slowly straighten the front knee to send the carriage out a little, then bend it to return.",
        reviewNote: "This card uses the front-knee extension described after the split-squat setup.",
      },
      {
        page: 130, name: "Platform Curtsy Lunge", sideMode: "paired",
        cue: "Hinge over the platform hip as the carriage leg extends behind you. Bring the carriage back without letting the front knee turn in.",
      },
      {
        page: 131, name: "Platform Turned-Out Scooter", sideMode: "paired",
        cue: "Maintain the turnout on the platform as the other leg presses away. Use small, smooth carriage travel.",
      },
    ],
  },
  {
    name: "Short Box",
    position: "Seated",
    level: "Intermediate",
    phase: "Main",
    box: true,
    exercises: [
      {
        page: 133, name: "Short Box Rollback",
        cue: "With the feet secured, tilt the pelvis back and round the spine. Return to sitting before the front ribs lift.",
      },
      {
        page: 134, name: "Short Box Rollback with Rotation", sideMode: "paired",
        cue: "Hold the rollback as the chest turns to one side. Find centre again before returning to a tall seat.",
      },
      {
        page: 135, name: "Short Box Side Lift with Hand Support", sideMode: "paired",
        cue: "Use the lower hand for support and keep the anchored foot steady. Lift the ribcage from the side of the waist.",
      },
      {
        page: 136, name: "Short Box Side Lift with Bent Arms", sideMode: "paired",
        cue: "Hold the arms close to the chest as you lower to the side. Bring the torso back in one plane without turning the hips.",
      },
      {
        page: 137, name: "Short Box Side Lift with Long Arms", level: "Advanced", sideMode: "paired",
        cue: "Keep the arms long as a counterbalance. Lower slowly from the side of the waist, then rise without rolling forward.",
      },
    ],
  },
  {
    name: "Long Box Glutes",
    position: "Hands & knees",
    level: "Intermediate",
    phase: "Main",
    box: true,
    exercises: [
      {
        page: 139, name: "Long Box Strap Kickback Press", sideMode: "paired",
        cue: "From the supported box position, press the strapped foot back and let the knee unfold. Keep both hips facing the box.",
      },
      {
        page: 140, name: "Long Box Straight-Leg Strap Lift", sideMode: "paired",
        cue: "Reach the strapped leg long and let it lower a little. Lift back to hip level without tipping the pelvis.",
      },
      {
        page: 141, name: "Long Box Bent-Knee Side Lift", sideMode: "paired",
        cue: "Set up on hands and knees on the secured long box. Open the working thigh to the side with the knee bent and keep the pelvis facing down.",
        reviewNote: "The four-point long-box setup follows the photographs.",
      },
    ],
  },
  {
    name: "Long Box Teaser Series",
    position: "Seated",
    level: "Intermediate",
    phase: "Main",
    box: true,
    exercises: [
      {
        page: 143, name: "Long Box Strap Rollback",
        cue: "Roll the pelvis back into a small C shape and keep the straps evenly loaded. Sit tall with a controlled return.",
      },
      {
        page: 144, name: "Long Box Rollback with Curl",
        cue: "Bend both elbows as the spine rounds back. Lengthen the arms evenly when you return to sitting.",
      },
      {
        page: 145, name: "Long Box Full Rollback with Overhead Reach",
        cue: "Lower through the spine until the shoulders meet the box. Guide both handles overhead, then curl back up under control.",
      },
      {
        page: 146, name: "Long Box Teaser Prep with One Knee Lifted", sideMode: "paired",
        cue: "Keep one thigh held in tabletop during the curl and arm reach. Return with the other foot steady and supported.",
      },
      {
        page: 147, name: "Long Box Teaser Prep with One Leg Long", sideMode: "paired",
        cue: "Keep one leg extended as the pelvis rolls halfway back. Control the straps and hold the leg length as you rise.",
      },
      {
        page: 148, name: "Long Box Teaser Prep with Both Knees Lifted",
        cue: "Hold both knees in tabletop as you lift into the teaser shape. Keep the legs steady while the arms circle.",
      },
      {
        page: 149, name: "Long Box Full Teaser", level: "Advanced",
        cue: "Lift both long legs as the arms reach. Circle the handles and lower the torso and legs together without dropping the straps.",
      },
    ],
  },
  {
    name: "Prone Long Box",
    position: "Prone",
    level: "Intermediate",
    phase: "Main",
    box: true,
    exercises: [
      {
        page: 151, name: "Long Box Pulling Straps",
        cue: "Reach both handles back toward the hips. Keep the neck long and let the arms travel forward slowly on the return.",
      },
      {
        page: 152, name: "Long Box Pulling Straps with Chest Lift",
        cue: "Lie face down on the long box with arms reaching towards the pulleys. Lengthen the chest up as the hands pull towards the hips, then lower as the arms reach forward.",
        reviewNote: "The long-box orientation follows the pulling direction shown in the photographs.",
      },
      {
        page: 153, name: "Long Box Pulling Straps to a T",
        cue: "Open both arms sideways into a T with the upper back long. Lower the arms without dropping the chest suddenly.",
      },
      {
        page: 154, name: "Long Box Triceps Press",
        cue: "Hold the upper arms alongside the torso. Extend both elbows behind you and bend them again without swinging the shoulders.",
      },
      {
        page: 155, name: "Long Box Swimming", sideMode: "alternating",
        cue: "Reach opposite arm and leg away from the box, then swap. Keep the movement small enough to hold a steady torso.",
      },
    ],
  },
  {
    name: "Reformer Stretching",
    position: "Seated",
    level: "Intermediate",
    phase: "Cool-down",
    exercises: [
      {
        page: 158, name: "Reformer Mermaid with Rotation", sideMode: "paired",
        cue: "Lengthen sideways before letting the chest turn toward the footbar. Return through the side bend and sit tall.",
      },
      {
        page: 159, name: "Reformer Mermaid with Chest Lift", sideMode: "paired",
        cue: "Let the breastbone move forward as the carriage glides. Draw the ribs back as the carriage returns.",
      },
      {
        page: 161, name: "Reformer Hamstring Glide", position: "Standing", sideMode: "paired",
        cue: "Use the bar for steady support as the front leg straightens. Let the carriage come in as the knee bends again.",
      },
      {
        page: 162, name: "Reformer Quadriceps Stretch with Same-Side Reach", position: "Standing", sideMode: "paired",
        cue: "Keep one hand on the bar. Use the hand on the same side as the back leg to reach toward that foot, keeping the rotation small.",
      },
      {
        page: 163, name: "Reformer Quadriceps Stretch with Cross-Body Reach", position: "Standing", sideMode: "paired",
        cue: "Keep one hand anchored on the bar. Reach across toward the back foot and turn through the ribcage while keeping the hips steady.",
      },
    ],
  },
];

const setupBySeries: Record<string, [number, string[]]> = {
  Footwork: [0, ["Footbar"]], Bridges: [0, ["Footbar"]],
  "Seated Strap Work": [1, ["Straps"]], "Supine Arm Straps": [1, ["Straps"]],
  "Feet in Straps": [1, ["Straps"]], "Spine Series": [1, ["Straps"]],
  "Side-Lying Leg Straps": [1, ["Straps"]],
  "Short Box": [2, ["Short box", "Foot strap"]],
  "Long Box Glutes": [2, ["Long box", "Straps"]],
  "Long Box Teaser Series": [2, ["Long box", "Straps"]],
  "Prone Long Box": [2, ["Long box", "Straps"]],
  "Kneeling Strap Work": [3, ["Straps"]],
  "Footbar Presses": [3, ["Footbar"]],
  "Four-Point Strap Work": [3, ["Straps"]],
  "Four-Point Leg Straps": [3, ["Straps"]],
  "Carriage Core Work": [3, ["Footbar"]],
  "Standing Platform Work": [4, ["Platform"]],
  "Unilateral Standing Work": [4, ["Footbar"]],
  "Reformer Stretching": [5, ["Footbar"]],
};

// The reference manual gives machine-specific codes for Beginner and Intermediate only.
const springCodeGroups: [string, string | undefined, number[]][] = [
  ["GRB", "GRR", [20, 22, 23]],
  ["RBY", "RRY", [24, 25, 26, 27]],
  ["RRY", "RBY", [30]],
  ["RR", "RB", [31]],
  ["B", "BY", [33, 34, 35, 36, 37, 39, 40, 41, 42, 43, 44, 45, 47, 48, 49, 51, 52, 54, 55, 56, 62,
    100, 101, 102, 139, 140, 141, 143, 144, 145, 146, 147, 148, 149, 151, 152, 153, 154, 155]],
  ["R", "RY", [57, 74, 75, 76, 77, 78, 79, 80]],
  ["Y/B", undefined, [59, 60]],
  ["Y", "B", [63, 64, 65, 66, 67, 69, 70, 71]],
  ["RBY", "GBY", [82, 83, 84, 86, 87, 88]],
  ["RBY", "RB", [90, 91, 92]],
  ["B", "Y", [94, 95, 96, 97, 98, 105, 106, 107, 109, 111, 112, 114, 115, 116, 121, 122, 123, 124, 126,
    127, 128, 129, 130, 131]],
  ["RB", "RY", [104]],
  ["RY", "R", [110, 117, 118, 119]],
  ["RBY", "RBY", [133, 134, 135, 136, 137]],
  ["B", "B", [158, 159, 161, 162, 163]],
];
const springCodesByPage = new Map(springCodeGroups.flatMap(([Beginner, Intermediate, pages]) =>
  pages.map((page) => [page, { Beginner, ...(Intermediate ? { Intermediate } : {}) }] as const)));

export const reformerReferenceMovements: LibraryMovement[] = referenceSeries.flatMap(
  ({ name, position, level, phase, box, exercises }) => exercises.map((exercise) => ({
    id: `reformer-reference-${exercise.page}`,
    name: exercise.name,
    position: positionGroup(exercise.position ?? position),
    level: exercise.level ?? level,
    equipment: box ? "Reformer, Reformer Box" : "Reformer",
    duration: movementDurationSeconds("Reformer"),
    phases: exercise.phases ?? (Array.isArray(phase) ? phase : [phase]),
    cues: [exercise.cue],
    formCheck: reformerReferenceFormChecks[exercise.page],
    sideMode: exercise.sideMode ?? "together",
    reformerSetup: {
      group: setupBySeries[name][0],
      equipment: name === "Feet in Straps" || name === "Side-Lying Leg Straps" ? ["Feet in straps"]
        : name === "Supine Arm Straps" || name === "Seated Strap Work" || name === "Kneeling Strap Work" ? ["Hands in straps"]
        : setupBySeries[name][1],
      springs: "Instructor sets",
      ...(!exercise.sideMode && ["Footwork", "Bridges", "Feet in Straps"].includes(name)
        ? { bothLimbs: "legs" as const }
        : !exercise.sideMode && ["Supine Arm Straps", "Seated Strap Work"].includes(name)
          ? { bothLimbs: "arms" as const } : {}),
    },
    ...(name === "Supine Arm Straps" ? { beginnerSprings: "1 blue" }
      : name === "Footwork" && !exercise.sideMode ? { beginnerSprings: "2 red" } : {}),
    reviewStatus: "reviewed",
    catalogueVersion: "reformer-catalogue-v2",
    aliases: [name],
    reference: {
      document: "Contemporary Reformer Pilates Exercise Manual",
      page: exercise.page,
      reviewNote: exercise.reviewNote,
      springCodes: springCodesByPage.get(exercise.page),
    },
  })),
);
