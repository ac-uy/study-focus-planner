# 0004 School reports for parents

- **Status:** shipped in v2.5.0 (requested by the owner 2026-12-02)
- **Target version:** 2.5.0
- **Touches specs:** `family.md`, `safety-costs.md`, `ai.md`

## Why
The school sends report cards (boletines) as PDF or paper. The school platform has no public API and its terms forbid scraping, so parents upload the report themselves. Parents want to see how grades evolve and where to support their child.

## Decisions
1. A parent uploads a PDF or up to 5 photos on the child's page (tab **Boletines**). Nova 2 Lite reads the grades and comments.
2. The parent reviews and corrects the result before anything is saved.
3. The file is used once and never stored. Only subject, grade, grade as printed and comments are kept, plus year, term, date and the tutor comment. The prompt asks the model to leave out names, ID numbers and contact details.
4. All linked parents see and edit the reports. The child does not see them.
5. Spanish word grades become numbers for the charts: Insuficiente 3, Suficiente 5, Bien 6, Notable 7.5, Sobresaliente 9.5.
6. No upload limit (owner's decision). Size limits come from the API: 4 MB per upload from the browser, 4.5 MB per document at Bedrock.
7. Suggestions (Nova Lite) use the reports, the study minutes per subject of the last 30 days and the upcoming exams. They name strengths, up to 4 focus subjects with the evidence and one concrete action each. The last suggestions are stored and marked as outdated when reports change.

## Design
| Item | Content |
| --- | --- |
| `USER#<child>` / `REPORT#<id>` | `body` (JSON: id, year, term, termLabel, date, subjects[{subject, grade, gradeText, comment}], comment), `updatedAt`, `updatedBy` |
| `USER#<child>` / `ADVICE#REPORTS` | last suggestions: summary, strengths, focus, createdAt, basedOn |

| Route | What |
| --- | --- |
| `GET /api/parent/children/{childSub}/reports` | reports and last suggestions |
| `POST .../reports/read` | `{files:[{type:'pdf'|'jpeg', data}]}`, returns a draft, saves nothing |
| `PUT .../reports/{id}` | save or edit (validated field by field) |
| `DELETE .../reports/{id}` | delete |
| `POST .../reports/advice` | write and store suggestions |

All routes check the parent role and the parent-child link on every call. Unlinked or unknown child: 404. Child: 403.

## Acceptance criteria
1. A child gets 403 on every report route. An unlinked parent gets 404 and Bedrock is not called.
2. Reading never stores anything. Invalid files (not PDF, not JPEG, over 4.5 MB) are rejected before Bedrock.
3. Saved reports contain only the listed fields.
4. Suggestions never see notes, flashcards or tutor text.
5. `npm test` passes, including `tests/reports.test.js` and the report flow in `tests/family.test.js`.
