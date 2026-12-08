export type RelationshipPetMood = "sad" | "happy" | "excited" | "celebrating";

export function getRelationshipPetMood(
  monthlyDateCount: number,
  specialDateToday: boolean,
): RelationshipPetMood {
  if (specialDateToday) return "celebrating";
  if (monthlyDateCount <= 2) return "sad";
  if (monthlyDateCount <= 5) return "happy";
  return "excited";
}
