# Writes openhands-requirements.txt. Run it outside the OpenHands checkout, with -I, passing its uv.lock as a path.
"""Hashed requirements for some packages' closure in a uv.lock, for one target: CPython 3.12, Linux x86_64, musl.
Usage: python -I openhands-lock.py <uv.lock> <root> [<root> ...] > requirements.txt"""
import sys
import tomllib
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
        found = [p for p in found if ok(p.get("resolution-markers", [None])[0] if p.get("resolution-markers") else None)] or found
    return found[0]


chosen = {}
todo = [(root, ()) for root in sys.argv[2:]]
while todo:
    name, extras = todo.pop()
    package = pick(name)
    key = package["name"]
    seen = chosen.get(key)
    if seen is not None and set(extras) <= seen:
        continue
    chosen[key] = (seen or set()) | set(extras)
    deps = list(package.get("dependencies", []))
    for extra in extras:
        deps += package.get("optional-dependencies", {}).get(extra, [])
    for dep in deps:
        if ok(dep.get("marker")):
            todo.append((dep["name"], tuple(dep.get("extra", []))))

for name in sorted(chosen):
    package = pick(name)
    files = [f for f in package.get("wheels", []) if "musllinux" in f["url"] and "x86_64" in f["url"] and ("cp312" in f["url"] or "abi3" in f["url"])]
    files = files or [f for f in package.get("wheels", []) if f["url"].endswith("-none-any.whl")]
    files = files or ([package["sdist"]] if "sdist" in package else [])
    if not files:
        sys.exit(f"no file for {name}")
    hashes = " ".join(f"--hash={f['hash']}" for f in files)
    kind = "sdist" if files[0] is package.get("sdist") else "wheel"
    print(f"{name}=={package['version']} {hashes}  # {kind}")
