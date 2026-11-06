"""Moves connected providers' hosted models onto renamed aliases, keeping their stored keys, so nobody
has to paste a key again. Run inside the gateway container, once, after a registry change that renames
aliases:

    docker compose -f deploy/gateway/compose.yaml exec -T gateway python - < deploy/gateway/rename-hosted.py

Only touches models marked as a Warpcore provider's. Prints names and statuses, never a key.
"""
import json
import os
import urllib.error
import urllib.request

BASE = "http://localhost:4000"
# Old alias to new. An old alias with no entry here has no place any more, so its model is removed.
RENAMED = {"draft": "general", "code-fast": "coding"}
FIELD = "warpcore_provider"


def call(method, path, body=None):
    request = urllib.request.Request(
        BASE + path,
        method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": "Bearer " + os.environ["LITELLM_MASTER_KEY"], "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return response.status, json.loads(response.read() or b"null")
    except urllib.error.HTTPError as error:
        # The body can quote what was sent, so only the status leaves this script.
        return error.code, None


status, info = call("GET", "/model/info")
if status != 200:
    raise SystemExit(f"/model/info failed with {status}")

for model in info.get("data", []):
    details = model.get("model_info") or {}
    name = model.get("model_name", "")
    if not details.get(FIELD) or not name.endswith("-hosted"):
        continue
    old = name[: -len("-hosted")]
    if old in RENAMED:
        new_name = f"{RENAMED[old]}-hosted"
        status, _ = call("PATCH", f"/model/{details['id']}/update", {"model_name": new_name})
        print(f"{details[FIELD]}: {name} renamed to {new_name}: {status}")
    elif old in RENAMED.values():
        print(f"{details[FIELD]}: {name} already current")
    else:
        status, _ = call("POST", "/model/delete", {"id": details["id"]})
        print(f"{details[FIELD]}: {name} removed: {status}")
