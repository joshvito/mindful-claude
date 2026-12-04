import type { Intention } from "./state.ts";

export const BREATHS =
  "Three breaths. Body: Am I tense? Is my jaw clenched, or are my shoulders up by my ears? " +
  "Head: Is my head clear or scattered? " +
  "Mood: What's my mood right now: curious, impatient, annoyed?";

const INTENTION_PROMPT =
  "Who actually benefits from this work? What standard do you care about holding? (/mindful:intention)";

export const messages = {
  sessionStart: (opts: { note?: string; sessions?: { count: number; max: number } }): string => {
    const lines = [BREATHS, INTENTION_PROMPT];
    if (opts.note) lines.push(`Where you left off:\n${opts.note.trim()}`);
    if (opts.sessions) {
      lines.push(
        `${opts.sessions.count} sessions active (limit ${opts.sessions.max}). Past about four parallel chunks, productivity drops. Slow down ~10% and park one (/mindful:park).`,
      );
    }
    return lines.join("\n\n");
  },
  intentionSet: (intention: Intention): string =>
    `Intention recorded. For: ${intention.beneficiary}. Standard: ${intention.standard}.`,
  parked: "Ready-to-resume note saved. It shows at the next session start here.",
  longTurn: "Before you read this: three breaths. Body, Head, Mood. Then actually read the diff.",
  shipReason: (intention?: Intention): string =>
    intention
      ? `Would I put my name on this? Intention: ${intention.beneficiary} / ${intention.standard}`
      : "Would I put my name on this?",
};
