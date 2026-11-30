# Writes openhands-requirements.txt. Run it outside the OpenHands checkout, with -I, passing its uv.lock as a path.
"""Hashed requirements for some packages' closure in a uv.lock, for one target: CPython 3.12, Linux x86_64, musl.
Usage: python -I openhands-lock.py <uv.lock> <root> [<root> ...] > requirements.txt

The lock can be the CLI's (where the SDK comes from PyPI) or the SDK repo's own (where the SDK packages are
workspace members). A workspace member has no wheel in the lock, so its published wheel's hash is read from PyPI
for that exact version: the hash still pins the file pip installs."""
import json
import sys
import tomllib
import urllib.request
from pip._vendor.packaging.markers import Marker

ENV = {
    "python_version": "3.12", "python_full_version": "3.12.12", "implementation_name": "cpython",
    "platform_python_implementation": "CPython", "sys_platform": "linux", "platform_system": "Linux",
    "platform_machine": "x86_64", "os_name": "posix", "platform_release": "", "platform_version": "", "extra": "",
}

lock = tomllib.load(open(sys.argv[1], "rb"))
packages = {}
for package in lock["package"]:
    packages.setdefault(package["name"], []).append(package)


def ok(marker, extra=""):
    return not marker or Marker(marker).evaluate({**ENV, "extra": extra})


def pick(name, version=None):
    found = [p for p in packages[name] if version is None or p["version"] == version]
    if len(found) != 1:
        # A package locked at more than one version carries the markers each applies under; keep the one whose
        # markers match this target (any of them), not merely the first listed.
        found = [p for p in found if any(ok(m) for m in p.get("resolution-markers", [None]))] or found
    return found[0]


def from_pypi(name, version):
    """The published wheel for a workspace member, by its exact version."""
    with urllib.request.urlopen(f"https://pypi.org/pypi/{name}/{version}/json", timeout=30) as response:
        urls = json.load(response)["urls"]
    return [{"hash": "sha256:" + u["digests"]["sha256"]} for u in urls if u["filename"].endswith("-none-any.whl")]


chosen = {}
todo = [(root, (), None) for root in sys.argv[2:]]
while todo:
    name, extras, version = todo.pop()
    package = pick(name, version)
    key = (package["name"], package["version"])
    seen = chosen.get(key)
    if seen is not None and set(extras) <= seen:
        continue
    chosen[key] = (seen or set()) | set(extras)
    deps = list(package.get("dependencies", []))
    for extra in extras:
        deps += package.get("optional-dependencies", {}).get(extra, [])
    for dep in deps:
        if ok(dep.get("marker")):
            # uv names the version when the lock holds more than one; follow it.
            todo.append((dep["name"], tuple(dep.get("extra", [])), dep.get("version")))

names = {}
for name, version in chosen:
    names.setdefault(name, []).append(version)
for name, versions in names.items():
    if len(versions) > 1:
        sys.exit(f"{name} resolved to more than one version for this target: {versions}")

for name, version in sorted(chosen):
    package = pick(name, version)
    source = package.get("source", {})
    if "editable" in source or "directory" in source or "virtual" in source:
        files = from_pypi(name, version)
    else:
        files = [f for f in package.get("wheels", []) if "musllinux" in f["url"] and "x86_64" in f["url"] and ("cp312" in f["url"] or "abi3" in f["url"])]
        files = files or [f for f in package.get("wheels", []) if f["url"].endswith("-none-any.whl")]
        files = files or ([package["sdist"]] if "sdist" in package else [])
    if not files:
        sys.exit(f"no file for {name}")
    hashes = " ".join(f"--hash={f['hash']}" for f in files)
    kind = "sdist" if files[0] is package.get("sdist") else "wheel"
    print(f"{name}=={version} {hashes}  # {kind}")
