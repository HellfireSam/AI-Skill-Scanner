#!/usr/bin/env python3
"""Generate the seeded MCQ-bank content module from the supplied workbook (#429).

Source: ``AI Skill Scanner_Question Bank_vdraft.xlsx`` in the repository root
(commit 91d2c26, "MCQ Bank"). Its **Question Bank** sheet holds the 134
Multiple choice rows the issuer confirmed seeding (the workbook's Read Me and
Coverage sheet still say 120).

Run from the repository root:

    python3 scripts/generate-mcq-bank.py

The output, ``src/lib/mcq-bank-content.ts``, is committed, so the seed is
deterministic and has no spreadsheet dependency at runtime. Only Python's
standard library is used to read the workbook (ZIP + SpreadsheetML XML).

Row mapping (agreed in #429):

- Question key = lowercased Question ID (for example ``FND-AIF-001`` ->
  ``fnd-aif-001``);
- title = Sub-topic tag;
- statement = Scenario / context (when present) followed by the Question stem,
  separated by a blank line so the statement is markdown;
- options A-D; ``Correct answer(s)`` marks each option (semicolon-separated for
  the ``MCQ (multi-select)`` choose-two rows); the empty Option E column is
  ignored;
- rationale = Answer rationale;
- timeLimitSeconds = Est. time (sec).
"""

from __future__ import annotations

import json
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORKBOOK = ROOT / "AI Skill Scanner_Question Bank_vdraft.xlsx"
OUTPUT = ROOT / "src/lib/mcq-bank-content.ts"
SHEET_XML = "xl/worksheets/sheet3.xml"

CATEGORY_TO_ASSESSMENT = {
    "Foundational AI": "Foundational AI Skills",
    "Using AI": "Using AI Skills",
    "Building AI": "Building AI Skills",
}

NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
TEXT_TAG = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t"


def column_number(cell_reference: str) -> int:
    letters = re.match(r"[A-Z]+", cell_reference)
    if letters is None:
        raise ValueError(f"Unreadable cell reference {cell_reference!r}")
    number = 0
    for letter in letters.group(0):
        number = number * 26 + ord(letter) - 64
    return number


def read_sheet(archive: zipfile.ZipFile, sheet_xml: str) -> list[list[str]]:
    shared_strings = [
        "".join(node.text or "" for node in item.iter(TEXT_TAG))
        for item in ET.fromstring(archive.read("xl/sharedStrings.xml"))
    ]
    root = ET.fromstring(archive.read(sheet_xml))
    rows: list[list[str]] = []
    for row in root.find("m:sheetData", NS):
        values: dict[int, str] = {}
        for cell in row:
            cell_type = cell.attrib.get("t")
            value_node = cell.find("m:v", NS)
            inline = cell.find("m:is", NS)
            if cell_type == "s" and value_node is not None:
                value = shared_strings[int(value_node.text or "0")]
            elif cell_type == "inlineStr" and inline is not None:
                value = "".join(node.text or "" for node in inline.iter(TEXT_TAG))
            elif value_node is not None:
                value = value_node.text or ""
            else:
                value = ""
            values[column_number(cell.attrib["r"])] = value
        width = max(values) if values else 0
        rows.append([values.get(index, "") for index in range(1, width + 1)])
    return rows


def statement_from(scenario: str, stem: str) -> str:
    scenario = scenario.strip()
    stem = stem.strip()
    return f"{scenario}\n\n{stem}" if scenario else stem


def main() -> int:
    if not WORKBOOK.exists():
        print(f"Workbook not found: {WORKBOOK}", file=sys.stderr)
        return 1
    with zipfile.ZipFile(WORKBOOK) as archive:
        rows = read_sheet(archive, SHEET_XML)

    header = rows[0]
    questions: list[dict[str, object]] = []
    for raw in rows[1:]:
        raw = raw + [""] * (len(header) - len(raw))
        record = dict(zip(header, raw))
        question_id = record["Question ID"].strip()
        if not question_id:
            continue
        category = record["Category"].strip()
        if category not in CATEGORY_TO_ASSESSMENT:
            raise ValueError(f"Unknown Learning category {category!r} on {question_id}")
        correct = [letter.strip().upper() for letter in record["Correct answer(s)"].split(";") if letter.strip()]
        options = [
            {
                "label": label,
                "text": record[f"Option {label}"].strip(),
                "isCorrect": label in correct,
            }
            for label in ("A", "B", "C", "D")
        ]
        questions.append(
            {
                "key": question_id.lower(),
                "category": category,
                "title": record["Sub-topic tag"].strip(),
                "statement": statement_from(record["Scenario / context"], record["Question stem"]),
                "options": options,
                "rationale": record["Answer rationale"].strip(),
                "timeLimitSeconds": int(record["Est. time (sec)"]),
            }
        )

    groups = []
    for category, assessment_name in CATEGORY_TO_ASSESSMENT.items():
        category_questions = [question for question in questions if question["category"] == category]
        groups.append(
            {
                "category": category,
                "assessmentName": assessment_name,
                "questionKeys": [question["key"] for question in category_questions],
                "timeLimitSeconds": sum(question["timeLimitSeconds"] for question in category_questions),
            }
        )

    def dumped(value: object) -> str:
        return json.dumps(value, ensure_ascii=False)

    lines: list[str] = [
        "/**",
        " * The supplied MCQ bank, generated from",
        " * `AI Skill Scanner_Question Bank_vdraft.xlsx` (commit 91d2c26, \"MCQ Bank\")",
        " * by `scripts/generate-mcq-bank.py`. Do not edit by hand.",
        " *",
        " * The workbook's Question Bank sheet holds 134 Multiple choice rows",
        " * (Foundational AI 70, Using AI 32, Building AI 32; 12 dimensions; editorial",
        " * Status Draft on every row). The issuer confirmed seeding all 134 even though",
        " * the workbook's Read Me and Coverage sheets say 120. The seed creates them in",
        " * the `full` profile only, as three published answer-key Assessments named for",
        " * the Learning categories; the workbook's editorial Draft is not an app state.",
        " *",
        " * Row mapping (#429): key = lowercased Question ID; title = Sub-topic tag;",
        " * statement = Scenario / context (when present) followed by the Question stem",
        " * as markdown; options A-D; multi-select choose-two rows carry exactly two",
        " * correct options; rationale = Answer rationale; time limit = Est. time (sec).",
        " * The empty Option E column is ignored.",
        " */",
        "",
        'export type McqBankCategory = "Foundational AI" | "Using AI" | "Building AI";',
        "",
        'export type McqBankAssessmentName = "Foundational AI Skills" | "Using AI Skills" | "Building AI Skills";',
        "",
        "export interface McqBankOption {",
        '  label: "A" | "B" | "C" | "D";',
        "  text: string;",
        "  isCorrect: boolean;",
        "}",
        "",
        "export interface McqBankQuestion {",
        "  key: string;",
        "  category: McqBankCategory;",
        "  title: string;",
        "  statement: string;",
        "  options: McqBankOption[];",
        "  rationale: string;",
        "  timeLimitSeconds: number;",
        "}",
        "",
        "export interface McqBankCategoryGroup {",
        "  category: McqBankCategory;",
        "  assessmentName: McqBankAssessmentName;",
        "  questionKeys: string[];",
        "  /** Sum of the questions' Est. time, used as the Assessment's whole-Attempt limit. */",
        "  timeLimitSeconds: number;",
        "}",
        "",
        "export const MCQ_BANK_QUESTIONS: readonly McqBankQuestion[] = [",
    ]
    for question in questions:
        lines.append("  {")
        lines.append(f"    key: {dumped(question['key'])},")
        lines.append(f"    category: {dumped(question['category'])},")
        lines.append(f"    title: {dumped(question['title'])},")
        lines.append(f"    statement: {dumped(question['statement'])},")
        lines.append("    options: [")
        for option in question["options"]:  # type: ignore[union-attr]
            correct_literal = "true" if option["isCorrect"] else "false"
            lines.append(
                f"      {{ label: {dumped(option['label'])}, text: {dumped(option['text'])}, isCorrect: {correct_literal} }},"
            )
        lines.append("    ],")
        lines.append(f"    rationale: {dumped(question['rationale'])},")
        lines.append(f"    timeLimitSeconds: {question['timeLimitSeconds']},")
        lines.append("  },")
    lines.append("];")
    lines.append("")
    lines.append("export const MCQ_BANK_CATEGORY_GROUPS: readonly McqBankCategoryGroup[] = [")
    for group in groups:
        lines.append("  {")
        lines.append(f"    category: {dumped(group['category'])},")
        lines.append(f"    assessmentName: {dumped(group['assessmentName'])},")
        lines.append(f"    questionKeys: {dumped(group['questionKeys'])},")
        lines.append(f"    timeLimitSeconds: {group['timeLimitSeconds']},")
        lines.append("  },")
    lines.append("];")
    lines.append("")

    OUTPUT.write_text("\n".join(lines), encoding="utf-8")
    print(
        f"wrote {OUTPUT.relative_to(ROOT)}: {len(questions)} bank Questions, "
        f"{len(groups)} category groups"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
