# Code mode

Code mode is VS Code inside Warpcore, in the app's colors. It opens your own folder for a project's repo.

## Open it

In the desktop app, open a project's chat and press **Open code mode** (`< >`) at the top of the panel on
the right. The first time, it asks before it downloads VS Code. You only do that once.

The button is there when the project has a repo and you have a folder for it on this computer, or when a chat
has changes waiting. There's no code mode on Windows yet.

## Go back

Press **Chat mode**, or:

| Mac | Linux |
|---|---|
| Control + Command + `H` | Ctrl + Alt + `H` |

Every other key belongs to VS Code while it's open, so its shortcuts work as you know them. Come back
within five minutes and your files are open as you left them.

## Whose files it opens

| Where you are | What opens |
|---|---|
| A project's chat with nothing waiting | Your own folder for the project's repo |
| A chat with changes waiting | The copy those changes are in, with the chat's name at the top |

**Your own folder:** files you save are saved there, as in any editor.

**A chat's copy:** what you save joins the chat's changes in a few seconds. **Changes** shows it, **Accept**
sends it, and the agent goes on from it. You can keep the window open while the agent works again.

Nothing in a chat's copy runs by itself, so VS Code says **Restricted Mode** at the bottom left. Git, tasks,
and some extensions are off there. To turn them on, press it and trust the folder. Read what the agent
changed first.
