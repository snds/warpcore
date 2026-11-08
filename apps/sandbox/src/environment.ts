import { MalwareIndex } from "./advisories.js";
import { type ManagerOptions, SandboxManager, realPlatform } from "./manager.js";
import { NpmPolicy } from "./npm-policy.js";

const log = (line: object) => console.log(JSON.stringify(line));

/** The malware list, kept apart from the sandboxes' disks, which are emptied on start. */
export function environmentMalware(): MalwareIndex {
  return new MalwareIndex({ dir: process.env.SANDBOX_ADVISORIES_DIR ?? "/var/lib/warpcore-advisories", log });
}

export function environmentPolicy(malware: MalwareIndex): NpmPolicy {
  const hours = Number(process.env.SANDBOX_MIN_RELEASE_AGE_HOURS ?? 48);
  return new NpmPolicy({ malware, minReleaseAgeMs: (Number.isFinite(hours) && hours >= 0 ? hours : 48) * 3_600_000 });
}

/** Settings come from the environment, in the image's own layout. */
export function environmentManager(overrides: Partial<ManagerOptions> = {}): SandboxManager {
  const image = process.env.SANDBOX_IMAGE_DIR ?? "/opt/guest";
  return new SandboxManager({
    root: process.env.SANDBOX_ROOT ?? "/var/lib/warpcore-sandboxes",
    image: { kernel: `${image}/vmlinuz`, initrd: `${image}/initramfs`, rootDisk: `${image}/guest.qcow2` },
    maxRunning: Number(process.env.SANDBOX_MAX_RUNNING ?? 4),
    ...(process.env.GATEWAY_URL ? { gatewayUrl: process.env.GATEWAY_URL } : {}),
    platform: realPlatform(process.env.SANDBOX_GIT_TOKEN || undefined),
    // An index that's never started has nothing in it, so tarballs are refused rather than let through unchecked.
    npmPolicy: overrides.npmPolicy ?? environmentPolicy(environmentMalware()),
    ...overrides,
  });
}
