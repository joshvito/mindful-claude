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

export function deleteSession(dataDir: string, id: string): void {
  rmSync(sessionPath(dataDir, id), { force: true });
}

export function countActiveSessions(dataDir: string, now: number, windowMs: number): number {
  let names: string[];
  try {
    names = readdirSync(sessionsDir(dataDir));
  } catch {
    return 0;
  }
  let count = 0;
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    const state = readSession(dataDir, name.slice(0, -".json".length));
    if (state && now - state.lastActiveAt <= windowMs) count++;
  }
  return count;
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
