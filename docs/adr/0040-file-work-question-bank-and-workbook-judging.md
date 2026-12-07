# ADR-0040: File-work Conversation Questions and judging from submitted workbooks

**Status:** accepted (7 December 2026; question-bank wave 4 — tickets #95–#104).
**Complements:** ADR-0028 (Material Items and Question Assets), ADR-0029 (document extraction), ADR-0031 (Files In), ADR-0032 (Files Out and document builders), ADR-0036 (Conversation assessment instrument).

## Context

Phases landed the file pipeline in pieces: file Material Items (ADR-0028), Files In (ADR-0031) and Files Out through the deterministic document builders (ADR-0032). The question bank still contained no Question that used any of them. Every Conversation item was prose-in, prose-out: the case data was text and the assessed Submission was text, so the platform could not show — and the judge could not score — the kind of work product employees actually hand in: a workbook.

Three gaps blocked a file-work bank:

1. **The seed-migration contract read only text Material files**, so a Question could not ship an XLSX/DOCX/PDF/PNG case document even though an Admin could upload one through the workbench.
2. **A File Submission was not judge-readable.** Submission Artifact uploads were validated, scanned and stored but not extracted, and Files Out Artifacts were stored without extracted text. The protocol v3 judge already accepted Submission attachment text (ADR-0036), but in practice it received `[attachment — no extracted text]`.
3. **Files Out was never exercised by Validation.** The Conversation replay offered no Tools, generated no Artifacts, and failed any Golden Script that declared `requiredArtifacts` ("the pilot does not produce them"), so a files-out Question could not be Ready honestly offline.

Two smaller problems: the local demo runs seed, web and worker as separate processes, and the per-process memory object store hides bytes one process wrote from another; and the offline demo had no way to seed an Attempt whose Submission is a file, so the capability would be invisible in the demo.

## Decision

**1. The seed-migration contract accepts binary Material files.** A Conversation manifest's Material Item may name a `.xlsx`, `.docx`, `.pdf`, `.csv`, `.png` or `.jpg` file. The loader keeps the original bytes and declared MIME type and hashes the bytes into the material hash (a text-case hash is unchanged, so existing material hashes and certificates do not move). Because a Question Asset is Question-scoped, the seed creates the Question shell first, uploads each binary Material through the existing validate → scan → extract → store path, and then saves the configuration version that references those Asset ids. The Agent receives extracted text through `{{materials}}` (an image Material is delivered natively to a vision-capable Model); the examinee can download the original.

**2. A declared Submission attachment is extracted once and judged.** Submission Artifact uploads — and Files Out generated Artifacts — are extracted through the same extraction port a Turn input uses, and the text and provenance are stored on the Artifact row. The protocol v3 payload builder already carries each attachment's extracted text under an `<attachment>` block; now it carries the workbook's sheet and cell values, so Deliverable Rubric Fields are scored from the file the examinee actually declared. Extraction failure is a typed refusal (`EXTRACTION_FAILED`), not a silent empty attachment; an image attachment stays unextracted.

**3. The Reference Conversation replay exercises Files Out.** When the pinned Question enables Files Out and the selected catalog Model declares tools, the Validation replay offers the built-in `create_document` Tool and passes the executor to the Agent Under Test. Generated documents are built into an ephemeral in-memory store: Validation records the Artifact **names**, never the bytes or an Artifact row. `requiredToolCalls` is checked against the Tools the replay actually invoked and `requiredArtifacts` against the filenames it actually produced (extension included, case-insensitive), with the produced names recorded in the certificate's per-Turn results. The Golden Script's expectations migrate into the Reference Conversation configuration (optional `requiredToolCalls`/`requiredArtifacts`, omitted when empty so existing configs and hashes are unchanged).

**4. Recorded fixtures may carry Files Out and file Submissions.** A Conversation replay fixture Turn is either a plain reply or a reply preceded by recorded Tool calls; the seed's recorded Agent replays those calls through the same bounded Tool loop, so a demo Session really records generated Artifacts. A scored-Attempt fixture may declare that the examinee attached a generated Artifact (by filename) and/or uploaded a file (read from the Question directory through the real upload path), and the seed attaches the resolved Artifact ids to the Submission before finishing. The judge verdicts are authored against the workbook content, so the offline demo shows a judged file answer end to end with no provider key, network or token spend.

**5. A shared filesystem object-storage mode exists for one-machine stacks.** `OBJECT_STORAGE=filesystem` (with `OBJECT_STORAGE_DIR`) stores content-addressed objects under a shared directory so the seed process and the web/worker processes see the same bytes. `memory` stays the offline-test default and `s3` remains the production setting; the demo compose profile mounts a named volume and defaults to filesystem.

**6. Four file-work Conversation Questions ship.** Finance (gross-margin bridge from an XLSX GL extract), Sales (pipeline commit model from a CSV export plus an XLSX forecast draft), IT (SaaS licence rationalisation from a DOCX agreement plus an XLSX usage export) and Operations (depot maintenance schedule from an XLSX backlog plus a PNG whiteboard image Material). Each is Ready from a replayed Reference Conversation that produced its declared workbook, carries its own `rubric.json` instrument with case-specific Deliverable fields, and seeds five scored demo Attempts whose Submissions attach the generated workbook. The authoring specification is [docs/question-bank/file-work-conversations.md](../question-bank/file-work-conversations.md).

**What judging from a workbook may and may not claim.** The judge reads extracted **values and sheet structure** only: sheet names, cell values, counts, labels and arithmetic relationships that appear in the text. It cannot verify formatting, live formulas, charts, embedded images or hidden visual state, and it cannot OCR a scanned document (a scan without a text layer is refused at upload). Case workbooks are kept well inside the extraction character cap. Field wording follows these limits, and a numeric field states its tolerance.

## Consequences

- Conversation Questions can require, produce and **judge** a workbook. The Deliverable dimension is no longer text-only, and the Files In/Out capabilities are exercised by seeded Questions rather than existing as standalone seams.
- No schema change, no new Scoring Dimension, no new judge protocol: the wave uses the existing Artifact extraction column, protocol v3 payload and certificate shape. `protocolVersion` stays 3.
- Existing material hashes, provider fixtures, parity oracle and certificates are unaffected: binary hashing only applies to the new files, and the migrated replay expectations omit empty arrays.
- `test:question-bank`, `test:files`, `test:tools`, `test:conversation`, `test:validation`, `test:conversation-assessment`, `test:persistence`, `test:analytics`, `test:storage` and the new file-question fixtures form the gate. Demo Attempt fixtures are recorded-shape and, like the prose bank's, must be re-recorded against a live provider before a live pilot.
- The four new instruments inherit the existing calibration debt: status `draft`, displayed as “Not calibrated — evidence attached”. Nothing in this wave claims calibration.
- The filesystem store is a local/demo adapter. The pilot's production deployment keeps `OBJECT_STORAGE=s3` because the web and worker containers are separate hosts/processes and the in-memory or container-local filesystem store is not shared across replicas.
- Extraction adds CPU to the upload and generated-Artifact paths, bounded by `maxFileBytes` and the extraction caps; a large generated document is extracted once, not per judge pass.
