import { readFileSync } from "node:fs";
import { messages } from "./messages.ts";
import {
  countActiveSessions,
  deleteNote,
  pruneSessions,
  readNote,
  readSession,
  writeNote,
  writeSession,
} from "./state.ts";
import type { SessionState } from "./state.ts";

const CONFIG = { longTurnMinutes: 3, activeWindowMinutes: 20, pruneAfterDays: 7 };
const MIN = 60_000;

type ShipGate = "ask" | "notice" | "off";

type HookInput = {
  sessionId: string;
  cwd: string;
  source?: string;
  toolName?: string;
  command?: string;
  prompt?: string;
  stopHookActive: boolean;
};

type Env = { dataDir: string; maxSessions: number; shipGate: ShipGate };

const INTENTION_COMMAND = /^\/(?:mindful:)?intention\s+([^|]*?)\s*\|\s*(.*?)\s*$/s;
const PARK_COMMAND = /^\/(?:mindful:)?park\s+(.*?)\s*$/s;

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
    prompt: str(o.prompt),
    stopHookActive: o.stop_hook_active === true,
  };
}

const emit = (out: object) => process.stdout.write(JSON.stringify(out));

function sessionStart(env: Env, input: HookInput, now: number) {
  pruneSessions(env.dataDir, now, CONFIG.pruneAfterDays * 24 * 60 * MIN);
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
  const state: SessionState = readSession(env.dataDir, input.sessionId) ?? {
    cwd: input.cwd,
    startedAt: now,
    lastActiveAt: now,
  };
  const prompt = input.prompt?.trim() ?? "";
  const [, beneficiary, standard] = INTENTION_COMMAND.exec(prompt) ?? [];
  const intention = beneficiary && standard ? { beneficiary, standard, setAt: now } : undefined;
  writeSession(env.dataDir, input.sessionId, {
    ...state,
    intention: intention ?? state.intention,
    lastActiveAt: now,
    turnStartedAt: now,
  });
  if (intention) return emit({ systemMessage: messages.intentionSet(intention) });

  const note = PARK_COMMAND.exec(prompt)?.[1];
  if (note) {
    writeNote(env.dataDir, input.cwd, note);
    emit({ systemMessage: messages.parked });
  }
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
  if (env.shipGate === "off" || !input.command || !SHIP_COMMAND.test(input.command)) return;
  if (input.toolName !== "Bash" && input.toolName !== "PowerShell") return;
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

function sessionEnd(env: Env, input: HookInput, now: number) {
  const state = readSession(env.dataDir, input.sessionId);
  if (state) writeSession(env.dataDir, input.sessionId, { ...state, endedAt: now });
}

function main() {
  const event = process.argv[2];
  const env = parseEnv();
  if (!env || !event) return;
  const raw = readFileSync(0, "utf8");
  const now = Date.now();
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
      return sessionEnd(env, input, now);
  }
}

try {
  main();
} catch {
  // A hook must never break Claude's flow.
}
