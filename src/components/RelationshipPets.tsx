import { useState } from "react";
import { PawPrint } from "lucide-react";
import { Button } from "@/components/ui/button";
import lunaSadSticker from "@/assets/pets/luna-sad.webp";
import lunaHappySticker from "@/assets/pets/luna-happy.webp";
import lunaExcitedSticker from "@/assets/pets/luna-excited.webp";
import simonSadSticker from "@/assets/pets/simon-sad.webp";
import simonHappySticker from "@/assets/pets/simon-happy.webp";
import simonExcitedSticker from "@/assets/pets/simon-excited.webp";
import { getRelationshipPetMood, type RelationshipPetMood } from "@/lib/relationship-pet-mood";

type RelationshipPetsProps = {
  monthlyDateCount: number;
  monthLabel: string;
  specialDateToday: boolean;
};

type PetName = "Luna" | "Simon";

const moodCopy: Record<RelationshipPetMood, string> = {
  sad: "está esperando un plan bonito juntos.",
  happy: "está feliz por sus planes juntos.",
  excited: "está emocionada por tantas aventuras.",
  celebrating: "está celebrando su día especial.",
};

function PetSticker({ pet, mood }: { pet: PetName; mood: RelationshipPetMood }) {
  const isLuna = pet === "Luna";
  const image = isLuna
    ? mood === "sad"
      ? lunaSadSticker
      : mood === "excited"
        ? lunaExcitedSticker
        : lunaHappySticker
    : mood === "sad"
      ? simonSadSticker
      : mood === "excited"
        ? simonExcitedSticker
        : simonHappySticker;
  const description =
    mood === "celebrating"
      ? `${pet} celebra su día especial`
      : pet === "Luna" && mood === "excited"
        ? "Luna feliz con su pelota de tenis"
        : pet === "Simon" && mood === "excited"
          ? "Simon muy feliz con sus planes"
          : `${pet} ${mood === "sad" ? "esperando planes" : "feliz"}`;

  return (
    <div className={`relationship-pet-art relationship-pet-${pet.toLowerCase()}`}>
      <img src={image} alt={description} />
      <svg className="relationship-pet-overlay" viewBox="0 0 1024 1024" aria-hidden="true">
        {isLuna && mood === "celebrating" && (
          <g className="pet-flower">
            <path d="M764 825c-18-35-28-67-28-97" />
            <path d="M744 794c-25-18-43-15-54-4 18 20 34 25 54 4Z" />
            <circle cx="736" cy="715" r="18" />
            <circle cx="736" cy="683" r="15" />
            <circle cx="764" cy="699" r="15" />
            <circle cx="754" cy="730" r="15" />
            <circle cx="718" cy="728" r="15" />
            <circle className="pet-flower-center" cx="738" cy="707" r="11" />
            <g className="pet-flower-celebration">
              <path
                className="pet-flower-heart"
                d="M892 297c-13-16-40-6-38 15 1 17 22 32 39 45 16-13 36-29 36-46 0-19-25-28-37-14Z"
              />
              <path
                className="pet-flower-sparkles"
                d="m254 382 7 16 16 7-16 7-7 16-7-16-16-7 16-7 7-16ZM795 414l6 13 13 6-13 6-6 13-6-13-13-6 13-6 6-13Z"
              />
            </g>
          </g>
        )}
        {!isLuna && mood === "celebrating" && (
          <g className="pet-celebration-heart">
            <path d="M738 749c-21-26-63-9-60 23 2 27 35 50 62 70 26-21 58-46 58-72 0-31-40-45-60-21Z" />
            <path
              className="pet-celebration-sparkle"
              d="m317 336 8 19 19 8-19 8-8 19-8-19-19-8 19-8 8-19ZM756 383l6 14 14 6-14 6-6 14-6-14-14-6 14-6 6-14Z"
            />
          </g>
        )}
      </svg>
    </div>
  );
}

export function RelationshipPets({
  monthlyDateCount,
  monthLabel,
  specialDateToday,
}: RelationshipPetsProps) {
  const [selectedPet, setSelectedPet] = useState<PetName>("Luna");
  const mood = getRelationshipPetMood(monthlyDateCount, specialDateToday);
  const planLabel = monthlyDateCount === 1 ? "plan" : "planes";
  const petMoodCopy =
    selectedPet === "Simon" && mood === "excited"
      ? "está emocionado por tantos planes."
      : moodCopy[mood];

  return (
    <section
      className={`relationship-pets relationship-pets-${mood}`}
      aria-label={`${selectedPet} ${petMoodCopy}`}
      aria-live="polite"
    >
      <div className="relationship-pet-tabs" role="group" aria-label="Elige una mascota">
        {(["Luna", "Simon"] as const).map((pet) => (
          <Button
            key={pet}
            type="button"
            size="sm"
            variant="ghost"
            className="relationship-pet-tab"
            aria-pressed={selectedPet === pet}
            onClick={() => setSelectedPet(pet)}
          >
            <PawPrint aria-hidden="true" />
            {pet}
          </Button>
        ))}
      </div>
      <div className="relationship-pet-selected">
        <PetSticker pet={selectedPet} mood={mood} />
        <div className="relationship-pet-copy">
          <span className="relationship-pet-mood">
            {selectedPet} {petMoodCopy}
          </span>
          <span className="relationship-pet-count">
            {monthLabel}: {monthlyDateCount} {planLabel}
          </span>
        </div>
      </div>
    </section>
  );
}
