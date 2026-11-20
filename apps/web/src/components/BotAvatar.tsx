import type { ProjectBotSummary } from "@t3tools/contracts";
import { useClientSettings } from "../hooks/useSettings";
import { PikminAvatar } from "./PikminAvatar";
import { RobotAvatar, robotShapes } from "./RobotAvatar";

function projectAvatarSeed(projectId: string) {
  let seed = 2166136261;
  for (let i = 0; i < projectId.length; i++) {
    seed = Math.imul(seed ^ projectId.charCodeAt(i), 16777619);
  }
  return seed >>> 0;
}

export function BotAvatar({
  bot,
  className = "size-8",
  animated = true,
  portrait = false,
}: {
  bot: Pick<ProjectBotSummary, "projectId" | "species" | "growth"> &
    Partial<Pick<ProjectBotSummary, "phase">>;
  className?: string;
  animated?: boolean;
  portrait?: boolean;
}) {
  const style = useClientSettings((settings) => settings.botAvatarStyle);
  const imageClassName = `${className} shrink-0 object-contain`;
  if (style === "bot") {
    const seed = projectAvatarSeed(bot.projectId);
    const shape = robotShapes[seed % robotShapes.length] ?? robotShapes[0];
    const hue = (seed >>> 12) % 360;
    return (
      <RobotAvatar
        shape={shape}
        seed={seed}
        hue={hue}
        animated={animated}
        portrait={portrait}
        thinking={bot.phase === "working"}
        className={imageClassName}
      />
    );
  }
  return (
    <PikminAvatar
      species={bot.species}
      growth={bot.growth}
      animated={animated}
      className={imageClassName}
    />
  );
}
