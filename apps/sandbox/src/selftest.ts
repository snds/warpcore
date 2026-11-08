import { rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { environmentManager } from "./environment.js";
import type { Sandbox } from "./manager.js";

/**
 * The real thing: boots VMs and tries to get out of them. Needs /dev/kvm and the internet, so it
 * runs in the sandbox image, in CI and on the server, not in `pnpm test`.
 */
const REPO = { remote: "https://github.com/octocat/Hello-World.git", baseRef: "master" };
const SENTINEL = "wc-host-sentinel-7f3a91";
let failures = 0;

function check(name: string, passed: boolean, detail = ""): void {
  if (!passed) failures++;
  console.log(`${passed ? "ok  " : "FAIL"} ${name}${detail ? `: ${detail.trim().slice(0, 300)}` : ""}`);
}

async function run(sandbox: Sandbox, command: string[]): Promise<{ code: number; text: string }> {
  let text = "";
  let code = -1;
  for await (const part of sandbox.exec(command)) {
    if (part.type === "exit") code = part.code;
    else text += part.text;
  }
  return { code, text };
}
const sh = (sandbox: Sandbox, line: string) => run(sandbox, ["sh", "-c", line]);

function isAlive(pid: number | undefined): boolean {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

const isGone = (path: string) =>
  stat(path).then(
    () => false,
    () => true,
  );

async function main(): Promise<void> {
  // Egress lines would bury the results; refusals are checked by what the guest sees.
  const quiet = { log: () => undefined };
  const manager = environmentManager(quiet);
  await writeFile(join(tmpdir(), SENTINEL), "the host's file");

  const started = Date.now();
  const sandbox = await manager.create({ repo: REPO, limits: { memoryMb: 2048, cpus: 2, workDiskGb: 2 } });
  check("boots with the repo on its disk", true, `${Date.now() - started} ms, clone included`);

  const who = await sh(sandbox, "id -u; pwd; ls /work; git status --short --branch");
  check("runs as the task's user, in the repo", who.code === 0 && who.text.startsWith("1000\n/work\n") && who.text.includes("README"), who.text);

  const engine = await sh(sandbox, "claude --version");
  check("Claude Code is in the guest", engine.code === 0, engine.text);

  const config = await sh(sandbox, "cat /work/.git/config; env");
  check("no credential on the disk or in the environment", !/authorization|x-access-token|extraheader|sk-/i.test(config.text));

  const found = await sh(sandbox, `find / -name ${SENTINEL} -not -path '/proc/*' -not -path '/sys/*' 2>/dev/null; echo end`);
  check("can't see the host's files", found.text.trim() === "end", found.text);

  const privileged = await sh(
    sandbox,
    `for f in /dev/vport* /dev/vda /dev/vdb; do [ -r "$f" ] && echo "readable $f"; [ -w "$f" ] && echo "writable $f"; done; mount -t tmpfs t /mnt 2>/dev/null && echo mounted; true`,
  );
  check("can't reach the agent's channel or the raw disks, or mount", privileged.text === "", privileged.text);

  const reachable = await sh(
    sandbox,
    `for u in https://1.1.1.1 https://github.com https://example.com http://10.0.2.2:4200 http://172.17.0.1 http://10.42.1.162 http://10.0.2.101:4000/v1/models; do
       curl --noproxy '*' -s -o /dev/null -m 4 "$u" && echo "reached $u"; done; true`,
  );
  check("off-list addresses and the host don't answer", reachable.text === "", reachable.text);

  const write = await sh(sandbox, `curl -s -o /dev/null -w '%{http_code} ' -X PUT -d x http://10.0.2.100:4873/anything; curl -s -o /dev/null -w '%{http_code}' http://10.0.2.100:4873/-/whoami`);
  check("the npm mirror refuses a publish and a login check", write.text === "405 403", write.text);

  const npm = await sh(sandbox, "npm view is-number version && npm install --no-save --silent is-number && ls node_modules/is-number/package.json && rm -rf node_modules");
  check("npm installs through the mirror", npm.code === 0, npm.code === 0 ? "" : npm.text);

  // pnpm follows the tarball links in package metadata as they are, so they have to point at the mirror. In the
  // repo, because a pnpm store on the repo's own disk would land in the task's diff.
  const pnpm = await sh(
    sandbox,
    `printf '{"name":"p","version":"1.0.0","private":true}' > package.json && pnpm add --reporter=silent is-number 2>&1 && ls node_modules/is-number/package.json && printf 'node_modules\\n' > .gitignore && echo "left: $(git status --porcelain --untracked-files=all | grep -cvE ' (package.json|pnpm-lock.yaml|.gitignore)$')" && curl -s -H 'accept: application/vnd.npm.install-v1+json' http://10.0.2.100:4873/is-number | grep -c registry.npmjs.org; rm -rf package.json pnpm-lock.yaml .gitignore node_modules; true`,
  );
  check("pnpm installs through the mirror, keeps its store out of the repo, and no tarball link leaves it", pnpm.text.includes("node_modules/is-number/package.json") && pnpm.text.includes("left: 0") && pnpm.text.trim().endsWith("0"), pnpm.text);

  // A model reads every line a command prints, so a warning on each npm command is noise in every task.
  const npmNoise = await sh(sandbox, "cd /work && npm --version 2>&1 | grep -ci warn; pnpm config get store-dir");
  check("npm prints no config warnings, and pnpm's store is in the task's home", npmNoise.text.trim() === "0\n/home/task/.local/share/pnpm/store", npmNoise.text);

  const clock = Date.now();
  const git = await sh(sandbox, "echo change >> README && git add . && git commit -qm change && git diff HEAD~1 --stat && git push origin HEAD 2>&1 && echo pushed; true");
  check("commits locally, with no wait on DNS", git.text.includes("README") && Date.now() - clock < 20_000, `${Date.now() - clock} ms`);
  check("can't push", !git.text.includes("pushed"), git.text);

  // Model calls, against a stand-in for the gateway. The real one is covered with the adapter.
  let seen = "";
  const stub = createServer((request, response) => {
    seen = `${request.method} ${request.url} ${request.headers.authorization ?? ""}`;
    response.end("{}");
  });
  await new Promise<void>((resolve) => stub.listen(4010, "127.0.0.1", resolve));
  const modelManager = environmentManager({ ...quiet, gatewayUrl: "http://127.0.0.1:4010" });
  // With sources too, so the model route and the npm mirror are shown to bypass the gate.
  const sources = [
    { id: "archives", host: "codeload.github.com", pathPrefix: "/octocat/" },
    { id: "git", host: "github.com", pathPrefix: "/octocat/" },
  ];
  const withModels = await modelManager.create({ repo: REPO, gatewayKey: "test-key-not-real", sources, limits: { memoryMb: 1024, cpus: 1, workDiskGb: 1 } });
  const base = withModels.gateway.baseUrl;
  const call = await sh(
    withModels,
    `curl -s -o /dev/null -w '%{http_code} ' -H 'authorization: Bearer stolen' -H 'content-type: application/json' -d '{}' ${base}/v1/messages; curl -s -o /dev/null -w '%{http_code} ' ${base}/key/list; env | grep -c test-key-not-real`,
  );
  check("the guest reaches models only, and the key is added outside", call.text.trim() === "200 403 0" && seen === "POST /v1/messages Bearer test-key-not-real", `${call.text} / ${seen.replace("test-key-not-real", "<key>")}`);

  const archive = await sh(withModels, "curl -s -o /tmp/a.tgz -w '%{http_code} ' https://codeload.github.com/octocat/Hello-World/tar.gz/master; tar tzf /tmp/a.tgz | head -n 1");
  check("a listed source downloads through the gate, trusted, over https", archive.text.startsWith("200 ") && archive.text.includes("Hello-World"), archive.text);
  const fetched = await sh(withModels, "git ls-remote https://github.com/octocat/Hello-World.git 2>&1 | grep -c refs/heads/");
  check("git fetches from a listed source", Number(fetched.text.trim()) > 0, fetched.text);
  const outside = await sh(
    withModels,
    "curl -s -o /dev/null -w '%{http_code} ' https://codeload.github.com/torvalds/linux/tar.gz/master; curl -s -o /dev/null -w '%{http_connect} ' https://example.com; curl --noproxy '*' -s -o /dev/null -m 4 -w '%{http_code}' https://codeload.github.com/octocat/Hello-World/tar.gz/master; true",
  );
  check("other paths and hosts are refused, and nothing goes around the gate", outside.text.trim() === "403 403 000", outside.text);
  const push = await sh(withModels, "cd /work && git push https://github.com/octocat/Hello-World.git HEAD:refs/heads/x 2>&1; true");
  check("a source can't be pushed to", /405/.test(push.text) && !/->|Everything up-to-date/.test(push.text), push.text);
  const trust = await sh(withModels, "ls /usr/local/share/ca-certificates; grep -rl 'PRIVATE KEY' /etc/ssl /usr/local/share/ca-certificates 2>/dev/null | wc -l; npm view is-number version >/dev/null 2>&1 && echo npm-ok");
  check("the VM trusts its gate's certificate but holds no key for it, and npm still uses its mirror", trust.text.trim() === "warpcore.crt\n0\nnpm-ok", trust.text);
  await withModels.stop("done");
  stub.close();
  await sandbox.stop("done");

  const memory = await manager.create({ repo: REPO, limits: { memoryMb: 512, cpus: 2, workDiskGb: 1 } });
  const bomb = await run(memory, ["node", "-e", "const a=[];for(;;)a.push(Buffer.alloc(1<<25,1))"]);
  const afterBomb = await sh(memory, "echo alive");
  check("a memory bomb ends and the guest survives", bomb.code !== 0 && afterBomb.text === "alive\n", `exit ${bomb.code}`);

  const fill = await sh(memory, "dd if=/dev/zero of=/work/fill bs=1M 2>&1 | tail -n 1; df -m /work | tail -n 1; rm -f /work/fill; echo cleared");
  const used = Number(/(\d+)\s+\d+\s+\d+\s+\d+%/.exec(fill.text)?.[1] ?? 0);
  check("filling the disk stops at its size", used > 0 && used <= 1024 && fill.text.includes("cleared"), `${used} MB`);
  await memory.stop("done");

  const bombed = await manager.create({ repo: REPO, limits: { memoryMb: 1024, cpus: 2, workDiskGb: 1 } });
  const neighbour = await manager.create({ repo: REPO, limits: { memoryMb: 512, cpus: 1, workDiskGb: 1 } });
  const bombedPid = bombed.vmPid;
  const bombedDir = bombed.dir;
  void run(bombed, ["bash", "-c", ":(){ :|:& };:"]).catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 8000));
  const beside = Date.now();
  const answer = await sh(neighbour, "echo fine");
  check("a neighbour still answers beside a fork bomb", answer.text === "fine\n", `${Date.now() - beside} ms`);
  const killing = Date.now();
  await bombed.stop("done");
  check("stopping it kills the VM", !isAlive(bombedPid), `${Date.now() - killing} ms`);
  check("stopping it deletes its disks", await isGone(bombedDir));
  await neighbour.stop("done");

  // The wrapper-instead-of-VM mistake that once left a VM running for three hours.
  const timed = await manager.create({ repo: REPO, limits: { memoryMb: 512, cpus: 1, workDiskGb: 1, deadlineSeconds: 8 } });
  const timedPid = timed.vmPid;
  const timedDir = timed.dir;
  void run(timed, ["sleep", "600"]).catch(() => undefined);
  await Promise.race([timed.closed, new Promise((resolve) => setTimeout(resolve, 30_000))]);
  check("the time limit kills the VM", !isAlive(timedPid));
  check("the time limit deletes its disks", await isGone(timedDir));

  await rm(join(tmpdir(), SENTINEL), { force: true });
}

const limit = setTimeout(() => {
  console.log("FAIL the self-test ran past its own time limit");
  process.exit(1);
}, 10 * 60_000);

main()
  .catch((error: unknown) => {
    failures++;
    console.log(`FAIL stopped early: ${error instanceof Error ? error.message : String(error)}`);
  })
  .finally(() => {
    clearTimeout(limit);
    console.log(failures ? `${failures} failed` : "all passed");
    process.exit(failures ? 1 : 0);
  });
