import type { ProjectBotMemory } from "@t3tools/contracts";

const CONTEXT_CHARACTER_BUDGET = 12000;

export function selectBotMemory(
  entries: ReadonlyArray<ProjectBotMemory>,
  query: string,
): ReadonlyArray<ProjectBotMemory> {
  const words = new Set(
    (
      query
        .slice(0, 8192)
        .toLocaleLowerCase()
        .match(/[\p{L}\p{N}]{3,}/gu) ?? []
    ).slice(0, 64),
  );
  const ranked = entries
    .map((entry, index) => {
      const title = entry.title.toLocaleLowerCase();
      const content = entry.content.toLocaleLowerCase();
      let score = 0;
      for (const word of words)
        score += (title.includes(word) ? 4 : 0) + (content.includes(word) ? 1 : 0);
      return { entry, score, index };
    })
    .toSorted((left, right) => right.score - left.score || left.index - right.index);
  const selected: ProjectBotMemory[] = [];
  let remaining = CONTEXT_CHARACTER_BUDGET;
  for (const { entry } of ranked) {
    const length = entry.title.length + entry.content.length + 80;
    if (length > remaining) continue;
    selected.push(entry);
    remaining -= length;
  }
  return selected;
}
