# Keep offline

**Settings → General → Keep offline** keeps your chats, your notes, and every screen on this device, so
they open with no connection. It's on by itself when Warpcore is on your Home Screen or installed as an
app, and off in a browser tab until you turn it on.

## What's kept

- **Chats**: every chat in the list (the newest 100), back to its first message, and older ones you opened lately.
- **Notes**: your own and every active project's.
- **The app**: every screen, including ones you haven't opened.

Not kept yet: Library docs, work, and archived chats you haven't opened. Search needs a connection.

Turned off, the last 20 chats you opened and the last 5 projects' notes stay readable, as before.

## When it catches up

While Warpcore is open. A chat that changed is fetched within about 15 seconds, and only that chat. Notes
are read again every 30 minutes. iPhones give web apps no time in the background, so a phone that's been
away catches up when you open the app.

## Writing offline

You can write a message, and it's sent when you're back. Notes are read-only until then.

## Space

The row says how much Warpcore holds on this device. Phones may clear a website's saved data when space
is low. Warpcore asks the phone not to, and being on the Home Screen makes a yes likelier.

If your sign-in runs out while you're connected, everything kept is removed, and saved again after you sign in.

## The Mac and Windows apps

Set up on this computer, Warpcore needs no connection for chats, projects, notes, Library docs, or search:
they're all on the computer. Keep offline isn't in Settings there, as there's nothing to turn on.

- **Replies** need a model that runs on the computer, in Ollama or LM Studio. With no connection, Warpcore asks that one
  straight away, even if another model is first in line. With none, it says you're offline and keeps your message.
- **Your server**: changes wait on the computer and are sent when the server can be reached.
- **Not without a connection**: Claude, ChatGPT, and other cloud models, connectors, and work in repos.

Connected to your server instead, the app opens that server's page, so it works as a browser does: what's kept is
readable while the app stays open. On a Mac, it may not open again until the server can be reached.
