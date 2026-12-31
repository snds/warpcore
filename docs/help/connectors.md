# Connectors

Other apps your chats can use, such as Notion and Sentry. Each one is yours: you add it, sign in to it, and
say what it may do.

## Add one

Settings → **Connectors** (`/settings/connectors`). Press **Add** on an app in the list, or **Add by address**
for any other app that gives an MCP address on its help page. Pick what chats may do, then sign in on the
app's own page. It joins the list once that's done.

An app added by address says **Nobody has checked this app**. Add it only if you trust who runs it.

## Use several accounts of one app

Open the app and press **Add account**. Your browser may still be signed in to the first one, so pick or add the
other on the app's own page. Then say who uses it:

- **Your agents:** for the work they do.
- **You:** agents ask you before they use it.

A work account always asks first, unless you picked it for that project.

**Which one to use** sets the account for your agents' work. **Change** beside the projects gives a project another
account, or **None**. If the account a project uses is signed out, work there waits. It never moves to another one.

You can do the same from a project. **Tools and skills**, on its **About** tab and in its settings, lists its apps,
integrations, and skills. **+** adds one you already have, for every chat and thread in the project. Press an app's
account to change it, add another, or stop using the app there. An account added there is for that project, unless you
pick **Every project**. Taking something out of a project never signs you out.

When a chat needs an app or an account that isn't there, it asks for everything missing in one card. Connect it from
the card, and the chat goes on by itself. You can also let it start without, or say **Not now**.

When you have it already and the project doesn't, the card asks to use it there. **Use it** is for the whole project, and
**Only in this thread** is for that one thread.

In the desktop app, work in a repo can use your apps too. It asks before anything you set to **Ask first**. **Allow** is
for that one time, and **Always** is for the project.

On your own computer, **GitHub** works the same way. Warpcore uses the accounts git and gh are signed in to, and **Add
account** gives you a code to type on GitHub's page. Until you pick one, each repo keeps its own account. Changes you
accept are opened as the account the chat or project uses. If that account can't change the repo, Warpcore says so and
waits. Removing a GitHub account here leaves git signed in.

With several GitHub accounts, a chat's repo button shows whose account it works as. Open it and press **Works as** to
pick another for that chat, or leave it to the agent. If the account can't change the repo, **Share it with** invites
that account to the repo and accepts for it. Nothing is shared until you press it.

On a server, press **Sign in** beside GitHub, press **Open GitHub**, and type the code. Then press **Pick
repos on GitHub** on the account's page. Warpcore reaches only those repos. If an account can't change a repo,
**Give it access on GitHub** opens the right page there.

Removing an account shows what uses it, so you can pick another first.

## Add one to a chat yourself

An agent finds what it needs by itself. To hand it something, press **+** by the message box, then **Tool or skill**, and
pick an app, an integration, or one of your skills. A name in the message box shows it's there, and its **×** takes it
out again. If the chat's project doesn't have it, only this chat does, until you press **Add to** and the project's
name. What an app may do stays as you set it.

## Connect Linear

Press **Connect** beside Linear, approve on Linear's page, and pick the team that gets the issues. They're filed
under your name, and Warpcore's updates go on them as comments. To file them under an app's name instead, open **…**
and pick **Use your own Linear app**. A Linear workspace admin has to make that app.

## Keep your server's workspace up to date

If your workspace is a repo on GitHub, your server can keep its own copy. It looks for changes every five minutes.
What you change on the server stays there, unless you turn on saving.

- **In the Mac or Windows app:** press **Connect** beside **Workspace repo**. The app has to be signed in to your
  server and to GitHub.
- **On your server's page or your phone:** press **Connect**, type the repo as `owner/name`, then add the key it
  shows on GitHub's page. Leave write access off. The window closes once GitHub has the key.

**This computer's integrations aren't on GitHub yet** means its list was never saved to the repo. Save it there,
then press **Try again**.

### Save changes to GitHub

Open **…** beside **Workspace repo** and pick **Save changes to GitHub**. Get a key on GitHub's page, pick only your
workspace repo there, and paste the key. Turning something off is saved by itself. Anything new or updated waits: press
**Review**, then merge it on GitHub to say yes, or close it to say no. If you say no, your server takes it out too.

**Disconnect** stops the updates. Your server keeps the copy it has.

## What chats may do

| Rule | Meaning |
|---|---|
| Always | It happens without asking. |
| Ask first | The reply stops and shows what it would do. **Allow once** or **Don't allow**. After ten minutes it goes on without. |
| Never | Chats aren't offered it. |

An app from the list may read without asking. One added by address asks for everything. Deleting starts at
**Never**. Work chats never use other apps, and a check-in that runs on its own uses only what's **Always**.

## Pause or remove one

The switch pauses it, with all its accounts. **Remove** signs out and forgets them. What's in the app stays there.

**Signed out** means the app ended the sign-in. Press **Reconnect**.

## On a server

Only the server's owners can add apps, and the server needs its sealing key set, which
locks up each sign-in.
Addresses inside the server's own network are refused.
