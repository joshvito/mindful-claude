---
name: intention
description: Record who this work is for and the standard you want to hold, for this session.
disable-model-invocation: true
argument-hint: <who benefits> | <standard>
---

The user's input: $ARGUMENTS

The user wants to set an intention with two parts: who actually benefits from this work, and what standard they care about holding. Split the input on `|`. If either half is missing, ask once for the missing half and wait. Do not invent either half.

Then run this with the Bash tool, filling in both values as JSON strings (escape quotes):

```bash
CLAUDE_PLUGIN_DATA="${CLAUDE_PLUGIN_DATA}" node "${CLAUDE_PLUGIN_ROOT}/src/mindful.ts" set-intention "${CLAUDE_SESSION_ID}" <<'JSON'
{"beneficiary": "<who benefits>", "standard": "<standard>"}
JSON
```

Reply in one line confirming both values. Hold this standard for the rest of the session.
