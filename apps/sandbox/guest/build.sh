#!/bin/sh
# Builds the guest: kernel, initramfs and a root disk, into $1. Runs as root in a Docker build stage.
set -eu
OUT=$1
SRC=$(dirname "$0")
R=/rootfs
mkdir -p "$OUT" "$R/etc/apk" "$R/opt"

KVER=$(ls /lib/modules | head -n 1)
mkinitfs -o "$OUT/initramfs" -F "base ext4 virtio" "$KVER"
cp /boot/vmlinuz-virt "$OUT/vmlinuz"

cp /etc/apk/repositories "$R/etc/apk/repositories"
cp -r /etc/apk/keys "$R/etc/apk/keys"
apk add --no-cache --root "$R" --initdb alpine-baselayout busybox busybox-binsh musl coreutils \
  nodejs npm git curl ca-certificates bash libstdc++ ripgrep procps
cp -r /lib/modules "$R/lib/modules"

# Pinned, and upgraded only on purpose: the adapter reads this version's stream.
npm install -g --silent --prefix "$R/usr/local" @anthropic-ai/claude-code@2.1.319
# On trial, behind its own engine id. Read at this version before it went in; it has no install scripts, and none run.
npm install -g --silent --ignore-scripts --prefix "$R/usr/local" @nanocollective/nanocoder@1.32.0
# dec-05's second engine, behind its own id. Read at this version; no install scripts, and its musl binary comes as
# an optional dependency. It needs the gateway's /v1/responses, which the sandbox's route has to allow.
npm install -g --silent --ignore-scripts --prefix "$R/usr/local" @openai/codex@0.167.0
# Repos that use pnpm. It switches itself to a repo's own packageManager version, through the npm mirror.
npm install -g --silent --prefix "$R/usr/local" pnpm@10.28.0

install -m 755 "$SRC/init.sh" "$R/sbin/wc-init"
install -m 644 "$SRC/agent.mjs" "$R/opt/agent.mjs"

# Commands run as this user. Root in the guest keeps the channel to the manager to itself.
echo "task:x:1000:1000:task:/home/task:/bin/bash" >> "$R/etc/passwd"
echo "task:x:1000:" >> "$R/etc/group"
mkdir -p "$R/home/task" "$R/work"
# The repo is a disk of its own. With no pnpm store on that disk, pnpm makes one at its root, which is the repo,
# and the store lands in the task's diff. Here it's copied from instead of hard-linked: slower, but outside.
# In pnpm's own config, because npm warns about a pnpm setting in its environment on every command.
mkdir -p "$R/home/task/.config/pnpm"
printf 'store-dir=/home/task/.local/share/pnpm/store\n' > "$R/home/task/.config/pnpm/rc"
chown -R 1000:1000 "$R/home/task"

# Without these, git waits about 5 s on DNS the guest doesn't have, looking up its own name.
echo sandbox > "$R/etc/hostname"
printf '127.0.0.1 localhost sandbox\n' > "$R/etc/hosts"
printf '[user]\n\tname = Warpcore task\n\temail = task@warpcore.invalid\n[init]\n\tdefaultBranch = main\n' > "$R/etc/gitconfig"

rm -rf "$R/var/cache/apk"
mke2fs -q -t ext4 -d "$R" -F /guest.raw 4G
# qcow2, so the holes stay holes through Docker's layers.
qemu-img convert -f raw -O qcow2 /guest.raw "$OUT/guest.qcow2"
rm -rf /guest.raw "$R"
chmod a+r "$OUT"/*
