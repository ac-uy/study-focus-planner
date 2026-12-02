# 0005 Special days in the calendar

- **Status:** shipped in v2.6.0 (requested by the owner 2026-12-02)
- **Target version:** 2.6.0
- **Touches specs:** `family.md`, `planner-core.md`, `safety-costs.md`

## Why
Some activities happen on specific dates that do not follow the weekly timetable, for example swimming on 16 Thursdays of the year. A weekly "8th period" would show it every week, so these are dated events.

## Decisions (owner, 2026-12-02)
1. Events belong to the child and are stored apart from her planner data, so the child and every linked parent can add, edit and delete all of them without overwriting each other.
2. The child's app does not show who added or changed an event.
3. Events can be read from a photo or PDF of a school calendar, with a review step like school reports. An optional "for whom" text (for example "1ºA") limits the dates to one group. Months without a year get the current school year (September to August).

## Design
| Item | Content |
| --- | --- |
| `USER#<child>` / `EVENT#<id>` | `body` (id, title, date, time, subject, note, series), `updatedAt`, `updatedBy` |

| Route | Who | What |
| --- | --- | --- |
| `GET/POST /api/events` | child | list, add up to 100 at once |
| `POST /api/events/read` | child | read a schedule file, returns a draft |
| `PUT/DELETE /api/events/{id}` | child | edit, delete |
| `.../api/parent/children/{childSub}/events[...]` | linked parent | the same |

`series` groups dates added together, so a whole series can be deleted at once. The Home Assistant summary adds `events` (from today, 120 days).

## Where they show
Student: Calendar (chips in the month grid and the shared panel) and "Today's classes" on Home (today and tomorrow). Parent: tab "Días especiales" on the child page. Home Assistant (integration 0.3.0): lessons today/tomorrow (`events` attribute and in `summary`), the Agenda calendar (timed when there is a time), the Timetable calendar and `study_planner.get_schedule`.

## Acceptance criteria
1. A child and a linked parent can each add, edit and delete every event of that child; an unlinked parent gets 404; a parent gets 403 on the child routes and a child on the parent routes.
2. Reading a file saves nothing; bad files never reach Bedrock; impossible or duplicate dates are dropped.
3. `npm test` passes, including `tests/events.test.js` and the event flows in `tests/family.test.js`.
