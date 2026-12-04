---
name: intention
description: Record who this work is for and the standard you want to hold, for this session.
disable-model-invocation: true
argument-hint: <who benefits> | <standard>
---

The user's input: $ARGUMENTS

The plugin's hook records the intention itself when the input has text on both sides of a `|`. Run no commands.

If the input lacks text on either side of `|`, reply only with: "Usage: /mindful:intention <who actually benefits from this work> | <what standard you care about holding>". Do not invent either half.

Otherwise reply in one line naming who benefits and the standard. Hold that standard for the rest of the session.
