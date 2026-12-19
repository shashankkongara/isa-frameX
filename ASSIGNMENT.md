# ISA FrameX Assignment version

This copy of ISA FrameX ("ISA FrameX Assignment" in Chrome) is the course assignment build of Isa:

1. **Streaming**: the reply appears while it arrives (`extension/isa/providers.js` reads the provider's stream,
   `extension/isa/stream.js` pulls the answer out of the unfinished JSON, the panel shows it).
2. **JSON that follows a schema, validated, one retry with the error**: `extension/isa/schema.js`
   (`REPLY_SCHEMA`, sent to the model as its output format, and `validate()`, which checks every reply),
   `extension/isa/brain.js` (`ask()`: on a failed check it sends the exact error back once, never a third time).
3. **Baseline on two models**: `extension/isa/baseline.js` (12 fixed tasks, each with a check), the Baseline
   page `extension/assignment.html` (popup footer, "Assignment"), and `tools/baseline.js` for the terminal.
   It records success, valid JSON rate (first try and after the retry), latency (first text and full reply)
   and cost (tokens from the stream times the list price).

The Baseline page also has a **JSON lab**: ask one question about the test video and see the JSON stream in,
each schema check (with the error sent back on a retry) and what Isa does with every field.

Tests: `bash tests/run.sh` (includes `tests/isa-baseline.test.js`) and `node tests/browser/assignment.js`.
The Reply inspector is on by default here. The Beta (`beta/isa`) does not have the Baseline page.
