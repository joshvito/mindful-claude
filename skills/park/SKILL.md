---
name: park
description: Save a ready-to-resume note before leaving unfinished work. It shows at the next session start in this repo.
disable-model-invocation: true
argument-hint: [where you are and what's next]
---

The user's note: $ARGUMENTS

If the note is empty, draft one from this session (where things stand, what is next) and show it to the user. Ask them to confirm or rewrite it, and wait. The note works best in the user's own words, so the draft is only a fallback.

Save the note exactly as the user gave or confirmed it, with no edits:

```bash
CLAUDE_PLUGIN_DATA="${CLAUDE_PLUGIN_DATA}" node "${CLAUDE_PLUGIN_ROOT}/src/mindful.ts" park "${CLAUDE_SESSION_ID}" <<'NOTE'
<the note>
NOTE
```

Reply in one line that it is saved.
