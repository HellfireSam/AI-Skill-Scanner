# Prompting Fluency Evaluation Platform

An enterprise platform for assessing employees' AI prompting fluency across business functions, with an admin experience for authoring and monitoring questions and an employee experience for taking tests (employee experience is not yet in scope).

## Language

**Function**:
An organizational unit, such as Sales, Finance or IT, that Questions and Employees are grouped under.
_Avoid_: department, team, category

**Employee**:
A person belonging to a Function who is assessed by taking Questions. Employee accounts and records are not yet in scope.
_Avoid_: candidate, user, learner

**Question**:
An assessment item belonging to exactly one Function, identified by an immutable Question Key, presented to an examinee and scored across its applicable Scoring Dimensions.
_Avoid_: task, exercise, test

**Question Key**:
The immutable identifier that links a Question to its Pipeline implementation.
_Avoid_: slug, ID

**Question Type**:
The interaction format of a Question. Currently Multiple Choice Selection or Open-Ended Prompt.
_Avoid_: format, mode

**Multiple Choice Selection**:
A Question Type in which the examinee selects one or more predefined answers; the selection is the output that is scored.
_Avoid_: MCQ, quiz question

**Open-Ended Prompt**:
A Question Type in which the examinee writes a prompt that the Agent Under Test executes.
_Avoid_: free text, essay

**Test Case**:
A developer-owned scenario, including inputs and expected rubric values, against which a Question's Pipeline and its Golden Answer are validated.
_Avoid_: fixture, sample

**Golden Answer**:
The developer-owned reference answer that must score full marks on every Test Case during Validation. It is scoring ground truth and is never shown to examinees.

**Desired Answer**:
The admin-authored worked example attached to a Question and shown to examinees as part of its materials. It is display content, not scoring ground truth.
_Avoid_: golden answer, expected output

**Rubric Field**:
A named, quantifiable attribute declared on a Question and scored by its Pipeline (for example, number of risks identified). Rubric Fields are admin-editable.
_Avoid_: metric, criterion, KPI

**Scoring Dimension**:
One of the five axes a Question is scored on: Output Scoring, Prompt Scoring, Token Efficiency, Time Spent, Execution Time. Which dimensions apply depends on the Question Type.
_Avoid_: scoring axis

**Output Scoring**:
Scoring of the output produced in a run: the Agent Under Test's output for an Open-Ended Prompt, or the examinee's selection for a Multiple Choice Selection.
_Avoid_: result scoring

**Prompt Scoring**:
Scoring of the examinee's prompt itself, independent of any agent output. Currently the presence of key prompt elements, scored 0 or 1 each.
_Avoid_: prompt quality

**Token Efficiency**:
Scoring of the number of tokens consumed when executing the prompt.
_Avoid_: token usage

**Time Spent**:
Scoring of the time the examinee takes to write and submit the prompt.
_Avoid_: writing time

**Execution Time**:
Scoring of the time taken to execute the prompt.
_Avoid_: latency

**Dimension Score**:
A single Scoring Dimension's normalised score for an Attempt, from 0 to 100.
_Avoid_: raw score

**Weighted Total**:
An Attempt's overall score: the weighted average of its applicable Dimension Scores, from 0 to 100.
_Avoid_: final score, total score

**Proficiency Band**:
The label applied to a Weighted Total for dashboard display: Developing below 60, Proficient from 60 to 79, Advanced from 80.
_Avoid_: grade, level

**Agent Under Test**:
The AI agent that executes the examinee's prompt and produces the output to be scored. Multiple Choice Selection Questions have no Agent Under Test.
_Avoid_: test agent, model

**Judge**:
The LLM-as-judge component that evaluates Rubric Fields for Output Scoring and Prompt Scoring. Multiple Choice Selection Questions use their answer key instead of a Judge.
_Avoid_: scorer, evaluator

**Pipeline**:
The question-specific, developer-implemented logic that runs the Agent Under Test and produces the values used for scoring. It is not configurable through the admin interface.
_Avoid_: test logic, backend

**Validation**:
The end-to-end check that runs a Question's Golden Answer through its Pipeline against every Test Case and records the result. Validation gates Ready and is invalidated when the Question's configuration changes.
_Avoid_: test, check

**Ready**:
The status of a Question whose Pipeline is present, covers its current Rubric Fields, and whose stored Validation passes for the current configuration. Only Ready Questions can be taken.
_Avoid_: active, complete

**Repeat Count**:
The number of independent model runs an evaluation executes for a Question. Quality verdicts are the consensus across runs, Execution Time is their mean and Token Efficiency sums their tokens.
_Avoid_: retries, attempts

**Attempt**:
One examinee's completed run of one Question, storing per-dimension scores, a weighted total and a snapshot of the rubric used. A Preview Run is not an Attempt.
_Avoid_: submission, record

**Preview Run**:
An admin's run of a Question through the Examinee View. It is evaluated and its scores are shown, but it is not recorded as an Attempt.
_Avoid_: test run, admin attempt

**Question Log**:
The per-Function catalog of Questions in the Admin View, showing each Question's status, type and attempt count, and opening its Config View or Examinee View.
_Avoid_: question bank, question list

**Admin View**:
The Function-grouped dashboard, Question Log and question configuration surfaces used by administrators.
_Avoid_: back office

**Config View**:
The admin view of a Question's general design, Rubric Fields, Test Cases and expected outputs.
_Avoid_: edit screen

**Examinee View**:
The test-taking experience for a Question, identical whether an employee is taking a test or an admin is doing a Preview Run.
_Avoid_: test view, preview mode

**Employee View**:
The not-yet-implemented employee experience: login, available tests and past records.
_Avoid_: candidate view
