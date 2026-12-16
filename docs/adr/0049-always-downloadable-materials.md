# ADR-0049: Materials are always downloadable — two channels, not three

**Status:** accepted (8 December 2026; ticket #181, part of the UI-refresh wave #173–#185). Narrows the Disclosure model of [ADR-0028](0028-material-items-assets-and-pinning.md) to two authored channels; the stored shape keeps its frozen field for compatibility and historical enforcement. Superseded by [ADR-0067](0067-question-content-controls-and-editable-prompting-rubrics.md) (16 December 2026): Allow download is per Material and defaults off.

## Context

A Material Item carried three independent Disclosure switches: **Shown on problem screen**, **Downloadable** and **Sent to the Agent**. The second one existed as a per-item governance choice, but the product has no reason to withhold a file it already lets the examinee read on the problem statement: the examinee is meant to work with the material, and the download link is the original file the item was uploaded as. Keeping a switch that must be on for the item to be usable added a configuration decision with one correct answer, a per-item identifier chip and a `View text`/`Preview text` disclosure that duplicated what the download already gave.

## Decision

1. **Two authored channels.** A Material Item authors **Shown to examinee** (rendered on the problem screen) and **Shared with agent** (contributes to the Harness Profile's `{{materials}}`). Either channel can be on alone or both can be on.
2. **Download is always allowed.** A file item's original file is always downloadable; no switch, no stored choice and no confirmation step governs it.
3. **The stored field is frozen, not deleted.** `disclosure.downloadable` stays in the stored configuration shape so a historical document still parses and a pinned historical Session keeps the enforcement it started with. Every save normalises it to `true`; the editor never renders it.
4. **The read-inline action retires.** `View text` / `Preview text` and the per-item identifier chip are removed; the download is the read affordance, and the one prompt preview lives on the Agent tab as **Preview the final system prompt**.
5. **Hashes follow the shape.** Because the saved disclosure shape changes, the pilot Questions are re-seeded and re-certified once (the configuration hash changes), and a legacy document is normalised on its next save. The engine keeps honouring historical pinned configurations.

## Alternatives rejected

- **Keep the third switch as governance.** It had one defensible value and produced an item the examinee could read but not keep; it added a decision, a chip and a duplication affordance for no governance benefit.
- **Delete `downloadable` from the stored type.** That is a stored-shape migration with no product gain, and it would strand historical snapshots and their pinned enforcement.
- **Force download on at read time without normalising the save.** The configuration would then lie about what it governs; normalising on save keeps the document honest and the hash stable.
- **Keep `View text` for text items and download for file items.** Two reading affordances for one concept is exactly the duplication this retires.

## Consequences

- The Materials plate has head actions **Add item** and **Upload file or image** and two channel switches per item; the supporting-materials sub-line replaces per-item explanations.
- A legacy configuration with `downloadable: false` still parses and a pinned Session still enforces it; a new save normalises it to always-allowed.
- The engine, the problem screen and the Session-report read model resolve the download affordance from the stored item, not from a new column.
- `test:materials` and `test:configuration` cover the normalisation, the pinned historical behaviour and the re-seeded shape.
