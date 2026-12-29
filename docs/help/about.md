# About

**Settings → About** says which version is running, and takes a new one. It has two groups: this app,
and the server.

## This app

- **Version**: this build's name, or the server's version if you own the server. It reads **New version
  ready** when a newer build is on offer.
- **Reload app** loads the newest build now. Drafts are kept and replies carry on.
- **Update automatically** (on unless you turn it off): the app loads a new version by itself when you
  come back to it, unless you're typing. It never reloads while Settings is open, a layer is open or a
  field has focus. Turned off, the mark below is all you see until you reload.

## The mark

While a new version is on offer, for this app or the server, Settings and About carry a small square
mark. Nothing else asks: no banner, no toast.

The one exception: a copy of the app too old to talk to its server shows a banner saying so.

## Server

Only the server's owners see this group.

- The status line says where the server stands: Not checked yet, Checking, Up to date, a version
  available, Updating (with the step), Restarting, or what went wrong.
- **Check for updates** looks now.
- On a server that updates itself, a new version goes in when no work is running, and goes back to the one
  before if it doesn't start. **Install updates** changes when. A version that changes the database waits for
  **Update now**.
- **Update to …** takes the new version in one click, through the restart helper. The page waits
  through the restart and loads the new build when the server is back.
- **Reload server** restarts the server on the version it has.
- While work is running, both wait. They say which work: "Waits for …".
- Without the restart helper, or for a version that changes files outside the images, the page says so,
  links the setup notes, and keeps the command to run on the server behind **Show the command**, with
  **Copy command**.
- **Check for updates automatically**: when the server starts, and every 6 hours.
- **Recent**: the last three updates, how each ended, and the backup taken before it, which is the one
  to restore to go back.

The full setup is in [deploy/updates.md](../../deploy/updates.md).
