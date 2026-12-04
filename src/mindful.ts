import { readFileSync } from "node:fs";
import { messages } from "./messages.ts";
import {
  countActiveSessions,
  deleteNote,
  deleteSession,
  readNote,
  readSession,
  writeNote,
  writeSession,
} from "./state.ts";
import type { SessionState } from "./state.ts";

const CONFIG = { longTurnMinutes: 3, activeWindowMinutes: 20 };
const MIN = 60_000;

type ShipGate = "ask" | "notice" | "off";

type HookInput = {
  sessionId: string;
  cwd: string;
  source?: string;
  toolName?: string;
  command?: string;
  stopHookActive: boolean;
};

type Env = { dataDir: string; maxSessions: number; shipGate: ShipGate };

const SHIP_COMMAND =
  /(?:^|[;&|(\n])\s*(?:[A-Za-z_]\w*=\S*\s+)*(?:git\s+(?:-C\s+\S+\s+|-\S+\s+)*push|gh\s+pr\s+create|az\s+repos\s+pr\s+create)(?=[\s;&|)]|$)/;

const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

function parseEnv(): Env | undefined {
  const dataDir = str(process.env.CLAUDE_PLUGIN_DATA);
  if (!dataDir) return undefined;
  const rawMax = process.env.CLAUDE_PLUGIN_OPTION_MAX_SESSIONS;
  const max = rawMax !== undefined && /^\d+$/.test(rawMax.trim()) ? Number(rawMax) : 0;
  const rawGate = process.env.CLAUDE_PLUGIN_OPTION_SHIP_GATE;
  const shipGate: ShipGate = rawGate === "notice" || rawGate === "off" ? rawGate : "ask";
  return { dataDir, maxSessions: max > 0 ? max : 3, shipGate };
}

function parseStdin(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

// Returns undefined for malformed input and for subagent calls.
function parseHookInput(json: unknown): HookInput | undefined {
  if (typeof json !== "object" || json === null) return undefined;
  const o = json as Record<string, unknown>;
  if (o.agent_id !== undefined) return undefined;
  const sessionId = str(o.session_id);
  const cwd = str(o.cwd);
  if (!sessionId || !cwd || !/^[\w-]+$/.test(sessionId)) return undefined;
  const toolInput = typeof o.tool_input === "object" && o.tool_input !== null ? (o.tool_input as Record<string, unknown>) : {};
  return {
    sessionId,
    cwd,
    source: str(o.source),
    toolName: str(o.tool_name),
    command: str(toolInput.command),
    stopHookActive: o.stop_hook_active === true,
  };
}

const emit = (out: object) => process.stdout.write(JSON.stringify(out));

function ensureSession(env: Env, input: HookInput, now: number): SessionState {
  return (
    readSession(env.dataDir, input.sessionId) ?? { cwd: input.cwd, startedAt: now, lastActiveAt: now }
  );
}

function sessionStart(env: Env, input: HookInput, now: number) {
  const prior = input.source === "resume" ? readSession(env.dataDir, input.sessionId) : undefined;
  writeSession(env.dataDir, input.sessionId, {
    cwd: input.cwd,
    startedAt: prior?.startedAt ?? now,
    lastActiveAt: now,
    intention: prior?.intention,
  });
  const count = countActiveSessions(env.dataDir, now, CONFIG.activeWindowMinutes * MIN);
  const note = readNote(env.dataDir, input.cwd);
  if (note !== undefined) deleteNote(env.dataDir, input.cwd);
  emit({
    systemMessage: messages.sessionStart({
      note,
      sessions: count >= env.maxSessions ? { count, max: env.maxSessions } : undefined,
    }),
  });
}

function promptSubmit(env: Env, input: HookInput, now: number) {
  const state = ensureSession(env, input, now);
  writeSession(env.dataDir, input.sessionId, { ...state, lastActiveAt: now, turnStartedAt: now });
}

function stop(env: Env, input: HookInput, now: number) {
  const state = readSession(env.dataDir, input.sessionId);
  if (!state || input.stopHookActive) return;
  const { turnStartedAt, ...rest } = state;
  writeSession(env.dataDir, input.sessionId, { ...rest, lastActiveAt: now });
  if (turnStartedAt !== undefined && now - turnStartedAt >= CONFIG.longTurnMinutes * MIN) {
    emit({ systemMessage: messages.longTurn });
  }
}

function preToolUse(env: Env, input: HookInput) {
  if (env.shipGate === "off" || input.toolName !== "Bash" || !input.command) return;
  if (!SHIP_COMMAND.test(input.command)) return;
  const intention = readSession(env.dataDir, input.sessionId)?.intention;
  if (env.shipGate === "notice") {
    emit({ systemMessage: messages.shipReason(intention) });
    return;
  }
  emit({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "ask",
      permissionDecisionReason: messages.shipReason(intention),
    },
  });
}

function setIntention(env: Env, sessionId: string, stdin: unknown, now: number) {
  const o = typeof stdin === "object" && stdin !== null ? (stdin as Record<string, unknown>) : {};
  const beneficiary = str(o.beneficiary);
  const standard = str(o.standard);
  if (!beneficiary || !standard || !/^[\w-]+$/.test(sessionId)) return;
  const state = readSession(env.dataDir, sessionId) ?? {
    cwd: process.cwd(),
    startedAt: now,
    lastActiveAt: now,
  };
  writeSession(env.dataDir, sessionId, { ...state, intention: { beneficiary, standard, setAt: now } });
}

function park(env: Env, sessionId: string, note: string) {
  const state = /^[\w-]+$/.test(sessionId) ? readSession(env.dataDir, sessionId) : undefined;
  if (state && note.trim()) writeNote(env.dataDir, state.cwd, note.trim());
}

function main() {
  const [event, arg] = process.argv.slice(2);
  const env = parseEnv();
  if (!env || !event) return;
  const raw = readFileSync(0, "utf8");
  const now = Date.now();

  if (event === "set-intention" && arg) return setIntention(env, arg, parseStdin(raw), now);
  if (event === "park" && arg) return park(env, arg, raw);

  const input = parseHookInput(parseStdin(raw));
  if (!input) return;
  switch (event) {
    case "session-start":
      return sessionStart(env, input, now);
    case "prompt-submit":
      return promptSubmit(env, input, now);
    case "stop":
      return stop(env, input, now);
    case "pre-tool-use":
      return preToolUse(env, input);
    case "session-end":
      return deleteSession(env.dataDir, input.sessionId);
  }
}

try {
  main();
} catch {
  // A hook must never break Claude's flow.
}
