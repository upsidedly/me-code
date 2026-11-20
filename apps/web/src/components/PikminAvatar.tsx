import type { PikminGrowth, PikminSpecies } from "@t3tools/contracts";
import { pikminAvatarPath } from "@t3tools/shared/pikminions";
import { AvatarImage } from "./AvatarImage";

export function PikminAvatar({
  species,
  growth = "reference",
  animated = true,
  className,
}: {
  species: PikminSpecies;
  growth?: PikminGrowth;
  animated?: boolean;
  className?: string;
}) {
  return (
    <AvatarImage
      stillSrc={pikminAvatarPath(species, growth, false)}
      animatedSrc={pikminAvatarPath(species, growth, true)}
      animated={animated}
      className={className}
    />
  );
}
