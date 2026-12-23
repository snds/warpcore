# One Warpcore on every device

Sean, 2026-12-22: the phone and the Mac app share everything, and the Mac keeps working offline. Written before the
projects and chats steps, so their calls can be changed cheaply.

## How it works

The desktop app has its own server and database. When the person signs in to their server from Settings › Profile, the
two keep in step. With no server, or with it out of reach, the desktop app works as before.

| Step | What matches | State |
|---|---|---|
| 1 | Sign-in, name, photo | Built: `apps/api/src/local/your-server.ts`, `apps/api/src/devices/` |
| 2 | Projects: name, mark, instructions, settings, repos, status | Built: `apps/api/src/local/projects-in-step.ts`. Two with one name are one project |
| 3 | Chats and their messages | Next |

## Calls (Claude's; say if any is wrong)

| # | Call | Why |
|---|---|---|
| 1 | The desktop asks the server, never the other way | A computer behind a home router can't be reached, and the phone only talks to the server |
| 2 | The last state both sides had says who changed what. Changed on both sides, the server's stands | The same rule as the profile, field by field, so an edit offline isn't lost to an unrelated one |
| 3 | Messages are only ever added, so two sides join without a choice. A chat answered on both sides while apart becomes two chats | Mixing two conversations would change what was said |
| 4 | A project deleted on one device becomes inactive on the other, and never comes back by itself | Deleting takes its chats for good, and the other side may hold chats this one never showed. Once chats match, deleting can mean both |
| 5 | A project's folder and repo paths on a computer stay on that computer | They mean nothing elsewhere |
| 6 | Keys, provider sign-ins and the GitHub sign-in never travel | Each device keeps its own (TS32, TS33) |
| 7 | Work projects follow the same rule as on the server: they sync only to a server the person signed in to | The person's own server already holds both sides |

## Not known yet

- How long Cloudflare Access's sign-in lasts is the server owner's setting. A short one means signing in often.
