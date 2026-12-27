# Chat tools

A chat's model can do things as well as answer. Each thing it can do is a **tool**: a name, a description, and the arguments it takes. The model asks for a tool; Warpcore runs it and gives the model the result; the model then says what happened.

Sean decided (2026-11-26) that a clear request in chat creates **and starts** the task, with no confirm step, and that other apps come in as MCP connectors, Linear first, while the [Linear mirror](../linear/mirror.md) keeps task status in Linear.

## How a reply runs

1. The model gets the conversation and the tools it may use.
2. If it asks for a tool, Warpcore runs it (`ChatTool.run`, `apps/api/src/sessions/replies.ts`), adds the call and its result to the conversation, and asks the model again.
3. After three rounds it stops offering tools, so a model that keeps calling still has to answer.
4. Only the final words are stored, as one message. The calls go out as `tool_call` and `tool_result` events while the reply runs.
5. A model that can't take tools refuses the whole request. Warpcore then asks again without them, so the chat still answers.

Usage and cost add up across the rounds of one reply.

## The tools

| Tool | What it does | Where |
|---|---|---|
| `start_task` | Makes a task in this chat from the person's words and starts it. A repo is optional (without one, the task starts in an empty folder). Same checks as work asked for in the chat box: the contract, the per-task cap from Settings, and Synapse's context. | `apps/api/src/tasks/chat-tool.ts` |

The task then shows in the chat (the chat's task list looks again as soon as the tool answers), on the Board, and in Linear through the mirror.

## Limits

- **Personal conversations only.** A task's model can be a hosted one, and a work conversation must stay local (dec-08), so work conversations get no tools.
- A tool never throws. A refusal (no instructions, a repo that isn't an https address outside the server, someone else's conversation) is an answer the model passes on.

## Next: MCP connectors

Connectors are the same mechanism with tools that come from an MCP server. Linear is first. Its token stays in Synapse's access process, as the mirror's does (TX16), and writes can wait for the person's OK.
