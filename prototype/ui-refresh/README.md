# PROTOTYPE — UI refresh review set

**Throwaway. Demonstrative only. Not imported by the app, not production code.**

Answers the question: *what should each surface look like after the 48-item UI review?*
The set is a static, self-contained HTML site so it can be reviewed without touching `src/`.
After approval, delete this directory; the winning pages are the implementation spec.

## Run

From the repository root:

```bash
python3 -m http.server 4400 --bind 0.0.0.0
```

This workspace is a code-server container, so view it through the code-server path proxy:

```
http://localhost:8080/proxy/4400/prototype/ui-refresh/index.html
```

Substitute the code-server origin if it is not `http://localhost:8080`. The static server binds
`0.0.0.0` so the proxy can reach it, and the font URLs are relative so they resolve under `/proxy/4400/`.

## Pages

| Page | URL | Review items |
| --- | --- | --- |
| Hub | `index.html` | the whole set |
| Chatbot — Examinee View | `chat.html` | 1, 12, 13, 14, 39, 40, 41, 42 |
| Session report | `session-report.html` | 2–9, 11, 44, 45, 46, 47 |
| Session statuses reference | `statuses.html` | 10 |
| Question configuration | `question-config.html` | 15–19, 22–38, 48 |
| Sessions register | `sessions-register.html` | 20, 21, 47, 48 |
| Question log | `question-log.html` | 43, 47, 48, 19 |
| Type scale & Function naming | `type-scale.html` | 19, 48 |

Every page has a dark review toolbar at the top and a **Review changes** drawer at the right that maps each
item to the old wording / layout and the proposed replacement. Review highlights are on by default: changed
regions get a red outline and an item badge, and hovering one opens a floating popup with the requested change.
The **Hide review highlights** button switches to the clean final design.

## Open questions for the reviewer

1. **Item 2** — “Measurement certificate” → **Assessment summary**. Alternatives: “Result summary”, “Score summary”.
2. **Item 5** — “Weighted Score” is shown as the weighted contribution (`14.1 / 45`). If it should be the
   dimension score (`31.3 / 100`), that column switches.
3. **Item 14** — post-submission wording (marked “please confirm” in the drawer):
   - Employee: *“Your transcript and final reply are saved and can no longer be changed. Opening your Session report…”*
   - Preview: *“This preview session has ended. Its transcript and score are saved as evidence for admin review. Preview sessions do not count as employee attempts.”*
4. **Item 23** — material disclosure labels: “Show to employees / Allow download / Give to the AI agent”.
5. **Item 28** — “What counts as on-topic for this question?” and the “Off-topic requests” guardrail name.
6. **Item 38** — the Validation tab is renamed **Reference conversation**.
7. **Item 48** — Functions are **Business** and **IT**; Sales/Finance/Operations map to Business.
8. **Item 31** — Token Efficiency is a read-only rubric tab because it is calculated from tokens vs the goal.

## Files

- `assets/prototype.css` — shared design tokens and the unified type scale.
- `assets/prototype.js` — review drawer, dialogs and state switches.
- `screenshots/` — captured renders used in the review messages.

## Clean up

Delete `prototype/ui-refresh/` once a direction is chosen. The decisions, not this code, belong on `main`.
