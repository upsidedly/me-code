<p align="center">
  <img src="apps/web/public/icon-192x192.png" alt="Me Code" width="96" height="96">
</p>

# Me Code

Me Code is my personal fork of [T3 Code](https://github.com/pingdotgg/t3code). I use it across a lot of small projects. I wanted each project to have an assistant that remembers where we left off and can hand work to the others without me copying context between chats.

## What I added

- **One bot per project.** Bots keep editable memory and session history. Start a fresh session when the chat gets crowded, delegate a focused fix to a worker, or retire a bot to clear it from the sidebar.
- **Cross-project handoffs.** Find bots in search or mention them in chat. When one bot hands a task to another, the sending chat keeps the request and the eventual result together.
- **Needs You.** See what’s waiting for you across chats. If an agent needs help in a browser tab, take over, finish the step, and hand back the same tab.
- **Routines.** Agents can propose scheduled work for you to review before it runs.
- **Drafts and sidebar.** Save unsent chats for later. Move idle conversations between projects, or drag one to **No project** to take it out of a bot’s sidebar group while keeping its working folder.
- **Local nightly builds.** The macOS updater pulls T3’s nightly source and rebuilds the fork locally. It keeps the previous app and a database backup for rollback.

Bots can also have little animated robot or Pikminions-style avatars, because I like them.

[ME-CODE.md](ME-CODE.md) covers running from source, bot tools, the worktree backend, and macOS signing. Most of the app is the work of Theo, Julius, and the [T3 Code contributors](https://github.com/pingdotgg/t3code/graphs/contributors).
