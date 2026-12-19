# ISA FrameX: notes for working on this repo

Chrome/Safari extension for YouTube and Netflix with Isa, the AI assistant. **Read
`.claude/skills/isa-framex/SKILL.md` first** (how Shashank wants work done, hard-won rules, tests, release), then
`docs/DEVELOPMENT.md` for the architecture and traps.

- Push only when he asks; the repo is public. Keys never go in code, the repo or messages.
- Tests: `bash tests/run.sh`, then the browser tests in `tests/browser/` (see the skill).
- Experimental work goes in a separate "ISA FrameX Beta" copy first; merge only when he says.
