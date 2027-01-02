# The chat workspace

A chat sits between two things: your chats on the left, and what this chat made on the right.

## Chats

- **Desktop:** the column on the left. **Hide chats** puts it away; **Show chats** (or Cmd or Ctrl + `\`)
  brings it back. Under 1280 px wide, the list and an open panel take turns.
- **Phone:** tap the chat's title at the top, then **All chats**. **Check again** fetches the list
  again; the bottom row has **Search** and **New chat**.
- **Tablet:** the chat's head has a **Show chats** button; the list opens as its own screen.

Pinned chats come first. The rest are grouped by date, by project, or not at all.

| Mark | Meaning |
|---|---|
| Needs you | Work in this chat waits for an answer or a review. |
| Running | A reply is being written. |
| Failed | The last reply didn't finish. Open the chat to try again. |
| A small square | Something new you haven't seen. |

**View options** (the funnel) sorts, groups and filters: by personal or work, by project, or archived
chats only. A filter on puts a square on the button and a line over the list; **Clear** takes it off.
Your choice stays on this device.

### The dots in the sidebar

On a computer, each project and chat in the sidebar shows what's going on there. Point at the dots to
read them. Rest on the row for a card with a button for each thing.

| Dot | Meaning |
|---|---|
| Purple | Something needs you. |
| Red | An automation couldn't run, or a reply didn't finish. |
| Blue ring, part filled | Work is under way. |
| Dashed ring | An automation runs there next, or is paused. |
| Solid blue | Something new you haven't seen. |

A row shows three dots at most; pointing at them shows the rest. The mark to their left is a pull request.
One that merged or closed stays for three days. The number beside **Automations** is how many you have.

### Keep it tidy

Each chat has a menu: the **⋯** button, the Menu key, Shift + F10, or a right click.

- **Rename** and **Project** (pick a recent project or type a new one; empty means none).
- **Pin** or **Unpin**, and **Archive** or **Unarchive**. Archive and Unpin offer **Undo** for a few
  seconds. Archiving the open chat starts a new one; Undo goes back to it.
- **Delete** asks first and says what goes with it: every message, and the canvases and notes it made.
  It can't be undone. Archive keeps a chat out of the way instead.

On a phone, swipe a chat:

- **Left:** **More** (the whole menu) and **Archive**. Swipe all the way to archive at once.
- **Right:** **Pin** or **Unpin**. Start a little way in from the edge, so it isn't the back gesture.

Delete is never on a swipe.

To find a chat by its words, use **Search** (the magnifier, or `/`) and its **Chats** chip.

## Who's in charge of a thread

In a project, the project's chat splits what you ask into threads and puts one expert in charge of each. The
expert's name is beside the thread's title. Press it to put another in charge, from your next message on.

To start a chat with an expert yourself, press **+** in the message box and pick one under **Expert**.

| Expert | Does |
|---|---|
| Design | How it works, looks, and reads |
| Front end | What people see and press, in code |
| Back end | Servers, data, and signing in |
| Checker | The last pass. Fixes small polish only |
| General | Small jobs that need no expert |

To add an expert of your own, open **Settings › Experts** and press **Add an expert**. Say what it's good at, and how you
want it to work under **Instructions**. Every project can use it. One you remove stays in charge of the chats it already
has until you pick another.

When a job is in a field nobody here knows, the project's chat looks through the skills in your workspace. If you have
some for that field, it adds an expert made from them and starts. The new expert shows under its message, with **Change**
and **Remove**, and you're asked to look over its first job. In any thread, an expert opens the skills its job needs.

If there are no skills for that field, the chat asks whether to make some: at once when the project is about that field,
otherwise the third time it's needed. **Make them** starts a thread that gathers sources and writes the skills in your
workspace's own repo. You approve its changes there, like any others. Once they're in, the expert is added by itself and
the project goes on. After **Not now**, it doesn't ask about that field again.

An expert keeps to its own field. Work it finds for someone else goes back to the project's chat.

For a job with several parts, an expert can bring in up to three others from its field, such as **Flows**, **Visuals**,
and **Words**. They show under its message. Press one to see what it was asked and what it made. To ask for one
yourself, press the expert's name and choose **Bring in someone**. They can't change files, and in a chat that works in
a repo nobody is brought in.

When an expert's changes to a repo are ready, other experts read them before you do: one for each field the changed
files belong to, then the Checker. A small change to styles or words goes straight to the Checker. If they find a
problem, the work goes back, twice at most. The Checker may fix up to three small things itself, such as a typo, a
color, or spacing. The tests then run once more, and the card shows what it changed. The card also says who passed the
work and what's still open. You're the only one who approves.

## A goal several projects share

Ask for something that takes more than one project, in any of their project chats. That project plans who does
what, and offers to lead it. Open a part to read what it's told to do.

- **Start it** is your one OK for the whole list. Each part starts by itself once the ones it needs are done.
- **Change it** lets you say what's different. A new list takes the old one's place.
- **Try again** is on a part that couldn't finish. The parts that need it wait.
- **Stop** ends what's under way. What's already made stays.

If another project turns out to need work too, you're asked before it joins. Goals under way show once on **Home**,
under **Shared goals**.

## Steps a project repeats

Say you want something done the same way every time, such as "make a factory for release notes, and I choose the
title". The project's chat drafts the steps: who does each, and where it stops for you. **Make it** keeps them.
When three things in a row went through the same experts, the project's chat offers this by itself, once.

Then ask for one, such as "release notes for 2.4". Each step starts by itself once the one before is done.
Another project can ask for one too, once you've let it ask this project.

- **A stop for you** shows its choices at the end of the chat and on **Home**. **Something else** sends your words back
  to whoever made it, and you're asked again.
- **The Checker** can send work back twice. After that you decide: try again, or take it as it is.
- **To run, change, or remove one**, open the project's settings, then **Factories**. Work under way keeps the steps it
  began with.
- **Ask for the same thing again** and what's finished is kept. Say what should be different, and only what that
  changes is made again.
- **Stop** ends what's under way. **Go on** picks it up where it was.
- **Time limit** is under **Change the steps**. When a run has worked that long, it finishes
  the step it's on, stops, and tells you. **Go on** gives it the same time again. Waiting for you doesn't count.

Ask for several things at once, and each gets a line of its own: three are made at a time, and the rest wait their turn.
To change a factory, say what should be different: the new steps take its place.

To run one on a schedule, open the project's settings, then **Automations**. Make a new one for **Scheduled work**, and
pick the factory under **Done by**. You approve it once, and it waits if the last one isn't finished.

## The panel

What goes with this chat, on the right. **Show panel** at the end of the title bar opens it, and
**Hide panel** puts it away. Drag its edge to make it wider, or use the arrow keys on that edge.

| Tab | What's in it |
|---|---|
| **Threads** | The project's chats. Only in a project's own chat. |
| **Changes** | What the work here changed. Only once something has. |
| **Files** | Changed files first, then the rest of the repo. |
| **Artifacts** | Canvases, notes and pages this chat made. |
| **About** | The project, the repo, the work, its automations and what it read. |

On a tablet it opens from the side. On a phone, tap the chat's title and pick a tab.

### Look over the changes

**See the changes** on the work's card opens them, most changed first.

- **Go to a file** with the button above them, or read a **Whole file** instead of only what changed.
- **Reply** on a line (hold the line on a phone) says something about it in the chat. After a fix,
  **Latest fix** shows only what the fix changed.
- **Leave it out**, in a file's **⋯** menu, keeps that file out of the pull request.
- **Full screen** shows before and after side by side. Escape goes back.

## Beside the chat

A canvas, a note, a piece of work or an HTML page opens in a pane beside the chat, so you can read both.
**Maximize** gives it the full width; **Close** (or Escape) puts it away and returns you to where you
opened it. The address keeps the pane, so a reload or a shared link reopens it.

On a phone a page opens as its own screen; canvases, notes and work open on their own.

An HTML page in a reply shows as a card. It runs only once the reply is written and you open it, in a
locked frame that can't reach your data. **Code** shows its source.
