# Download sources

On a server, work runs in a sealed VM. It can download only from the places listed here. Nothing else
is reachable. Find them in **Settings → Connectors → Download sources**. Warpcore on one computer
doesn't have this list: work there can download from the npm registry only.

## What's listed

The **npm registry** is always first. It's built in and can't be removed.

Each source shows:

| Part | Meaning |
|---|---|
| Name | As you wrote it. |
| Meta line | `Read only` always: work can fetch, never upload. `Your key` when it sends a key. `Whole host` when the address has no path, so anything on that host is reachable. `Built in` for npm. Then the projects it's for, or `All projects`. |
| Address | The address work may fetch under. A long one is cut in the middle; hover or focus it to read it whole. |
| Risk | **Low risk**, **Medium risk** or **Higher risk**. A key adds one step, and so does a whole host. |

## Add a source

1. **Add source**.
2. **Name** it.
3. **Address**: an `http` or `https` address of a host outside this server, with no query and no login
   in it. It's checked as you type.
4. **Projects** (optional): names with commas between them. Empty means all projects.
5. **Add a key** (optional) when the place needs one: the header it goes in (`Authorization` unless the
   place says otherwise) and the key. A key needs an `https` address.

Under the fields, the meta line and the risk the source will have show as you type. Then **Add**.

The key goes to the server once. It's never shown again, and never kept on your device. Closing the
form with something typed asks first, so a half-typed key isn't lost by accident or kept by mistake.

## Remove a source

**Remove** takes it off the list at once, and **Undo** in the toast brings it back for 6 seconds, even
if you've left Settings meanwhile. The source is deleted when the toast goes. If the app closes first,
nothing is deleted.

A key can't be read back, so a removed source with a key has to be added again with its key.
