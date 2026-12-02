import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

/**
 * deploy/wait-healthy.sh and the unhealthy branches of deploy/deploy.sh (ADR 0041), run against a fake `docker`
 * and `git` on PATH: no Docker daemon, no network, no repository needed.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A fake docker: health answers come from $FAKE/health, one line per poll (the last line repeats); calls go to $FAKE/calls. */
const FAKE_DOCKER = `#!/usr/bin/env bash
echo "docker $*" >> "$FAKE/calls"
case "$*" in
  *State.Health*)
    n=$(cat "$FAKE/polls" 2>/dev/null || echo 0); n=$((n + 1)); echo "$n" > "$FAKE/polls"
    line=$(sed -n "\${n}p" "$FAKE/health"); [ -n "$line" ] || line=$(tail -n 1 "$FAKE/health")
    [ "$line" = missing ] && exit 1
    echo "$line" ;;
  "inspect -f {{.Image}} cagar") echo sha256:0ld ;;
  *) exit 0 ;;
esac
`;

/** A fake git: a clean tree, HEAD 1111111, an empty archive, and deploy/compose.yaml only at commit 0ld0000. */
const FAKE_GIT = `#!/usr/bin/env bash
echo "git $*" >> "$FAKE/calls"
[ "$1" = -C ] && shift 2
case "$1" in
  status) ;;
  rev-parse) echo 1111111 ;;
  archive) tar -c -f - -T /dev/null ;;
  show) [ "$2" = 0ld0000:deploy/compose.yaml ] || exit 128; printf 'name: cagar\\n# the old healthcheck\\n' ;;
  *) exit 1 ;;
esac
`;

function fakeBin(health: string[]): string {
  const fake = mkdtempSync(join(tmpdir(), "cagar-health-"));
  dirs.push(fake);
  mkdirSync(join(fake, "bin"));
  for (const [name, body] of [["docker", FAKE_DOCKER], ["git", FAKE_GIT], ["getent", "#!/bin/sh\nexit 0\n"]] as const) {
    writeFileSync(join(fake, "bin", name), body);
    chmodSync(join(fake, "bin", name), 0o755);
  }
  writeFileSync(join(fake, "health"), health.join("\n") + "\n");
  return fake;
}

function run(fake: string, cmd: string, args: string[], env: Record<string, string> = {}) {
  const r = spawnSync("bash", [cmd, ...args], {
    encoding: "utf8",
    timeout: 20_000,
    env: { ...process.env, PATH: `${join(fake, "bin")}:${process.env.PATH}`, FAKE: fake, WAIT_STEP_S: "0", ...env },
  });
  const calls = (() => {
    try {
      return readFileSync(join(fake, "calls"), "utf8");
    } catch {
      return "";
    }
  })();
  return { status: r.status, out: r.stdout + r.stderr, calls };
}

const WAIT = join(ROOT, "deploy/wait-healthy.sh");

describe("deploy/wait-healthy.sh", () => {
  it("returns 0 and the seconds waited once the check is healthy", () => {
    const fake = fakeBin(["running starting", "running starting", "running healthy"]);
    const r = run(fake, WAIT, ["cagar", "60"]);
    expect(r.status).toBe(0);
    expect(r.out).toMatch(/^healthy after \d+ s$/m);
    expect(readFileSync(join(fake, "polls"), "utf8").trim()).toBe("3");
  });

  it("returns 1 when the check is still starting at the limit", () => {
    const fake = fakeBin(["running starting"]);
    const r = run(fake, WAIT, ["cagar", "1"], { WAIT_STEP_S: "0.2" });
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/^not healthy after \d+ s \(running starting\)$/m);
  });

  it("returns 1 at once on unhealthy, a stopped container or a missing one", () => {
    for (const state of ["running unhealthy", "exited starting", "missing"]) {
      const fake = fakeBin([state]);
      const r = run(fake, WAIT, ["cagar", "60"]);
      expect(r.status, state).toBe(1);
      expect(r.out).toContain("not healthy after");
      if (state !== "missing") expect(readFileSync(join(fake, "polls"), "utf8").trim()).toBe("1");
    }
  });
});

/** deploy.sh and wait-healthy.sh copied into a scratch repository layout with a fake hos.env. */
function scratchDeploy(fake: string): string {
  const repo = join(fake, "repo");
  mkdirSync(join(repo, "deploy"), { recursive: true });
  mkdirSync(join(repo, "state/deploy"), { recursive: true });
  for (const f of ["deploy.sh", "wait-healthy.sh", "compose.yaml", "traefik.yaml.tmpl"]) {
    copyFileSync(join(ROOT, "deploy", f), join(repo, "deploy", f));
  }
  writeFileSync(
    join(repo, "deploy/hos.env"),
    [
      "CAGAR_DOMAIN=example.test",
      "CAGAR_PROXY_NETWORK=proxy",
      "PROXY_CONTAINER=proxy",
      "PROXY_DYNAMIC_DIR=/dynamic",
      "CERT_RESOLVER=le",
      'CAGAR_ROBOTS="noindex"',
      "BUILD_CMD=true",
      "MIN_FREE_GB=0",
    ].join("\n") + "\n",
  );
  writeFileSync(join(repo, "state/deploy/CURRENT_TAG"), "0ld0000-202601010000\n");
  return repo;
}

describe("deploy/deploy.sh when the new container is not healthy", () => {
  it("rolls back at once, with the previous commit's compose file, and stops if that is not healthy either", () => {
    const fake = fakeBin(["running unhealthy"]);
    const repo = scratchDeploy(fake);
    const r = run(fake, join(repo, "deploy/deploy.sh"), [], { HEALTH_WAIT_S: "5" });
    expect(r.status).toBe(1);
    const ups = r.calls.split("\n").filter((l) => / up -d /.test(l));
    expect(ups).toHaveLength(2);
    expect(ups[0]).toContain("-f compose.yaml");
    expect(ups[1]).toContain("-f ../state/deploy/compose-rollback.yaml --project-directory .");
    expect(r.calls).toContain("git -C .. show 0ld0000:deploy/compose.yaml");
    expect(readFileSync(join(repo, "state/deploy/compose-rollback.yaml"), "utf8")).toContain("the old healthcheck");
    // Neither the rollback holder nor the public checks are reached.
    expect(r.calls).not.toMatch(/docker (create|rm|rmi) /);
    const log = readFileSync(join(repo, "state/deploy/HISTORY.log"), "utf8").trim().split("\n");
    expect(log).toHaveLength(2);
    expect(log[0]).toMatch(/^\S+Z deploy 1111111-\d{12} healthy_s=- rollback$/);
    expect(log[1]).toMatch(/^\S+Z rollback 0ld0000-202601010000 healthy_s=- failed$/);
  });

  it("rolls back with the current compose file and a warning when the previous commit is unknown", () => {
    const fake = fakeBin(["running unhealthy"]);
    const repo = scratchDeploy(fake);
    writeFileSync(join(repo, "state/deploy/PREVIOUS_TAG"), "9999999-202601010000\n");
    const r = run(fake, join(repo, "deploy/deploy.sh"), ["--rollback"]);
    expect(r.status).toBe(1);
    expect(r.out).toContain("WARNING: commit 9999999 not found");
    expect(r.calls).toMatch(/docker compose -f compose\.yaml .* up -d --force-recreate cagar/);
  });
});
