# mindful

A Claude Code plugin that nudges you, the human, at the moments AI coding wears you down. Claude does not see the nudges. They run on triggers, not willpower.

Based on Marina Wyss's [Why You Hate AI Coding (And What To Do About It)](https://www.marinawyss.com/blog/ai-coding-burnout-brain-fry), which builds on Lewis Bates's [AIM (Awareness In Motion)](https://lewisbates.net/aim) framework.

## Requirements

Node 22.18 or later (runs `.ts` directly).

## Install

```
/plugin marketplace add joshvito/mindful-claude
/plugin install mindful@mindful-claude
```

Plugins load at session start, so open a new session after installing.

## Getting started

1. Start a session. The three-breath check-in and the intention questions appear.
2. Run `/mindful:intention <who benefits> | <the standard you'll hold>`. The plugin confirms it.
3. Ask Claude to push or open a PR. The permission prompt shows your intention.
4. Run `/mindful:park <where you are, what's next>`, then quit. The note appears at the next session start in that directory.
5. Wait on a task that runs 3+ minutes. A short check-in appears when it finishes.

Change settings with `/plugin configure mindful@mindful-claude`. Get updates with `/plugin marketplace update mindful-claude`.

## What fires when

| Moment | What you get |
|---|---|
| Session start (startup, resume, clear) | Three breaths (body, head, mood), the intention question, any parked note for this repo, and a warning when too many sessions are active |
| Stop after a turn of 3+ minutes | "Before you read this: three breaths..." Shorter turns stay silent |
| `git push`, `gh pr create`, `az repos pr create` (Bash or PowerShell) | "Would I put my name on this?" with your intention, per `ship_gate` |
| Session end | Marks the session ended, so it stops counting as active. `--resume` brings back its intention |

Commands (user-invoked only). The hook records intentions and notes directly, so no shell command or permission prompt is involved:

- `/mindful:intention <who benefits> | <standard>` records your intention for the session and tells Claude.
- `/mindful:checkin` shows the questions and your intention. Writes nothing.
- `/mindful:park <note>` saves a ready-to-resume note, shown once at the next session start in that directory. With no note, Claude drafts one for you to rewrite and save.

## Settings

- `ship_gate`: `ask` (default, confirm prompt), `notice` (message only), `off`. `ask` prompts even when the command is allow-listed. In headless `claude -p` runs nobody can answer, so the push is denied: use `notice` there.
- `max_sessions`: warn at session start when this many sessions were active in the last 20 minutes. Default 3. An invalid value falls back to 3.

Hooks fire only on the main session, not subagents.

## State

Under `${CLAUDE_PLUGIN_DATA}`: one `sessions/<session_id>.json` per session, removed after 7 idle days, and `notes/<sha1(cwd)>.md` per directory. Nothing is written to your repo.

## Test

```
npm install
npm run typecheck
npm test
```
