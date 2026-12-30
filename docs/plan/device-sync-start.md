# One Warpcore on every device

Sean, 2026-12-22: the phone and the Mac app share everything, and the Mac keeps working offline. All three steps are
built. The calls below can still be changed.

## How it works

The desktop app has its own server and database. When the person signs in to their server from Settings › Profile, the
two keep in step. With no server, or with it out of reach, the desktop app works as before.

| Step | What matches | State |
|---|---|---|
| 1 | Sign-in, name, photo | Built: `apps/api/src/local/your-server.ts`, `apps/api/src/devices/` |
| 2 | Projects: name, mark, instructions, settings, repos, status | Built: `apps/api/src/local/projects-in-step.ts`. Two with one name are one project |
| 3 | Chats: messages, name, project, pin, archive | Built: `apps/api/src/local/chats-in-step.ts`, and `/api/sync` on the server (`apps/api/src/sessions/copies.ts`). A server from before it still matches profile and projects |

Setup offers the same sign-in on its Tools step. When it runs out, the notifications tray says so.

## Calls (Claude's; say if any is wrong)

| # | Call | Why |
|---|---|---|
| 1 | The desktop asks the server, never the other way | A computer behind a home router can't be reached, and the phone only talks to the server |
| 2 | The last state both sides had says who changed what. Changed on both sides, the server's stands | The same rule as the profile, field by field, so an edit offline isn't lost to an unrelated one |
| 3 | Messages are only ever added, so two sides join without a choice. A chat answered on both sides while apart becomes two chats: the server's, and "… (from this computer's name)" | Mixing two conversations would change what was said |
| 4 | A project deleted on one device becomes inactive on the other, and never comes back by itself | Deleting takes its chats for good, and the other side may hold chats this one never showed |
| 5 | A project's folder and repo paths on a computer stay on that computer | They mean nothing elsewhere |
| 6 | Keys, provider sign-ins and the GitHub sign-in never travel | Each device keeps its own (TS32, TS33). The desktop can still use the server's agents: it asks the server, which asks them (Sean, 2026-12-29) |
| 7 | Work projects follow the same rule as on the server: they sync only to a server the person signed in to | The person's own server already holds both sides |

| 8 | A chat deleted on one device is deleted on the other, unless more was said in it there since | Deleting one chat is meant for that chat, everywhere |
| 9 | A server with none of the chats both sides had is taken as set up again, and filled from the desktop | Losing every chat on the computer because the server was reset can't be undone. Someone who deletes their only chat on the phone sees it come back |
| 10 | A chat waits while a reply is being written in it | Half a reply isn't what was said |

## The server's agents, from the desktop

Settings → Providers shows each provider connected on the server as an agent of its own, with what's left on it (Sean,
2026-12-29: one joint row hid the limits). A chat's prompt goes to `/api/sync/agents/ask` as the person, naming the one to
ask, and the answer comes back a line at a time.

- **Reaching one provider.** The gateway's jobs pick who answers. So `provider-admin` issues a key that reaches one
  provider's own deployments, and the API asks for a deployment by its id, with fallbacks off. The server's daily cap holds.
- **What's left.** OpenRouter is asked with a sealed copy of its key that only `provider-admin` can open. Groq says in the
  headers of each answer. A paid provider shows the server's daily cap. The others don't say.
- **The same provider in both places.** A key on the computer wins, so each is listed once.

The server keeps nothing of what was said. One from before this lists no providers, and none are shown. These agents
answer chats. Work in a repo stays with the agents on the computer.

## Not shared yet

Documents in the Library, tasks, automations, and messages still waiting in a queue stay on the device they were made on.
A chat's words about them are shared.

## Not known yet

- How long Cloudflare Access's sign-in lasts is the server owner's setting. A short one means signing in often.
