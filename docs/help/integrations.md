# Integrations

Skills, tools, and packages from other people's repositories that your agents can use. Each one you add is kept
in your workspace.

## Add one

Settings → **Integrations** (`/settings/integrations`), then **Add**. Pick one from the lists, search, or paste a
link to a repository. Warpcore looks inside first and shows what's there. Nothing in it runs while it looks.
Untick anything you don't want, then add it.

**Use it when I mention** shows the words that bring it in. Turn off any that don't fit.

If it brings something that runs code, you're asked before it's added.

Each part is checked first, and nothing in it runs. Two ratings can show beside a part. Press **See why** for the file
and the lines behind it.

- **Worth a look**: it could be harmful, but nothing proves it. For example, a file couldn't be read. It starts left
  out, and you can add it.
- **Clear risk**: its files show harm, such as collecting saved passwords. It starts left out. **See why** offers **Add a
  locked copy**, unless the harm is in the text itself, such as instructions hidden from you.

On a computer with the helper, it also compares what each part says it does with what its files do. Something that
doesn't fit, such as a contrast checker that reads your browser history, is **Worth a look**. The helper can be wrong,
and it never sets **Clear risk**. It checks one source at a time: **Check now** moves this one to the front. You don't
have to wait for it.

**Safety**, on the Integrations page, picks who does this:

| Done by | Meaning |
|---|---|
| On this computer | The helper. It's free, and nothing leaves the computer. |
| Claude | A stronger model. It's sent each part's name and description, and what the part does, never its files. It uses your plan or key, within your budgets. |
| Nobody | The files are still checked for harm. Nothing compares them with the description. |

A server has no helper, so nobody does it there until you pick Claude. What you said is fine shows on the same page.
**Undo** brings the issue back.

A repo that publishes known malware can't be added at all. An update never brings in a new version with either rating:
you keep the one you have.

A part with a license is copied into your workspace. A part without one is saved as a link, and each computer
downloads its own copy. Everything you add also works offline.

## Approved sources

**Add** opens on the sources you've approved. Pick **Everything** beside the filters to see the rest. Those say
**Not reviewed**, because nobody has evaluated them for security. **Safety** can make it open on **Everything**.

Each night Warpcore scans up to 12 popular sources and reads every file in them. Nothing in them runs. What it finds
waits under **To approve**, on the Integrations page:

| Group | Meaning |
|---|---|
| Ready | The scan found nothing. **Approve** takes one press. |
| Has a question | A part is **Worth a look** or a **Clear risk**. Press **Look** to see why before you decide. |
| New versions of what you use | You stay on the version you approved until you approve the new one. |

Your approval is for one exact version. **Skip this version** hides it until a newer one comes out. Press the refresh
button beside **Last scanned** to scan now.

## Issues

What you've added is checked again as security reports come out. The list shows how many issues each integration has.
Its page shows all of them, with **See why** for each.

Pick the ones you know about and press **Don't show again**. This only hides them on this computer: the part is
handled the same as before. One comes back if a new version changes that part, or from **Show** at the end of the list.

## Where it's on, and what it may do

Open an integration to pick which projects use it, and whether chats outside projects do.

| Rule | Meaning |
|---|---|
| Always | It happens without asking. |
| Ask first | You're asked each time. |
| Never | It isn't used. |

Reading starts at **Always**. Changing files, running code, and sending start at **Ask first**. A rule on the group
sets every part in it. A part with its own rule makes the group **Custom**.

## Locked copies

A **Clear risk** you add is **Locked**. Nothing can change the copy, and only a chat with extra limits may read it. If
the copy changes anyway, it isn't used until you press **Get a clean copy**.

A chat that has read one says so above the message box. From then on, in that chat:

| What | Limit |
|---|---|
| Saved keys and private files | Out of reach. Your notes aren't added to its replies either. |
| Sending, publishing, and starting work | Asks every time, even where you chose **Always**. |
| The part's scripts | Never run. |

Leaving the integration out later doesn't lift the limits, because the chat has already read it. **See them**, then
**Continue in a new chat**, goes on without the locked part. The new chat gets everything from before it was read, and
your own messages after that. Replies written after that stay behind.

**Manage** on the integration's page shows why it's a clear risk, and **Unlock…** makes it an ordinary part on all your
devices. A new version is checked again.

## In a chat

When you mention one of an integration's words, the reply follows its skill and can read its files. Your own
instructions always win over a skill's. Chats only read: they don't run an integration's tools or packages.

The chat's integrations show by the message box. **Leave out** keeps one out of this chat until you name it.

When your words are close to one of an integration's but don't match, the reply asks if you meant it. **Yes, always**
makes those words count from now on, on this device. **Just this time** counts them in this chat. It asks once for each
word, and never holds up the reply. Say you didn't want an integration, and it steps back for the rest of the chat.

## Accounts

Some integrations connect to a service that needs an account. Press **Connect** on the integration's page and sign
in with your browser, the way you usually do. **Sign out** keeps the integration. Its rules still hold: signing in
doesn't make anything happen without asking.

When a chat needs the account, it asks there. Sign in, and it goes on by itself. **Not now** goes on without it.

When a sign-in runs out, **Reconnect** shows in the list and on its page. The account is also in **Connectors**.
Deleting things through it is off until you allow it there.

## Updates

Press **Review** to see what's new. Most updates need one press.

When a part gets a new license, or is gone from its repository, you choose:

| Choice | What happens |
|---|---|
| Update | You take the new version. |
| Keep mine | You keep this version. It gets no more updates or security fixes. |
| Quarantine | Nothing uses the part, but its copy stays. **Restore**, on the integration's page, brings it back. |
| Remove | Its copy is deleted. **Add back** gets it from the repository again. |

Your choice is saved in your workspace, so all your devices follow it.

With a new license, the part is paused until you choose.

## Turn off or remove

The switch turns one off and keeps its settings. **Remove** takes its files out of your workspace, except files you
edited, and signs out of its account.

## The lists

Lists come from GitHub, npm, and plugin marketplaces, and are checked once a day. The button beside **Last updated**
checks now. If a source fails to load, its last list stays, and pointing at the message says when it's tried again.

## On a server

Only the server's owners can use integrations, and the server needs Synapse.
