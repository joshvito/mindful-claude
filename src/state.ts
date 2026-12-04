import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export type Intention = { beneficiary: string; standard: string; setAt: number };

export type SessionState = {
  cwd: string;
  startedAt: number;
  lastActiveAt: number;
  turnStartedAt?: number;
  intention?: Intention;
  endedAt?: number;
};

const sessionsDir = (dataDir: string) => join(dataDir, "sessions");
const sessionPath = (dataDir: string, id: string) => join(sessionsDir(dataDir), `${id}.json`);

export function notePath(dataDir: string, cwd: string): string {
  const key = process.platform === "win32" ? resolve(cwd).toLowerCase() : resolve(cwd);
  return join(dataDir, "notes", `${createHash("sha1").update(key).digest("hex")}.md`);
}

export function readSession(dataDir: string, id: string): SessionState | undefined {
  try {
    return JSON.parse(readFileSync(sessionPath(dataDir, id), "utf8")) as SessionState;
  } catch {
    return undefined;
  }
}

export function writeSession(dataDir: string, id: string, state: SessionState): void {
  mkdirSync(sessionsDir(dataDir), { recursive: true });
  const file = sessionPath(dataDir, id);
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(state));
  renameSync(tmp, file);
}

function listSessions(dataDir: string): [string, SessionState | undefined][] {
  let names: string[];
  try {
    names = readdirSync(sessionsDir(dataDir));
  } catch {
    return [];
  }
  return names
    .filter((name) => name.endsWith(".json"))
    .map((name) => {
      const id = name.slice(0, -".json".length);
      return [id, readSession(dataDir, id)];
    });
}

export function countActiveSessions(dataDir: string, now: number, windowMs: number): number {
  return listSessions(dataDir).filter(
    ([, state]) => state && state.endedAt === undefined && now - state.lastActiveAt <= windowMs,
  ).length;
}

export function pruneSessions(dataDir: string, now: number, maxIdleMs: number): void {
  for (const [id, state] of listSessions(dataDir)) {
    if (!state || now - state.lastActiveAt > maxIdleMs) rmSync(sessionPath(dataDir, id), { force: true });
  }
}

export function readNote(dataDir: string, cwd: string): string | undefined {
  try {
    return readFileSync(notePath(dataDir, cwd), "utf8");
  } catch {
    return undefined;
  }
}

export function writeNote(dataDir: string, cwd: string, note: string): void {
  const file = notePath(dataDir, cwd);
  mkdirSync(join(dataDir, "notes"), { recursive: true });
  writeFileSync(file, note);
}

export function deleteNote(dataDir: string, cwd: string): void {
  rmSync(notePath(dataDir, cwd), { force: true });
}
