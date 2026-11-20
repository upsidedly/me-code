export const meCodeWorktreeCopy = {
  title: "Worktree backend",
  description: "Choose how Me Code creates new worktrees.",
  autoOption: "Automatic (default)",
  gitOption: "Git only",
  resetLabel: "Reset to Automatic",
  partialFailure:
    "Worktree creation stopped partway, so some files may already exist. Review or remove the partial worktree, then try again.",
  guide:
    "Worktree backend: Automatic (the default) uses Me Code's pinned, bundled Twig helper on supported systems. This build adds Me Code's creation-lock support. If the helper isn't present, Me Code uses built-in Git. Twig passes revisions and repository layouts it doesn't support to stock Git. Your private edits and ignored outputs, such as build caches, stay in the source checkout and aren't copied into the new worktree. If Twig fails after it starts, Me Code shows the error and doesn't retry, because a partial worktree may remain. To always use the existing Git and cache path, set Settings → Worktrees → Worktree backend to Git only. The backend applies to all agents.",
} as const;
