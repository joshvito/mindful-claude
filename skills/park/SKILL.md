---
name: park
description: Save a ready-to-resume note before leaving unfinished work. It shows at the next session start in this directory.
disable-model-invocation: true
argument-hint: <where you are and what's next>
---

The user's note: $ARGUMENTS

The plugin's hook saves a non-empty note itself. Run no commands.

If the note is non-empty, reply in one line that it is saved.

If it is empty, draft a two-line note from this session: where things stand, and the next concrete step. Show it, then tell the user to save it in their own words with `/mindful:park <note>`. The note works best when the user writes it.
