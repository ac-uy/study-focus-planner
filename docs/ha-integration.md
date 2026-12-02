# Home Assistant Integration

The Study Planner exposes a read-only REST endpoint that Home Assistant can poll every few minutes. Once configured, an LLM assistant in Home Assistant (such as one driven by Alexa Media Player) can answer questions like "What classes do I have today?", "When is the next exam?", or — for a parent account — "What does each child have this week?"

## What the integration provides

The endpoint returns a JSON snapshot that includes:

- **account**: role (child or parent) and name.
- **timetable**: the weekly timetable, keyed by day name (monday…friday). Each day is a list of slots.
- **nextExam**: the nearest upcoming exam with subject, date and days remaining.
- **tasksDueSoon**: tasks due within the next 7 days (today through today+7), sorted by due date. Does not include overdue tasks.
- **tasksOverdue**: tasks that are past their due date and not yet done, sorted by due date (oldest first). Useful for voice assistants answering "what is overdue?".
- **studyThisWeek**: minutes studied since Monday and the weekly goal.
- **children**: for parent accounts, the same fields per child.
- **lang**: language of the request (`en` or `es`).
- **updatedAt**: ISO 8601 timestamp when the snapshot was generated. Use this to tell an assistant when the data was last refreshed.

The data refreshes whenever Home Assistant polls the URL (default: every 5 minutes). If an assistant says the data is out of date, check the `updatedAt` field and wait until the next poll.

## Generate a token in the app

1. Sign in with a parent account and go to **Integrations** in the sidebar (student accounts do not have this page).
2. Click **Generate token**.
3. Copy or note the token shown — you will not see it again after closing the page.
4. If you revisit the Integrations page, the page shows the rotate/revoke controls without redisplaying the token value. To see the token again you must rotate it (which generates a new one).
5. The page shows the YAML block to paste into Home Assistant.

Clicking **Generate token** again rotates the token; the old one stops working immediately. **Revoke** removes the token entirely.

## Home Assistant YAML configuration

Add this to your `configuration.yaml` or a file in your `packages/` directory, then restart Home Assistant.

```yaml
rest:
  - resource: "YOUR_API_URL/api/ha/YOUR_TOKEN/summary?lang=es"
    scan_interval: 300
    sensor:
      - name: "Study Planner"
        unique_id: "study_planner_summary"
        value_template: "{{ value_json.updatedAt }}"
        json_attributes:
          - account
          - timetable
          - nextExam
          - tasksDueSoon
          - tasksOverdue
          - studyThisWeek
          - children
          - lang
          - updatedAt
```

Replace `YOUR_API_URL` and `YOUR_TOKEN` with the values from the Integrations page. Use `lang=en` or omit it for English.

## Template sensor examples

After adding the sensor above, you can derive simpler sensors from it.

**Next exam:**

```yaml
template:
  - sensor:
      - name: "Next exam"
        state: >
          {% set e = state_attr('sensor.study_planner', 'nextExam') %}
          {% if e %}{{ e.subject }} – {{ e.date }} ({{ e.daysLeft }} days){% else %}None{% endif %}
```

**Classes today:**

```yaml
template:
  - sensor:
      - name: "Classes today"
        state: >
          {% set days = ['monday','tuesday','wednesday','thursday','friday'] %}
          {% set today = now().weekday() %}
          {% if today < 5 %}
            {% set tt = state_attr('sensor.study_planner', 'timetable') %}
            {% set slots = tt[days[today]] if tt and days[today] in tt else [] %}
            {{ slots | join(', ') if slots else 'No classes' }}
          {% else %}Weekend{% endif %}
```

**Tasks due today:**

```yaml
template:
  - sensor:
      - name: "Tasks due today"
        state: >
          {% set today = now().strftime('%Y-%m-%d') %}
          {% set tasks = state_attr('sensor.study_planner', 'tasksDueSoon') | selectattr('due', 'eq', today) | list %}
          {{ tasks | map(attribute='title') | join(', ') if tasks else 'None' }}
```

## Storing raw JSON for an LLM assistant

If you are using an LLM assistant in Home Assistant (for example, with the Local AI or OpenAI conversation integration), you can store the full JSON in an `input_text` entity so the assistant can read it directly.

```yaml
automation:
  - alias: "Refresh Study Planner JSON"
    trigger:
      - platform: state
        entity_id: sensor.study_planner
    action:
      - service: input_text.set_value
        target:
          entity_id: input_text.study_planner_raw
        data:
          value: "{{ state_attr('sensor.study_planner', 'account') | to_json }}"
```

Add `input_text.study_planner_raw` to your LLM assistant's context so it can answer detailed questions.

## Alexa routine setup

Alexa does not read Home Assistant sensors natively, but it can with the **Alexa Media Player** HACS integration.

1. Install Alexa Media Player from HACS.
2. Create an Alexa routine in the Alexa app or in Home Assistant.
3. In the routine, use the "Speak" action with a template that reads the sensor:
   ```
   The next exam is {{ state_attr('sensor.study_planner', 'nextExam').subject }}
   on {{ state_attr('sensor.study_planner', 'nextExam').date }}.
   ```
4. Trigger the routine with a voice phrase like "Alexa, what is the next exam?"

## Troubleshooting

**The data looks stale:** check the `updatedAt` attribute on the sensor. If it is old, Home Assistant may have stopped polling. Check the HA logs for errors on the `rest` sensor.

**The token stopped working:** if you rotated the token from the app, update the URL in `configuration.yaml` and restart HA (or reload the YAML configuration from Developer Tools → YAML).

**The endpoint returns 404:** the token may have been revoked. Generate a new one from the Integrations page and update the YAML.

## Recommended: the Home Assistant integration

Instead of the YAML above, install the custom integration `ac-uy/ha-study-planner` (Settings > Marketplace on Home Assistant 2026.11 or newer, HACS before) and paste the **connection code** shown on the Integrations page right after you generate or rotate the token. It creates the sensors and a response service for you, and asks for a new code if the token is rotated. The code is the API address and the token in one string, so treat it like the token.

