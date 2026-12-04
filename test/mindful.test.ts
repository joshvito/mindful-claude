import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, existsSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ENTRY = join(import.meta.dirname, "..", "src", "mindful.ts");
let data: string;

beforeEach(() => {
  data = mkdtempSync(join(tmpdir(), "mindful-"));
});
afterEach(() => rmSync(data, { recursive: true, force: true }));

function run(args: string[], stdin: unknown, env: Record<string, string> = {}) {
  const r = spawnSync("node", [ENTRY, ...args], {
    input: typeof stdin === "string" ? stdin : JSON.stringify(stdin),
    encoding: "utf8",
    env: { ...process.env, CLAUDE_PLUGIN_DATA: data, ...env },
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout ? (JSON.parse(r.stdout) as Record<string, any>) : undefined;
}

const hook = (event: string, extra: object = {}, sid = "s1", env: Record<string, string> = {}) =>
  run([event], { session_id: sid, cwd: "/repo", ...extra }, env);

const sessionFile = (sid: string) => join(data, "sessions", `${sid}.json`);
const readState = (sid: string) => JSON.parse(readFileSync(sessionFile(sid), "utf8"));
function seedSession(sid: string, state: object) {
  mkdirSync(join(data, "sessions"), { recursive: true });
  writeFileSync(sessionFile(sid), JSON.stringify({ cwd: "/repo", startedAt: Date.now(), lastActiveAt: Date.now(), ...state }));
}
const ago = (min: number) => Date.now() - min * 60_000;
const bash = (command: string) => ({ tool_name: "Bash", tool_input: { command } });

test("session-start emits a systemMessage with the check-in and creates the session file", () => {
  const out = hook("session-start", { source: "startup" });
  assert.match(out!.systemMessage, /Who actually benefits from this work\?/);
  assert.match(out!.systemMessage, /What standard do you care about holding\?/);
  assert.match(out!.systemMessage, /Am I tense\? Is my jaw clenched, or are my shoulders up by my ears\?/);
  assert.match(out!.systemMessage, /Is my head clear or scattered\?/);
  assert.match(out!.systemMessage, /What's my mood right now: curious, impatient, annoyed\?/);
  assert.equal(readState("s1").cwd, "/repo");
});

test("a parked note appears at the next session start in that repo only", () => {
  hook("prompt-submit", { prompt: "/mindful:park next: wire the retry" }, "s0");
  const other = run(["session-start"], { session_id: "s2", cwd: "/elsewhere", source: "startup" });
  assert.doesNotMatch(other!.systemMessage, /wire the retry/);
  const out = hook("session-start", { source: "startup" }, "s3");
  assert.match(out!.systemMessage, /next: wire the retry/);
});

test("3 fresh sessions trigger the session warning by default; stale ones do not", () => {
  seedSession("a", {});
  seedSession("b", {});
  assert.match(hook("session-start", {}, "c")!.systemMessage, /3 sessions active/);

  rmSync(data, { recursive: true });
  mkdirSync(data);
  seedSession("a", { lastActiveAt: ago(60) });
  seedSession("b", { lastActiveAt: ago(60) });
  assert.doesNotMatch(hook("session-start", {}, "c")!.systemMessage, /sessions active/);
});

test("max_sessions raises the threshold and an invalid value falls back to 3", () => {
  seedSession("a", {});
  seedSession("b", {});
  const five = { CLAUDE_PLUGIN_OPTION_MAX_SESSIONS: "5" };
  assert.doesNotMatch(hook("session-start", {}, "c", five)!.systemMessage, /sessions active/);
  for (const bad of ["abc", "0", "-2", "2.5", ""]) {
    const msg = hook("session-start", {}, "c", { CLAUDE_PLUGIN_OPTION_MAX_SESSIONS: bad })!.systemMessage;
    assert.match(msg, /3 sessions active/, `value ${JSON.stringify(bad)}`);
  }
});

test("stop is silent for a short turn and speaks after a long one", () => {
  seedSession("s1", { turnStartedAt: ago(1) });
  assert.equal(hook("stop"), undefined);
  seedSession("s1", { turnStartedAt: ago(4) });
  assert.match(hook("stop")!.systemMessage, /three breaths/);
  assert.equal(readState("s1").turnStartedAt, undefined);
});

test("prompt-submit starts the turn clock and prints nothing", () => {
  seedSession("s1", { lastActiveAt: ago(10) });
  assert.equal(hook("prompt-submit"), undefined);
  const s = readState("s1");
  assert.ok(Date.now() - s.turnStartedAt < 5000);
  assert.ok(Date.now() - s.lastActiveAt < 5000);
});

const gateEnv = (g: string) => ({ CLAUDE_PLUGIN_OPTION_SHIP_GATE: g });

test("ship gate ask returns an ask decision that includes the intention", () => {
  seedSession("s1", { intention: { beneficiary: "ops team", standard: "no flaky tests", setAt: 1 } });
  const out = hook("pre-tool-use", bash("git push origin main"));
  assert.equal(out!.hookSpecificOutput.permissionDecision, "ask");
  assert.match(out!.hookSpecificOutput.permissionDecisionReason, /Would I put my name on this\?/);
  assert.match(out!.hookSpecificOutput.permissionDecisionReason, /ops team/);
  assert.match(out!.hookSpecificOutput.permissionDecisionReason, /no flaky tests/);
});

test("ship gate notice returns only a systemMessage; off prints nothing", () => {
  const notice = hook("pre-tool-use", bash("gh pr create --fill"), "s1", gateEnv("notice"))!;
  assert.match(notice.systemMessage, /Would I put my name on this\?/);
  assert.equal(notice.hookSpecificOutput, undefined);
  assert.equal(hook("pre-tool-use", bash("git push"), "s1", gateEnv("off")), undefined);
});

test("compound and wrapped ship commands are caught", () => {
  for (const cmd of [
    "cd x && git push",
    "npm test; git push --force",
    "az repos pr create --title t",
    "git -C ../x push",
    "FOO=1 git push",
    "(git push)",
  ]) {
    assert.equal(hook("pre-tool-use", bash(cmd))?.hookSpecificOutput?.permissionDecision, "ask", cmd);
  }
});

test("ship commands run through the PowerShell tool are caught", () => {
  for (const cmd of ["git push", "Set-Location x; git push", "cd x && gh pr create"]) {
    const out = hook("pre-tool-use", { tool_name: "PowerShell", tool_input: { command: cmd } });
    assert.equal(out?.hookSpecificOutput?.permissionDecision, "ask", cmd);
  }
});

test("non-ship commands and lookalikes are untouched", () => {
  for (const cmd of ["git status", "git pushd", "ls", "echo git push", "git log --grep=push", "mygit push"]) {
    assert.equal(hook("pre-tool-use", bash(cmd)), undefined, cmd);
  }
  assert.equal(hook("pre-tool-use", { tool_name: "Read", tool_input: { file_path: "git push" } }), undefined);
});

test("subagent calls (agent_id) are ignored", () => {
  assert.equal(hook("session-start", { agent_id: "sub1" }), undefined);
  assert.equal(existsSync(sessionFile("s1")), false);
  assert.equal(hook("pre-tool-use", { ...bash("git push"), agent_id: "sub1" }), undefined);
});

test("an ended session stops counting as active", () => {
  seedSession("a", {});
  seedSession("b", {});
  hook("session-end", {}, "a");
  assert.doesNotMatch(hook("session-start", { source: "startup" }, "c")!.systemMessage, /sessions active/);
});

test("resuming an ended session keeps its intention; startup and clear reset it", () => {
  hook("session-start", { source: "startup" });
  hook("prompt-submit", { prompt: "/mindful:intention ops team | tests green" });
  hook("session-end");
  hook("session-start", { source: "resume" });
  assert.equal(readState("s1").intention.beneficiary, "ops team");
  hook("session-start", { source: "clear" });
  assert.equal(readState("s1").intention, undefined);
});

test("session files idle for over a week are removed at the next session start", () => {
  seedSession("old", { lastActiveAt: ago(8 * 24 * 60) });
  seedSession("recent", { lastActiveAt: ago(6 * 24 * 60) });
  hook("session-start", { source: "startup" }, "c");
  assert.deepEqual(readdirSync(join(data, "sessions")).sort(), ["c.json", "recent.json"]);
});

test("two sessions never touch each other's file", () => {
  seedSession("a", { intention: { beneficiary: "x", standard: "y", setAt: 1 } });
  const before = readFileSync(sessionFile("a"), "utf8");
  hook("session-start", {}, "b");
  hook("prompt-submit", {}, "b");
  hook("stop", {}, "b");
  assert.equal(readFileSync(sessionFile("a"), "utf8"), before);
});

test("/mindful:intention with both halves is recorded and confirmed to the user", () => {
  const out = hook("prompt-submit", { prompt: '/mindful:intention ops team | tests "green"' });
  assert.match(out!.systemMessage, /ops team/);
  assert.deepEqual(
    { ...readState("s1").intention, setAt: 0 },
    { beneficiary: "ops team", standard: 'tests "green"', setAt: 0 },
  );
});

test("/mindful:intention missing a half records nothing", () => {
  for (const prompt of ["/mindful:intention ops team", "/mindful:intention | tests", "/mindful:intention"]) {
    assert.equal(hook("prompt-submit", { prompt }), undefined, prompt);
    assert.equal(readState("s1").intention, undefined, prompt);
  }
});

test("/mindful:park with no note saves nothing; a lookalike command is ignored", () => {
  hook("prompt-submit", { prompt: "/mindful:park" }, "s0");
  hook("prompt-submit", { prompt: "/mindful:parking lot" }, "s0");
  assert.doesNotMatch(hook("session-start", { source: "startup" }, "s3")!.systemMessage, /Where you left off/);
});

test("bad input or missing config exits 0 with no output", () => {
  for (const ev of ["session-start", "prompt-submit", "stop", "pre-tool-use", "session-end", "bogus"]) {
    assert.equal(run([ev], "not json"), undefined, ev);
    assert.equal(run([ev], { session_id: "../evil", cwd: "/r" }), undefined, ev);
  }
  const r = spawnSync("node", [ENTRY, "session-start"], {
    input: JSON.stringify({ session_id: "s1", cwd: "/r" }),
    encoding: "utf8",
    env: { ...process.env, CLAUDE_PLUGIN_DATA: "" },
  });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "");
});
