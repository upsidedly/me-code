import { expect, it } from "vite-plus/test";
import type { ProjectBotMemory } from "@t3tools/contracts";
import { selectBotMemory } from "./memoryContext.ts";
const entry = (id: string, title: string, content: string): ProjectBotMemory => ({
  id,
  title,
  content,
  revision: 1,
  createdAt: "now",
  updatedAt: "now",
});
it("prioritizes relevant whole entries within the recall budget", () => {
  const selected = selectBotMemory(
    [
      entry("other", "Unrelated", "x".repeat(5900)),
      entry("sqlite", "SQLite decisions", "Use transactional project moves. ".repeat(150)),
      entry("overflow", "Other", "y".repeat(5900)),
    ],
    "Change SQLite project moves",
  );
  expect(selected[0]?.id).toBe("sqlite");
  expect(
    selected.reduce((total, value) => total + value.title.length + value.content.length + 80, 0),
  ).toBeLessThanOrEqual(12000);
  expect(selected.every((value) => !value.content.endsWith("…"))).toBe(true);
});

it("does not load unrelated entries ahead of a matching decision", () => {
  const selected = selectBotMemory(
    [
      entry("old", "Old", "Unrelated"),
      entry("decision", "Workspace policy", "Keep generated state isolated"),
    ],
    "workspace policy",
  );
  expect(selected[0]?.id).toBe("decision");
});
