import { join } from "node:path";
import type { Limits } from "./limits.js";

export type GuestImage = { kernel: string; initrd: string; rootDisk: string };

/** Where the guest finds what it's allowed to reach. Nothing else on its network answers. */
export const NPM_MIRROR = { address: "10.0.2.100", port: 4873 };
export const MODEL_ROUTE = { address: "10.0.2.101", port: 4000 };
/** The gate to the sources a task's user listed. Only there when they listed some. */
export const GATE = { address: "10.0.2.102", port: 3128 };

/**
 * `elevateprivileges=deny` isn't here because it breaks `guestfwd=cmd:`, resetting every connection
 * (tested on Unraid). QEMU runs with no capabilities and no-new-privileges, so it can't raise them anyway.
 */
export const QEMU_LOCKDOWN = "on,obsolete=deny,resourcecontrol=deny";

export const socketsIn = (dir: string) => ({
  agent: join(dir, "agent.sock"),
  npm: join(dir, "npm.sock"),
  gateway: join(dir, "gateway.sock"),
  gate: join(dir, "gate.sock"),
});

function forward(route: { address: string; port: number }, socket: string): string {
  return `guestfwd=tcp:${route.address}:${route.port}-cmd:socat - UNIX-CONNECT:${socket}`;
}

/** `dir` is made by the manager from a random id, so it has no comma for QEMU to misread. */
export function qemuArgs(input: { dir: string; image: GuestImage; limits: Limits; models: boolean; gate?: boolean; accel?: string }): string[] {
  const { dir, image, limits, models } = input;
  const sockets = socketsIn(dir);
  const network = [
    "user,id=n0,restrict=on,ipv6=off",
    forward(NPM_MIRROR, sockets.npm),
    ...(models ? [forward(MODEL_ROUTE, sockets.gateway)] : []),
    ...(input.gate ? [forward(GATE, sockets.gate)] : []),
  ].join(",");
  return [
    "-accel", input.accel ?? "kvm",
    "-cpu", "host",
    "-M", "q35",
    "-m", String(limits.memoryMb),
    "-smp", String(limits.cpus),
    "-nodefaults",
    "-no-user-config",
    "-no-reboot",
    "-display", "none",
    "-serial", "stdio",
    "-sandbox", QEMU_LOCKDOWN,
    "-kernel", image.kernel,
    "-initrd", image.initrd,
    "-append", "console=ttyS0 quiet loglevel=1 panic=1 root=/dev/vda rootfstype=ext4 rw init=/sbin/wc-init modules=virtio_pci,virtio_blk,ext4",
    "-drive", `format=qcow2,file=${join(dir, "root.qcow2")},if=none,id=root,cache=none,aio=threads`,
    "-device", "virtio-blk-pci,drive=root",
    "-drive", `format=raw,file=${join(dir, "work.img")},if=none,id=work,cache=none,aio=threads`,
    "-device", "virtio-blk-pci,drive=work",
    "-netdev", network,
    "-device", "virtio-net-pci,netdev=n0",
    "-device", "virtio-serial-pci",
    "-chardev", `socket,id=agent,path=${sockets.agent},server=on,wait=off`,
    "-device", "virtserialport,chardev=agent,name=warpcore.agent",
  ];
}
