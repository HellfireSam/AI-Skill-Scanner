# ADR-0029: Local document extraction port with provenance and explicit failure

**Status:** accepted (Phase 4, ticket #32)
**Complements:** ADR-0016 (no code execution or sandbox at the pilot), ADR-0018 (retention deferred), ADR-0021 (upload validation, scanning and signed downloads). ADR-0028 (Materials and Question Assets) and ADR-0031 (file capability enforcement) are reserved by the Phase 4 spec and land with their slices (#34/#35).

## Context

The file slices need one thing from an uploaded document: the text the Agent Under Test will read. That requires turning validated bytes into text exactly once, recording how the text was produced so a reviewer can explain it, and refusing files the platform cannot handle instead of silently returning empty text. The deployment must work offline in the demo, CI and fixtures, must never execute uploaded code, and must bound the CPU and output size an upload can cost. Images are different: a vision-capable Model receives them natively, so this port must never attempt to "extract" an image.

## Decision

**One operation, injectable adapters.** `src/lib/extraction/` exposes `ExtractionPort.extract({ bytes, mimeType, filename? })` returning either `{ ok: true, document: { text, metadata } }` or `{ ok: false, code, error }`. Adapters are a `Record<format, ExtractionAdapter>`: the port enforces limits, timeout, truncation, errors and metadata; an adapter only turns bytes into text plus page/sheet counts and warnings. The adapter set is injectable, so the port's limit/timeout contract is proven deterministically and a provider-native extractor can be added later without touching callers.

**Local adapters only, no network and no code execution.** PDF text with page markers uses `unpdf` (the serverless PDF.js build) in the worker process. DOCX and XLSX are read by the repository's own OOXML reader: `fflate` unzips the container and ordered text is pulled from `word/document.xml`, `xl/workbook.xml`, the sheet parts and `xl/sharedStrings.xml`. CSV/TSV/TXT/MD/JSON are UTF-8 pass-through. No adapter spawns a process, evaluates macros, follows external links or opens a sandbox; an OOXML formula contributes only its cached value. A corrupt archive, an unreadable PDF or an unexpected adapter throw is `extraction_failed`.

**Scanned PDFs fail explicitly.** An image-only PDF is common and its text is empty; returning that empty text would put a Session in front of an Agent with no material. If every page yields no text the port returns `needs_ocr` with the page count. OCR is out of scope for this phase and the limitation is documented rather than guessed at.

**Provenance is part of the result.** Metadata records the extractor name and version, format, normalised MIME type, original byte size, original and returned character counts, truncation, PDF page count, XLSX sheet count, duration and warnings. The extractor version is provenance, not an identity input: changing the extractor does not by itself invalidate a Validation (the Materials/Question Assets slice #34 defines what enters the material hash). The Asset slice stores this metadata with the extracted text.

**Limits are deployment configuration.** `EXTRACTION_MAX_BYTES` (default 10 MiB) is checked before parsing; `EXTRACTION_MAX_CHARACTERS` (default 120,000) truncates the returned text and sets `truncated` plus a warning; `EXTRACTION_TIMEOUT_MS` (default 10 s) releases the caller with `timeout`. The timeout covers an adapter that waits; it cannot preempt a synchronous CPU-bound parse because JavaScript has no in-process kill and the pilot has no sandbox (ADR-0016). For those adapters the port also fails a call that *returns* after the budget, so the limit is observable, while the byte cap remains the real CPU bound. Invalid limit values fail loudly through `ExtractionConfigError` instead of silently defaulting. Exactly-once extraction is a property of the file slices that call the port once at upload (#34/#35); this slice owns the port, its limits and its provenance.

**Errors use the existing contract.** Every failure maps onto `{ ok:false, code, error }` with one of `unsupported_type`, `too_large`, `timeout`, `extraction_failed`, `needs_ocr`, `empty_text`. An image MIME type is `unsupported_type` with a message that says images go to a vision-capable Model natively; an accepted but blank text document is `empty_text` rather than an empty success. Uploading, scanning, storing the Asset and gating a Turn stay in the file slices (#34/#35).

**Fixtures are committed.** `data/extraction-fixtures/` holds one small file per accepted format plus the scanned-PDF, corrupt-archive, empty and unsupported cases; `npm run fixtures:extraction` regenerates them deterministically, and `npm run test:extraction` (in CI) proves every format, the failure codes, provenance, limits and the offline guarantee with a blocked `fetch`.

## Consequences

- The demo, CI and fixtures need no provider key, network or Python for extraction; the PDF dependency is `unpdf` and the Office dependency is `fflate`, both local JavaScript.
- A pathologically slow adapter is released to the caller by the timeout but keeps consuming CPU until it finishes; the byte cap and the per-file upload validation are the defence, and adding a worker-isolated extractor would be the sandbox conversation ADR-0016 deliberately defers.
- Scanned documents cannot be used as file Materials or Turn inputs until OCR is bought; the operator sees the explicit reason at upload.
- Image handling is deliberately absent: Images In sends a native image part when the Model declares vision (ADR-0030), and image-only PDFs are rejected here rather than silently empty.
- Extraction metadata is evidence, not a fingerprint; the extractor version never by itself drops a Question out of Ready.
