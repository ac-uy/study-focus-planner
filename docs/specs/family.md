# Family accounts

Introduced in 2.1.0 (change 0001). Describes current behaviour.

## Roles
- `child`: the student app. Syncs her own data.
- `parent`: a read-only family view of linked children. No personal planner and no sync of study data.
- No profile: the account exists in Cognito but has no role. `/api/me` answers 403 and the app shows a notice with no menu.
- Only a parent can create child accounts (up to 5, duplicate email answers 409). Further parents or role changes are made by the administrator with `tools/admin.mjs` (`show`, `add-parent`, `set-role`, `link`).

## Storage
`USER#<sub>/PROFILE` holds role, name, email, createdAt, createdBy and lastSeen. A link is stored on both sides: `USER#<parent>/CHILD#<child>` and `USER#<child>/PARENT#<parent>`. Role and links are read from the table on each request. They are never taken from the token or the request body. `lastSeen` is updated at most every 10 minutes when a child calls `/api/me`, and never creates a profile.

## What a parent sees
Study minutes and sessions, streak, tasks, exams, exam weeks, grades with trends, goals and study goals, timetable and last active time.

Not shared: notes, flashcards, tutor conversations, photos, the plan, design choices and usage counters. The server copies each shared field one by one with length limits (`shareCore`, `shareSessions`), so a new field in the child's data is not shared until it is added there.

## Other adults (since 2.2.0, change 0002)
- The family admin is a parent without `addedBy` in the profile. The admin can add up to 4 other adults ("Add an adult": name and email, Cognito invitation). Duplicate email answers 409.
- An added adult is a parent who can only look: no creating children, no adding adults. They are linked to all the admin's children now and to children created later (`USER#<admin>/ADULT#<adult>` records who was added).
- Children see added adults in their notice. Removing an adult is done with the admin tool.

## Pages (parent)
- Menu: Family, Add a child and Add an adult for the admin. An added adult sees only Family.
- Family: one card per child with the week's figures and the top attention items. Data per child is loaded once and reused for 60 seconds.
- Child page: tabs Summary, Study, Tasks, Grades, Goals. Everything is read only.
- Add a child: name and email. The child receives the Cognito invitation email.

## School reports (since 2.5.0, change 0004)
- Tab **Boletines** on the child page. A parent uploads a PDF (up to 4 MB) or up to 5 photos. Nova 2 Lite reads year, term, date, subjects with grade, grade as printed and teacher comment, and the tutor comment. The parent reviews and corrects the draft; nothing is saved before **Save**. The file is not stored.
- Word grades become numbers: Insuficiente 3, Suficiente 5, Bien 6, Notable 7.5, Sobresaliente 9.5. Impossible grades (outside 0 to 10) are stored as unknown.
- Shown: evolution chart and table per subject, needs-attention list (same rules as the student's Results page, using the report grades and the planner's study minutes), the last report's comments, AI suggestions and the list of saved reports (edit, delete).
- Suggestions (Nova Lite) see the reports, study minutes per subject in the last 30 days and upcoming exams, nothing else. The last ones are stored and marked outdated when reports change.
- Every linked parent sees and edits the reports. The child never sees them. No upload limit.

## Child view (since 2.8.0)
- "Ver como <name>" on the child page opens the student app at `#/as/<childSub>/<page>` with her data (the same filtered copy as the family pages, plus her special days), read only.
- Controls that change data are disabled and their actions refused; only view actions run (filters, search, month arrows, tabs, language). The store neither saves nor syncs while it is open, and the parent's own state is restored on leaving.
- Notes, flashcards and tutor show "Privado". Nothing new is shared, so the child's "who can see my progress" notice is unchanged (owner's decision).

## Features (since 2.10.0)
- Tab **Funciones** on the parent's child page: each page (calendar, exam weeks, plan, tasks, results, tutor, flashcards, notes, goals, streaks, statistics, timer, timetable, history, design) and extra (music, sounds, tutor photos, photo review of tasks, AI exams, AI flashcards, AI steps for goals) can be switched on or off, separately for the web and for the Android app.
- Stored at `USER#<child>/FLAGS` as `{feature: {web, app}}`; a missing entry means on. Unknown features are dropped on save. Home is always on.
- The child gets her flags in `/api/me`; hidden pages leave the menu and their buttons disappear. Changes apply the next time she opens or reloads the app.
- The server enforces them: AI and music routes of a feature that is off return 403 `feature disabled`. The app is recognised by the `x-sp-client: app` header, which the web code sends when the user agent contains `StudyPlannerApp/`.
- The child view (read only) still shows every page.

## Special days (since 2.6.0, change 0005)
- Dated events that do not follow the weekly timetable (swimming, trips). Tab **Días especiales** on the parent's child page, and a panel under the student's Calendar.
- The child and every linked parent can add, edit and delete all events; the child's app does not show who did it.
- Add one or several dates by hand, or read them from a photo or PDF of a school calendar (optional "for whom", for example 1ºA, and optional activity name), then review before saving. Dates added together form a series that can be deleted at once.

## Pages (child)
Home card and Design card explaining who can see her progress. See `design-i18n.md`.

## Errors
Unlinked child data: 404. A child on a parent route: 403. A parent without children sees an empty state with a link to the add form.

## Tests
`tests/authz.test.js` (every route against child, parent, unlinked parent, no profile and crafted bodies) and `tests/family.test.js` (both roles, no-profile and `/api/me` failure in the browser).

## Known gaps
Adults cannot be removed from the app. No usage counts or activity log yet.

## Integrations page (since 2.3.0)
Parents (the family admin and other adults with the parent menu) have an **Integrations** page in the sidebar. From there they generate, view, rotate and revoke an HA access token; a parent's token covers all linked children. Since 2.6.1 children have no Integrations page and the token routes answer 403 for them (owner's decision). A child token created before 2.6.1 would keep working for her own summary until revoked. See `docs/ha-integration.md` for the full guide.
