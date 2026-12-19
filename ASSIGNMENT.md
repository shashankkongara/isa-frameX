# Course assignment notes

Where each part of the assignment lives in ISA FrameX Beta:

1. **Streaming**: the reply appears while it arrives (`extension/isa/providers.js` reads the provider's stream,
   `extension/isa/stream.js` pulls the answer out of the unfinished JSON, the panel shows it).
2. **JSON that follows a schema, validated, one retry with the error**: `extension/isa/schema.js`
   (`REPLY_SCHEMA`, sent to the model as its output format, and `validate()`, which checks every reply),
   `extension/isa/brain.js` (`ask()`: on a failed check it sends the exact error back once, never a third time).
   In the chat, with Reply inspector on, each answer has a "JSON ✓ valid" / "valid after 1 retry" /
   "✗ rejected twice" tag that opens the raw JSON. The inspector's "Break the next reply" damages a reply on
   purpose to show the rejected case.
3. **Two models compared**: the Compare button in Isa's panel sends one question (with the frame on screen) to
   two models at once and shows each answer with its time to first text, total time, tokens, cost and JSON
   check. For a fixed task set there is also `tools/baseline.js` in the terminal (`extension/isa/baseline.js`:
   12 tasks with checks, and the price table used for cost).

Tests: `bash tests/run.sh` (includes `tests/isa-baseline.test.js`), `node tests/browser/isa.js` and
`node tests/browser/compare.js`.
