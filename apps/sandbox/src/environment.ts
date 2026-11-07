import { type ManagerOptions, SandboxManager, realPlatform } from "./manager.js";

/** Settings come from the environment, in the image's own layout. */
export function environmentManager(overrides: Partial<ManagerOptions> = {}): SandboxManager {
  const image = process.env.SANDBOX_IMAGE_DIR ?? "/opt/guest";
  return new SandboxManager({
    root: process.env.SANDBOX_ROOT ?? "/var/lib/warpcore-sandboxes",
    image: { kernel: `${image}/vmlinuz`, initrd: `${image}/initramfs`, rootDisk: `${image}/guest.qcow2` },
    maxRunning: Number(process.env.SANDBOX_MAX_RUNNING ?? 4),
    ...(process.env.GATEWAY_URL ? { gatewayUrl: process.env.GATEWAY_URL } : {}),
    platform: realPlatform(process.env.SANDBOX_GIT_TOKEN || undefined),
    ...overrides,
  });
}
