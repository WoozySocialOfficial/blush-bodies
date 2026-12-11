type MovementImage = { imageUri?: string };
type MovementImagePlan = { movements: MovementImage[] };
type DeletedMovementImage =
  | { kind: "movement"; movement: MovementImage }
  | { kind: "draft" | "plan"; plan: MovementImagePlan };

export const isOwnedMovementImageUri = (
  uri: string | undefined,
  documentDirectory: string | null,
): uri is string => {
  if (!uri || !documentDirectory) return false;
  const directory = `${documentDirectory}movement-images/`;
  if (!uri.startsWith(directory)) return false;
  // The picker and restore both create files directly in this directory.
  return /^[a-z0-9_-][a-z0-9._-]*$/i.test(uri.slice(directory.length));
};

export const referencedMovementImageUris = ({
  libraryMovements,
  currentPlan,
  draftPlans = [],
  savedPlans,
  activePlan,
  sequenceHistory = [],
  recentlyDeleted,
}: {
  libraryMovements: MovementImage[];
  currentPlan: MovementImagePlan;
  draftPlans?: MovementImagePlan[];
  savedPlans: MovementImagePlan[];
  activePlan?: MovementImagePlan;
  sequenceHistory?: MovementImagePlan[];
  recentlyDeleted: DeletedMovementImage[];
}) => {
  const references = new Set<string>();
  const addMovement = (movement: MovementImage) => {
    if (movement.imageUri) references.add(movement.imageUri);
  };
  const addPlan = (plan: MovementImagePlan | undefined) =>
    plan?.movements.forEach(addMovement);

  libraryMovements.forEach(addMovement);
  addPlan(currentPlan);
  draftPlans.forEach(addPlan);
  savedPlans.forEach(addPlan);
  addPlan(activePlan);
  sequenceHistory.forEach(addPlan);
  recentlyDeleted.forEach((item) => {
    if (item.kind === "movement") addMovement(item.movement);
    else addPlan(item.plan);
  });
  return references;
};
