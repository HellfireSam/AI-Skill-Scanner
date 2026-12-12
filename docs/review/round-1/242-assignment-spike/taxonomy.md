# #242 — Report-granularity taxonomy

The one allowed-values list every later report ticket consumes (the review sheet is
`?view=granularity`). A setting picks exactly one level per area, for two report scopes.

## Areas and allowed values

### Score — the measured result

| Level | What the Examinee sees |
| --- | --- |
| **Overall score** | The weighted total out of 100 |
| **Scores by dimension** | The total plus each Scoring Dimension's percentage |
| **Scores by rubric field** | The dimension scores plus every rubric field's score and its one-line overview |

### Assessor — why the score is what it is

| Level | What the Examinee sees |
| --- | --- |
| **Rationale** | The assessor's one-line overview per field |
| **Scoring criteria** | The rationale plus the assessor's Scoring Criteria and its counted/found evidence |
| **Assessor instructions** | The above plus the field instructions the assessor was given (the stored Assessment criteria) |

### Tips — what to do differently

| Level | What the Examinee sees |
| --- | --- |
| **No tips** | No prompting guidance |
| **Overall tip** | One general prompting tip for the Attempt |
| **Tips per dimension** | One tip per Scoring Dimension |
| **Tips per field** | A tip per rubric field (today's Feedback block) |

### Courses — where to learn it

| Level | What the Examinee sees |
| --- | --- |
| **No courses** | No course recommendation |
| **Course per rubric field** | One related course on each field that has a mapping (the current "Related course" line) |
| **One overall course** | One recommended course for the Assessment or Question |

No courses are fabricated: until a course catalogue and its mappings exist (#253/#254), every scope
defaults to **No courses** and no "(coming soon)" placeholder is rendered as a recommendation.

### Peer performance — how the cohort compares

| Level | What the Examinee sees |
| --- | --- |
| **No comparison** | No peer track |
| **Overall** | The overall peer track (today's Overall peer comparison) |
| **Per dimension** | A peer track per Scoring Dimension |
| **Per field** | A peer track per rubric field (today's field-level track) |

The peer seam and its **Not enough peer attempts yet** state are unchanged (ADR-0048); the level
only decides which measures are rendered.

## Defaults

| Area | Assessment report | Question report |
| --- | --- | --- |
| Score | Overall score | Scores by dimension |
| Assessor | Rationale | Rationale |
| Tips | Overall tip | Tips per field |
| Courses | No courses | No courses |
| Peer performance | Overall | Overall |

Rationale for the defaults: the consolidated report is a summary (one score; a short rationale; one
tip; overall peer); the per-Question report is the deep record the Examinee already expects (the
score by dimension and a tip per field). Courses stay off until the catalogue exists, so the
default never promises content the platform cannot show.

## Scope and storage

- **Question report** settings are Question configuration: saved, versioned, and snapshotted onto an
  Attempt (#250). They affect only the Examinee-facing Question report.
- **Assessment report** settings are stored on the Assessment and snapshotted onto the Assignment and
  its Attempts; they affect only the Examinee-facing consolidated report.
- **The admin view always shows every level.** Granularity filters Examinee rendering only, and the
  admin's "View as Examinee" preview (#251) renders the filtered result.
- A hidden level is absent. The report never fills the gap with a placeholder, a fabricated value or
  a "hidden by your administrator" line.

## Ordering the values

Each list is ordered shallowest → deepest. The radio order in the granularity editor is the order
above. Where a deeper level needs stored evidence the current report already keeps (dimension scores,
field evidence, peer tracks), nothing new has to be stored; #249 adds the overall/per-dimension tips
and the rationale depth the shallower levels need.

## Wording frozen here

`Overall score`, `Scores by dimension`, `Scores by rubric field`, `Rationale`, `Scoring criteria`,
`Assessor instructions`, `No tips`, `Overall tip`, `Tips per dimension`, `Tips per field`,
`No courses`, `Course per rubric field`, `One overall course`, `No comparison`, `Overall`,
`Per dimension`, `Per field`, `Assessment report`, `Question report`, `Report granularity`.
