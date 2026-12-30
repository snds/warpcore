# Code mode

Code mode is VS Code inside Warpcore, in the app's colors. It opens your own folder for a project's repo.

## Open it

In the desktop app, open a project's chat and press **Open code mode** (`< >`) at the top of the panel on
the right. The first time, it asks before it downloads VS Code. You only do that once.

The button is there when the project has a repo and you have a folder for it on this computer, or when a chat
has changes waiting. There's no code mode on Windows yet.

## Bring your setup

If you use VS Code or Grok Build (formerly Cursor) on this computer, code mode offers to bring your setup over the
first time it opens: settings, shortcuts, snippets, and extensions. With both, it picks the one you used last, and you
can switch. It only reads their files, so both stay as they are. To do it later, go to **Settings > General > From
another editor**.

- Colors, window settings, and settings for other apps' own AI stay behind.
- Extensions come from Open VSX. A few, such as Microsoft's Remote SSH, only work in Microsoft's VS Code. It lists the
  ones that didn't come.

## The chat beside it

The chat you came from is at the right of the code. It's the same chat, so a message you had started is still
there, and you can keep talking while you look at files. Drag the line beside it to make it wider. **Hide chat**,
at the top right, gives the room to the code, and **Show chat** brings it back.

Pressing something in the chat that lives elsewhere in the app, such as a list of changes, takes you there.

## Go back

Press **Chat mode**, or:

| Mac | Linux |
|---|---|
| Control + Command + `H` | Ctrl + Alt + `H` |

Every other key belongs to VS Code or the chat, whichever you're in, so shortcuts work as you know them. Come back
within five minutes and your files are open as you left them.

## Whose files it opens

| Where you are | What opens |
|---|---|
| A project's chat with nothing waiting | Your own folder for the project's repo |
| A chat with changes waiting | The copy those changes are in, with the chat's name at the top |

**Your own folder:** files you save are saved there, as in any editor. The button at the top right finishes your work
with your own Git: **Open pull request**, **Commit**, or **Commit and push**. The first time, it asks which you like.
Change it later in **Settings > General > Finish with**, or pick another one just once from the arrow.

- If you're on the main branch, **Open pull request** makes a new branch first, so main stays as it was.
- If you staged files, only those are committed. If you didn't, everything you changed is.
- The commit's message is written from the names of the files.
- Once a pull request is open, the button adds your new work to it, or opens it on GitHub when there's nothing to add.

**A chat's copy:** what you save joins the chat's changes in a few seconds. **Changes** shows it, and the agent goes on from it. You can keep the window open while the agent works again. Once the work
is sent or discarded, its copy closes and you're back in the chat.

**Source Control** lists what the chat changed, and pressing a file shows it before and after. A bar beside a
line marks it as changed.

**Send it:** press **Open pull request**, at the top right. In a repo of your own, the arrow beside it also has **Push to main**. Files
you left out in **Changes** stay out.

**Comment on a line:** in a chat's copy, point just left of a line and press **+**. **Send to agent** puts it in the
chat, and the answer shows under the line. **Save note** keeps it to yourself. The check at the top of a comment
resolves it. They're the same comments as in **Changes**, so it doesn't matter where you leave them.

Nothing in a chat's copy runs by itself, so VS Code says **Restricted Mode** at the bottom left. Git's own
commands, tasks, and some extensions are off there. To turn them on, press it and trust the folder. Read what the agent
changed first.
