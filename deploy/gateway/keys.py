"""Issues the gateway keys Warpcore's API uses; run through issue-keys.sh, inside the gateway container.

One key per alias, because a per-model budget on a single key needs LiteLLM's enterprise licence.
Each key can call only its alias, with that alias's daily cap, and all of them sit in one team that
holds the overall daily cap. Caps come from caps.json, generated from the workspace registry, until
someone sets them in Warpcore's Settings: from then on the team's metadata holds them, and they win.

Prints one line for deploy/.env and nothing else. Running it again replaces the keys, which starts
those keys' daily spend at zero; the team's total carries on.
"""
import json
import os
import urllib.error
import urllib.request

BASE = "http://localhost:4000"
TEAM = "warpcore"


def call(path, body=None):
    request = urllib.request.Request(
        BASE + path,
        method="POST" if body is not None else "GET",
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": "Bearer " + os.environ["LITELLM_MASTER_KEY"], "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return json.loads(response.read() or b"null")
    except urllib.error.HTTPError as error:
        # The body can quote what was sent, so only the status leaves this script.
        raise SystemExit(f"{path} failed with {error.code}") from None


caps = json.load(open("/app/caps.json", encoding="utf-8"))
aliases = list(caps["aliases"])

team = next((t for t in call("/team/list") if t.get("team_alias") == TEAM), None)
# Set in Settings through apps/provider-admin, which applies the daily cap to the team and every alias key.
chosen = ((team or {}).get("metadata") or {}).get("warpcore_caps") or {}
daily = chosen.get("dailyUsd", caps["daily_usd"])
alias_caps = {alias: chosen.get("dailyUsd", cap) for alias, cap in caps["aliases"].items()}
if team is None:
    team = call("/team/new", {"team_alias": TEAM, "max_budget": daily, "budget_duration": "1d", "models": aliases})
else:
    call("/team/update", {"team_id": team["team_id"], "max_budget": daily, "budget_duration": "1d", "models": aliases})
    old = call(f"/key/list?team_id={team['team_id']}&size=100").get("keys", [])
    if old:
        call("/key/delete", {"keys": old})

keys = {
    alias: call("/key/generate", {
        "team_id": team["team_id"],
        "key_alias": f"warpcore-{alias}",
        "models": [alias],
        "max_budget": cap,
        "budget_duration": "1d",
    })["key"]
    for alias, cap in alias_caps.items()
}
print("GATEWAY_KEYS='" + json.dumps(keys, separators=(",", ":")) + "'")
