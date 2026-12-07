# Changelog

Format: newest first. Versions are explained in `docs/process.md`.

## [Unreleased]

### Added
- **Android app 1.0.0** (`android/`): a WebView shell for phones where the browser is blocked. It opens only the planner and its sign-in page, takes photos with the camera for the tutor, task review and special days, and identifies itself so the "app" feature flags apply. Installed directly as an APK; see `android/README.md`.

- Planned: phase 2 of family accounts (usage counts, activity tab).

## [2.13.1] - 2026-12-02

### Changed
- "Como el fondo" now gives every background its own soft card colour in light mode (for example pale blue on Cielo, mint on Menta, cream on Cuaderno), not only Atardecer pastel. Dark mode and photo backgrounds keep the usual colour.

## [2.13.0] - 2026-12-02

### Added
- Design → Background → **Card colour**: soft colours or any custom colour for the cards, the tiles inside them, text fields and the side menu, on every background. Text turns light on a dark colour and dark on a light one. "Como el fondo" keeps each background's own look (white, or rose on Atardecer pastel). Works together with the transparency sliders.

## [2.12.0] - 2026-12-02

### Added
- Design → Background → **Transparency**: two sliders (0-100 %) for the cards with the tiles inside them, and for the side menu. They apply while dragging and are saved with the rest of the design. "Como el fondo" goes back to the background's own look. Text fields stay solid; the menu that slides in on a phone stays solid too.

### Changed
- "Atardecer pastel" background: cards, the menu and the tiles inside them (calendar days, flashcards, inputs, chips) are soft rose instead of white, to match the gradient. Other backgrounds are unchanged.

## [2.11.0] - 2026-12-02

### Added
- **AI metering**, the first step towards paid plans: every AI reply's tokens and cost are added up per child, per month, per feature and per model (`METER#<yyyy-mm>`). AI used by a parent about a child (reading reports, advice, calendars) counts for that child. Prices are EU on-demand Bedrock prices in `lambda/api/pricing.js`.
- `node tools/admin.mjs usage [--month YYYY-MM]` shows the cost per account and feature.

### Fixed
- `docs/architecture.md` listed the old model for the tutor; it uses Nova 2 Lite since 2.9.0.
- `tools/admin.mjs` could not find the table once the stack passed 100 resources; it now pages through them.

## [2.10.0] - 2026-12-02

### Added
- **Feature flags** per child: tab "Funciones" on the parent's child page switches each page and extra (music, sounds, tutor photos, photo review, AI exams, AI flashcards, AI goal steps) on or off, separately for the web and for the Android app (coming next). Everything is on by default.
- The server enforces them: AI and music requests for a switched-off feature get 403. The app identifies itself with the `x-sp-client: app` header.

## [2.9.0] - 2026-12-02

### Changed
- Tutor feedback on her attempts: it checks the work first, says "¡Correcto!" only when it is correct and adds one sentence naming the key ideas she used; when it is wrong it says so plainly, explains why the step fails and asks a question, without giving the corrected step, formula, method or value.
- The tutor always uses Nova 2 Lite (temperature 0.2). In testing, the old text model called a wrong equation correct.
- A second check on each tutor reply removes any fix that slipped in and avoids "almost right" verdicts. About one second slower per reply.
- `tools/tutor-calibration.js` to try the tutor on correct and wrong attempts.

## [2.8.0] - 2026-12-02

### Added
- **Child view** for parents: "Ver como <name>" on the child's page opens the student app exactly as she sees it (home, calendar with special days, tasks, plan, results, goals, statistics, timetable, history and so on), with her data, **read only**. A banner says so and leads back to the family view.
- Read only is enforced in three places: controls that would change data are disabled, their actions are refused even if clicked, and the store does not save or send anything while the child view is open. The parent's own browser state is put back when leaving.
- Notes, flashcards and the tutor show "Privado": their content is never sent to parents.

## [2.7.3] - 2026-12-02

### Changed
- The music player starts on youtube.com, the address her other study app uses successfully, and falls back to youtube-nocookie.com only if the player does not start. Before it was the other way round, so on networks that block the nocookie address the player stayed silent for 12 seconds or more.

## [2.7.2] - 2026-12-02

### Added
- An **Editar** button on every row of the task list. It opens the task page, where title, subject, time, type, due date, objective and done can be changed.

## [2.7.1] - 2026-12-02

### Changed
- Music search adds "audio" to what she typed (unless it is already there). It favours lyric and audio uploads, because many official music videos refuse to play inside other websites even when YouTube lists them as embeddable. All safety filters stay the same, and the text filter still checks exactly what she typed.

## [2.7.0] - 2026-12-02

### Changed
- Tasks have a **type** instead of a priority: Deberes (homework), Proyecto (project) or No obligatoria (optional). Existing tasks become homework; the old priority stays in the data but is no longer shown. The task list filter, the home chart ("Pending tasks by type") and the parent's Tasks tab use the type.
- A task's time can be 0 minutes. Before, 0 was saved as 30.

## [2.6.1] - 2026-12-02

### Changed
- Only parents connect Home Assistant: the Integrations page is gone from the student menu, and `/api/ha/token` answers 403 to children. A parent's token already covers all linked children.

## [2.6.0] - 2026-12-02

Special days in the calendar (`docs/changes/0005-special-days`).

### Added
- Dated events (for example swimming or trips) shared by the student and her parents: both can add, edit and delete all of them. Several dates at once, by hand or read from a photo or PDF of the school calendar (with an optional group such as "1ºA"), with a review step before saving.
- Shown in the student's Calendar and on Home ("today" and "tomorrow"), in the parent tab "Días especiales", and in the Home Assistant summary (`events`).
- Routes `GET/POST /api/events`, `POST|PUT|DELETE /api/events/{eventId}` and the same under `/api/parent/children/{childSub}/events`.
- `tests/events.test.js` (34 checks) and event flows in `tests/family.test.js`.

## [2.5.0] - 2026-12-02

School reports for parents (`docs/changes/0004-school-reports`).

### Added
- **Boletines** tab on each child's page: upload a PDF or photos of a school report. Nova 2 Lite reads subjects, grades and comments; the parent reviews and corrects them before saving. The file is not stored.
- Evolution chart and table per subject, a "needs attention" list with the teachers' comments, and AI suggestions (strengths, where to focus and one concrete action per subject) that also use the study minutes and upcoming exams.
- Routes `GET /api/parent/children/{childSub}/reports` and `POST|PUT|DELETE /api/parent/children/{childSub}/reports/{reportId}` (`read`, `advice`, or a report id).
- `tests/reports.test.js` (39 checks) and the report flow in `tests/family.test.js`.

## [2.4.0] - 2026-12-02

### Added
- Home Assistant summary: `exams` (all upcoming exams), `tasksOpen` (open tasks with a due date) and `study` (minutes today, streak, minutes per day for 14 days and per week for 8 weeks, minutes by subject for 30 days, progress of each study goal). Used by the calendars and charts of the `ha-study-planner` integration 0.2.0. All fields are copied one by one with length limits.

### Fixed
- The Home Assistant summary always answered 404: the token lookup used the DynamoDB reserved word `token` without a placeholder. Lookup errors are now logged and answer 500 instead of 404, and the test fake rejects reserved words.

## [2.3.1] - 2026-11-22

### Added
- Integrations page shows a connection code (API address and token) for the Home Assistant integration (ha-study-planner).



## [2.3.0] - 2026-11-21

Home Assistant integration (`docs/changes/0003-ha-integration`).

### Added
- `POST /api/ha/token` and `DELETE /api/ha/token`: generate, rotate and revoke a 32-byte hex access token (JWT-authenticated).
- `GET /api/ha/{token}/summary`: unauthenticated endpoint, identified by the token. Returns timetable, nextExam, tasksDueSoon and studyThisWeek for a child account, or a children array for a parent. Includes `updatedAt` (ISO 8601) and `lang`.
- `TokenIndex` GSI on the DynamoDB table (partition key: `token`).
- `HA_TOKEN` DynamoDB item shape: `USER#<sub>/HA_TOKEN` with `token` and `createdAt`.
- **Integrations page** in the sidebar for both child and parent roles: generate, view, rotate and revoke the token, with the HA YAML and a setup guide.
- `plug` icon in `icons.js`.
- Translations for all new keys in both `es` and `en`.
- `tests/ha.test.js` with 11 assertions covering token lifecycle and summary content.
- `docs/ha-integration.md`: full guide with YAML, template sensor examples and Alexa setup.

### Changed
- CORS allowed methods now include DELETE.
- `nav` count for student role increased by 1 (Integrations added to STUDENT_PAGES and PARENT_PAGES, not VIEWER_PAGES).

## [2.2.0] - 2026-11-21

Other adults in the family (`docs/changes/0002-family-adults`).

### Added
- The family admin can add other adults ("Add an adult"). They see all the admin's children, read only.
- `GET/POST /api/parent/adults`; `GET /api/me` returns `admin` and the added adults.

### Changed
- Creating child accounts now needs the family admin; an added adult cannot create children or adults.
- The Lambda stays within the same Cognito permission (create users in this pool).

## [2.1.0] - 2026-11-21

Family accounts, phase 1 (`docs/changes/0001-family-accounts`).

### Added
- Roles: parent and child. `GET /api/me`, `GET/POST /api/parent/children`, `GET /api/parent/children/{childSub}/data`.
- Parent family view (read only): overview per child, child page with Summary, Study, Tasks, Grades and Goals tabs.
- Parents can create child accounts (up to 5).
- Notice for the child on the home page and a "Who can see my progress" card on the Design page.
- Screen for accounts without a role.
- App version shown in the sidebar.
- `tools/admin.mjs` to set roles and link accounts.
- Tests: `tests/authz.test.js`, `tests/family.test.js`.

### Changed
- The two Cognito users in the stack have a retain policy, so removing them from the template later will not delete the accounts.
- The Lambda may create users in this user pool only.

## [2.0.0] - 2026-11-21

Baseline of the new app, served at `/next/`. Work before this point was not under version control, so this entry summarises everything built so far.

### Added
- Pages: home, calendar, exam weeks, study plan, tasks, results (grades), study tutor, flashcards, notes, goals and achievements, streaks, statistics, timer, timetable, study history, design.
- Results: grades with averages, trends and a "needs attention" list.
- AI features (Amazon Bedrock): Socratic tutor with photos, photo review of handwritten work, mini exams, flashcards from notes, goal step suggestions.
- 29 background sounds: 16 public domain recordings from Wikimedia Commons looped with crossfade, the rest generated in the browser.
- Music search and player (YouTube): typed text check, strict safe search, Music-category and age-restriction screening, pasted-link check, automatic next song, fallback between the two official embed addresses, message when a device blocks YouTube.
- Design: 8 colours plus custom, light/dark/system, 4 corner shapes, 10 fonts, 18 backgrounds (8 animated), own photo.
- Quote on every page load with a refresh button; line icons in the menu.
- Cloud sync in four sections, import of the v1 data on first sign-in.
- Cost controls: monthly budget alerts and anomaly detection.
- Tests in the repository (`npm test`), including a check that no personal or deployment value is in a tracked file.
- Deployment values (account, region, emails, budget) read from `infra/config.local.json`, which git ignores. `infra/config.example.json` shows the shape. The deployed stack is unchanged by this.

### Known gaps
- No parent accounts yet (planned in 0001).
- Names of artists are allowed in music search, so explicit songs by allowed artists rely on YouTube's own filters and the title check.
- School-managed devices may block the YouTube player.

## [1.0.0]

The original single page in `web/`: timer, tasks, goals, 7-day chart, settings, English and Spanish, simple AI step suggestions. Still served at the site root.
