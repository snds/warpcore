# Tasks

A task is work an agent does in a repo for you: it plans, asks when it needs to, and proposes
changes. Nothing lands until you approve it.

## Make one

**New task** in the top bar on Tasks (on a phone, the create button), in quick create, in a chat's
Tasks tab, or **New task from this one** on a task that stopped or failed.

| Field | What it's for |
|---|---|
| Task | What it should do. The first line becomes its title. |
| Chat | Where its plan, questions and changes live. **New chat** makes one named after the task. |
| Repo | Pick one from the list: the chat's project's, recent ones, and in the desktop app every GitHub repo on this computer. Not there? Paste its `https` address, or type `owner/name`. **No repo** starts in an empty folder. |
| Branch | The branch to start from. It fills in with the repo. |
| Alias | Which model route it runs on. Tasks never use a provider that may train on prompts. |
| Budget cap | $0 to $10. It stops when it reaches the cap. It starts at your per-task cap (Spend). |
| Review | Always on: you check the plan first, and the changes before anything lands. |
| Plan | Only from New task from this one: the earlier plan, sent as it was. **Clear** lets it plan afresh. |

**New repo**, in the same list, makes one on GitHub with the sign-in this computer already has: a name, the
account if you have more than one, and private unless you say public. It starts with a README. Only the
desktop app can, once it's signed in to GitHub (Settings, Connectors).

Press **Plan** (Ctrl or ⌘ + Enter). Closing the form any other way than **Cancel** keeps what you
typed until you plan a task or reload the page.

## Check the plan

A new task waits on its plan, however long. Change a step, **Add step** (30 at most), or remove one (a
plan needs one). Enter moves to the next step. **Start** (Ctrl or ⌘ + Enter) saves your changes and
starts it. **Cancel task** ends it before anything runs; New task from this one can plan it again.

## Where it runs

On a server, each task gets its own small virtual machine. On one computer, with no server, your own
agent does the work: Claude Code, ChatGPT or OpenRouter, whichever comes first in your order (Settings,
Providers). A plan pays for its own. OpenRouter costs money, up to the task's budget cap, and only works
when no plan comes before it.

| On one computer | |
|---|---|
| You need | Git, and one of: Claude Code 2.1.345 or later, ChatGPT, or OpenRouter's paid plan. The first time ChatGPT or OpenRouter works in a repo, Warpcore may download OpenAI's Codex. |
| It works in | A new copy of the repo, from GitHub or from the copy on your computer. Your own folder is never touched. Commits you haven't pushed may not be in it. |
| It can't | Read or change your other files, or reach any site but npm's. This is the agent's own sandbox, which holds less firmly than a virtual machine. |
| Commands | On a Mac, and on Linux with `bubblewrap` and `socat`. On Windows, Claude Code can only read and edit files, so it can't run tests, and ChatGPT and OpenRouter can't work in a repo yet. |
| Approve | Always opens a pull request, with the GitHub sign-in this computer already has. |
| Keep Warpcore open | Quitting ends a running task, and its work is lost. |

## Questions

When it needs a yes or no, it asks inside the task. **Deny** is the safe answer and takes focus; **Allow
once** says yes this time; **Always for <project>** says yes for the rest of that project. Keys: N, Y, 3.
An open question takes a written **Reply**. A question nobody answers is denied when its time runs out.

## Review

When it's done, **Review diff** opens its changes: the files, then each file's diff. The main button
says what approving does: **Push to <branch>**, **Open pull request**, or **Approve**. **Reject** asks
first; the task ends and nothing lands. **Patch** downloads the changes to apply yourself.

## Stop

**Stop** ends a running task in one press. It says Stopping until the run has really ended. There is
no pause: a task held while your desktop plays a game goes on by itself when the game ends.

## Caps

Each task stops at its budget cap. Your daily cap (Spend) still applies on top. A task that hit its cap
shows as Failed; **New task from this one** starts again with the same plan and a cap you choose.

## Spend

**Spend** shows today's spend against the daily cap, and each alias against its own. Open it from the
top bar on a computer, or from Settings on a phone. Near the cap it says **Near cap**; at the cap paid
models wait until 00:00 UTC, and free local models still answer. **Change** opens both caps: the
daily cap ($0 to $50) and the per-task cap ($0 to $10), in whole cents.

## Monitor

The session monitor can pause a task or flag an issue. Its banner's **Review**, or **Monitor** in the
Tasks heading, lists both. Press a paused row to open its task. **Triage** opens Claude Desktop with
the prompt filled in, not sent; the row then shows a check.
