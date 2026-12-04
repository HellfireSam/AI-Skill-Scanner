# ADR-0035: Developer-defined Skill packages, the per-Question whitelist and recorded Tool invocations

**Status:** accepted (Phase 5, ticket #36)
**Complements:** ADR-0016 (no code execution or sandbox — re-confirmed here), ADR-0019 (fetch-based provider adapter and its bounded Tool loop), ADR-0030 (Provider/Model catalog), ADR-0032 (Files Out through the bounded Tool loop).

## Context

The glossary defined **Skills** and the Harness Profile stored a `skills` list, but nothing registered a Skill, nothing whitelisted it per Question, and nothing executed it. The stored names were a promise with no behaviour: an operator could type any string, an unregistered name was accepted on save, and no invocation was recorded. Phase 5 needs Skills to be real, reviewable capabilities that a Question can offer to the Agent Under Test, with the no-sandbox stance intact and every call explainable from evidence.

## Decision

**Skills are repository-defined code packages.** `src/lib/skills/packages.ts` declares the packages this build contains; each package has a manifest — `name`, `version`, `description`, operator-readable `instructions`, one or more Tools (name, description, JSON parameter schema) and a deterministic in-process handler per Tool. No Skill is authored through the web, no handler executes arbitrary code, spawns a process, opens a sandbox, touches the network or the filesystem, and the G6 build guard now scans the Skills path for process/worker/sandbox patterns with a distinct violation label. The registry exports a **read-only** list (name, version, description, instructions, Tool names and a SHA-256 content hash); the hash covers the manifest, the Tool schemas and the handler source, so a handler edit changes the package identity even without a version bump.

**The per-Question whitelist replaces the free-text field.** `capabilities.skills` is a whitelist of registry names. Saving a name this deployment does not register is refused as `INVALID_INPUT`/`INVALID_CONFIGURATION` with the available list; the write choke points (the question API parser, the configuration service and rollback, the repository) all enforce it, and Ready re-checks it. The whitelist enters the configuration hash, so changing it drops Ready and requires revalidation. The workbench renders the registered Skills read-only with checkboxes instead of a text input; the Harness Profile's legacy `skills` array is kept in sync when the workbench saves and is not an independent authority.

**`SKILL_EXECUTION_ENABLED` is a deployment flag, default off.** It gates saving a whitelist, starting a Question with Skills configured, and offering Skill Tools. A deployment that turns it off sees a Not-Ready reason that names the flag. The flag is **snapshotted at Session start** (in the rubric snapshot) alongside the Turn cap, so flipping it affects new saves and starts, never an in-flight Session.

**Instruction text and no-sandbox.** The package's `instructions` are operator-readable review copy in the workbench and are also appended to the offered Tool description, so the model receives the package's usage guidance without a second prompt channel. A package that disappears between builds makes the pinned whitelist fail closed: the Turn is refused with a clear NOT_READY error rather than silently running without the certified Tools.

**Execution uses the existing Tool loop.** For a Turn the engine resolves the pinned whitelist through the registry, builds one flat Tool set (Skills plus the Files Out `create_document` builder when enabled) and passes it — with a combined dispatcher and the Harness Profile's `maxSteps` — through the Conversation strategy to the provider adapter's existing bounded loop. Only a catalog Model that declares `tools` receives any Tool; a non-tool Model blocks the start at Ready. Tool names are unique across packages and validated at module load.

**The execution certificate covers the Skills in force.** Validation replays the Reference Conversation without executing Skill Tools, so the certificate prints the whitelisted packages with their versions and content hashes and states the accepted Skill-invocation gap (parallel to the Files In gap in ADR-0031).

**Every invocation is recorded and projected.** The toolkit records each call (package, version, content hash, Tool, provider call id, raw arguments, ok/error/result) before returning, so a handler failure still appears even though the adapter turns it into a failed `tool_result` fed back to the model. The engine writes `skill_invoked` Events next to `tool_call`/`tool_result` Events, stores the invocation list on the Turn (`turns.skills_json`), and the Turn snapshot rides in the `user_prompt` Event, so the G3 projection rebuild restores it. The Session read model, transcript and Evidence Plate print the per-Turn calls, and the frozen Conversation evidence carries them for the deferred assessment framework. A handler failure is a recorded result, not a crash; the step cap bounds a runaway loop exactly as it does for Files Out.

## Consequences

- `test:skills` (the G8 gate) proves the registry/whitelist contract, the flag's save/start/pinned behaviour, the engine invocation and its `skill_invoked`/`tool_call`/`tool_result` Events, the Turn projection, G3 rebuild, frozen evidence, failure handling and the non-tool Model refusal — offline against a local OpenAI-compatible stub with no provider key, network or token spend.
- The seeded demo and committed provider fixtures are unaffected: seeded Questions whitelist no Skills, so no Tool is offered and fixture requests replay byte-identically.
- Skills reuse the Phase 4 Tool loop and Event shapes rather than adding a second execution stack; `create_document` remains a built-in Tool, not a Skill.
- The pilot's no-sandbox stance is re-confirmed (ADR-0016): Skills are deterministic functions, and a sandbox or process spawn in the Skills path fails the G6 guard.
- Screening (Phase 5, #37) will screen tool arguments before execution through this same loop; cost visibility (#38) attributes Skill/Screening token usage through the existing usage Events.
