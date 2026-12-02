# Change 0003: Home Assistant integration

## Why

Parents and children want to query planner data via voice assistants (Alexa). Home Assistant is the bridge: it polls a URL and surfaces the data as a sensor, which an LLM assistant can then read and answer questions from.

## Decisions

**Polling, not real-time.** A REST sensor polled every 5 minutes is simpler than a WebSocket feed, needs no extra infrastructure, and is sufficient for the use cases (schedules and upcoming events do not change minute to minute). The `updatedAt` field tells the assistant exactly how fresh the data is.

**Per-account token, not per-family.** Each account (child or parent) has its own 32-byte random token. A parent token returns a summary for each linked child. This lets a family configure one sensor per account and ask Alexa questions about any child by name.

**Token stored in the app table.** `USER#<sub>/HA_TOKEN` with a `token` attribute and a `TokenIndex` GSI on the token value. The summary endpoint looks up the token in the GSI and loads the account profile to determine what to return.

**No authorizer on the summary endpoint.** The token itself is the credential. The endpoint is added before the JWT check in the Lambda handler so API Gateway does not reject it.

**Child and parent roles may both create a token.** An added adult (non-admin parent) can also create a token; the authz check only excludes accounts with no profile.

## Acceptance criteria

- A child or parent can generate, view, rotate and revoke a token from the Integrations page.
- `GET /api/ha/{token}/summary` returns a JSON object with timetable, nextExam, tasksDueSoon and studyThisWeek for a child, or a children array for a parent.
- An invalid or deleted token returns 404. A malformed path (not 64 hex chars) returns 404 without a DB query.
- All HA tests pass. No personal values in tracked files.
