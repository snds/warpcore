# Work in a chat

Ask for what you want in a chat. With a repo picked, an agent does it there: it works in a copy, asks
when it needs to, and shows you the changes. Nothing is sent anywhere until you say so.

## Ask for something

1. Start a chat, or open one.
2. Pick the repo on the chat box's chip. It says **No repo** until you do.
3. Say what you want done, and send it.

| On the chip | |
|---|---|
| A repo | The project's own, recent ones, and in the desktop app every GitHub repo on this computer. Not there? Paste its `https` address, or type `owner/name`. |
| A branch | Open the chip again and press the picked repo, then the branch to start from. In the desktop app each shows its state: a pull request, commits not pushed, a conflict. |
| New repo | Makes one on GitHub with the sign-in this computer already has: a name, the account if you have more than one, and private unless you say public. It starts with a README. Desktop app only, once it's signed in to GitHub (Settings, Connectors). |
| No repo | A plain chat. Nothing is copied, and no agent runs. |

In the desktop app, a new chat in a project starts with the project's own repo picked.

In a chat with a repo, every message goes to the agent, questions too, so answers come from the real
code. A follow-up carries on with the same work until its changes are sent or discarded.

Something that should happen on a schedule is an automation.

## Start from Synapse

Synapse can ask for a note or a skill. A new chat opens with the request in its box and your workspace's repo
picked. Change the words if you like, then send. What's written waits as changes, like any other work.

It can also ask for one skill made from two to four. The card shows the new skill and every line each original lost, with
the reason. **Put back** returns a line, and **Switch** trades it for the one that won. **Use this skill** saves the new
one under the first skill's name and puts the originals away, so agents stop using them. **Undo** brings them all back.

## While it works

A card in the chat says which step it's on. **Stop** ends it in one press. You can leave the chat; the
work goes on while Warpcore is open.

When it has a question, the card shows it with the answers it offers. Press one, or reply below.

## When it's ready

The card lists what changed. **See the changes** opens them beside the chat. **Open pull request** (or
**Push to <branch>**) sends them. **Discard** asks first, then throws them away. To change something, say
so in the chat. For a small fix, point at a line in the changes and press the pencil (on a phone, hold the
line). Enter saves it, and the agent carries on from your version.

To say something about a line, point at it and press **Comment**. It goes to the agent through the chat, and the
answer shows under the line. Clear **Send to agent** to keep it as a note, which only you see. The comments button
above the files (on a phone, the first row) lists them all: open ones, notes, and resolved ones. Under **Notes** you
can pick several and send them together. Only you resolve a comment.

Some repos ask for a person's approval before certain files change. The card then says **Needs your approval**,
and **Review** lists those files first. **Approve on GitHub** opens the pull request there, where you approve it.
**Turn down** closes it, and puts what you want changed in the chat's box, ready to send. If it changes after you
approve, it asks again.

To choose those files, add a [CODEOWNERS](https://docs.github.com/articles/about-code-owners) file to the repo and
a rule that requires a code owner's review.

If it didn't finish, **Try again** sends the same words once more. Failed work
waits under **Needs you** on Home and Board. There, and on stopped work, **Try again** opens a new chat with the
same words and repo, ready to send. To clear it from the list, open the row's menu and press **Delete**.

## Check a plan

Work an automation or another chat sets up can wait on its plan, however long. Change a step, **Add step** (30 at most), or remove one (a
plan needs one). Enter moves to the next step. **Start** (Ctrl or ⌘ + Enter) saves your changes and
starts it. **Cancel work** ends it before anything runs.

## Where it runs

On a server, each piece of work gets its own small virtual machine. With no server, the first in your order
(Settings, Providers) of Claude Code, ChatGPT, GitHub Copilot, Grok Build and OpenRouter does it.
OpenRouter costs money, up to the budget cap, so it never steps in for a plan.

| On one computer | |
|---|---|
| You need | Git, and Claude Code 2.1.345 or later, or one of the others (OpenRouter's paid plan). |
| It works in | A new copy of the repo, from GitHub or your computer. Your own folder is never touched. Commits you haven't pushed may not be in it. The copy stays until you send or discard the changes, so your next message carries on in it. |
| It can't | Use your other files, or any site but npm's. The agent's sandbox holds less firmly than a virtual machine. |
| Commands | On a Mac, and on Linux with `bubblewrap` and `socat`. Windows: only Claude Code works, with none. |
| Approve | Always opens a pull request, with this computer's GitHub sign-in. |
| Keep Warpcore open | Quitting ends whatever is running, and that work is lost. |

## Questions

When it needs a yes or no, it asks inside the work. **Deny** is the safe answer and takes focus; **Allow
once** says yes this time; **Always for <project>** says yes for the rest of that project. Keys: N, Y, 3.
An open question takes a written **Reply**. A question nobody answers is denied when its time runs out.

## Review

When it's done, **Review diff** opens its changes: the files, then each file's diff. The main button
says what approving does: **Push to <branch>**, **Open pull request**, or **Approve**. **Reject** asks
first; the work ends and your repo stays as it is. **Patch** downloads the changes to apply yourself.

## Stop

**Stop** ends running work in one press. It says Stopping until the run has really ended. There is
no pause: work held while your desktop plays a game goes on by itself when the game ends.

## Caps

Each piece of work stops at its budget cap. Your daily cap (Spend) still applies on top. Work that hit its cap
shows as Failed; **Try again** opens a new chat with the same words.

## Spend

On one computer there's no Spend page: each agent has its own limits, in Settings, Providers. On a server,
**Spend** shows today's spend against the daily cap, and each alias against its own. Open it from the
top bar on a computer, or from Settings on a phone. Near the cap it says **Near cap**; at the cap paid
models wait until 00:00 UTC, and free local models still answer. **Change** opens both caps: the
daily cap ($0 to $50) and the cap for each piece of work ($0 to $10), in whole cents.

## Monitor

The session monitor can pause work or flag an issue. Its banner's **Review**, or **Monitor** in the
Work heading, lists both. Press a paused row to open it. **Triage** opens Claude Desktop with
the prompt filled in, not sent; the row then shows a check.
