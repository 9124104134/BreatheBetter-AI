# Testing

## Backend automated tests

Run from the repository root:

```bash
python -m py_compile backend/main.py backend/tests/test_recommendations.py
PYTHONPATH=backend python -m unittest discover -s backend/tests -v
```

The endpoint tests mock Open-Meteo and Gemini calls. They verify the family
routine and AI Companion success/fallback contracts, provider-owned AQI
context, structured response validation, sanitized Gemini error categories,
missing API key, unsupported/invalid inputs, and invalid generated output.
No API key or external network access is required.

## Frontend build

```bash
npm --prefix frontend install --no-package-lock
npm --prefix frontend run build
```

The production build includes the TypeScript project check. The forecast
visualization and AI workspace are separate chunks loaded as their sections
approach the viewport, keeping those modules out of the initial dashboard
bundle.

## Live integration checks

Live provider and Gemini connectivity require the backend deployment and its
`GEMINI_API_KEY`. Keep the key in the backend environment; do not put it in
commands, logs, screenshots, or frontend configuration.

The backend tests do not establish that a deployed API key, account quota, or
model permissions are valid. Confirm a personalized response through an
explicit test request after deploying the backend, and check Render's
sanitized logs if the endpoint returns `general_guidance`.

## Manual browser checks

1. Load the dashboard and check the AQI, pollutant, forecast, and Chennai
   default-location displays.
2. In AI Companion, try a suggested question, all scenario modes, each
   pollutant explanation, and the daily brief. Confirm current readings and
   forecast entries are visibly separate from generated explanations.
3. Use Family Routine Coach with and without optional preferences. Confirm
   personalized and deterministic fallback labels are distinct.
4. Simulate offline/network failure; verify error, retry, and empty states.
   Submit rapidly to check that duplicate AI requests are blocked.
5. Add/edit/delete a family profile and complete a challenge; reload and
   confirm only the browser-local data persists.
6. Check a narrow mobile viewport, keyboard focus, tab controls, and screen
   reader status messages.

## Known gaps

- Automated browser/end-to-end tests are not configured.
- Live Gemini success cannot be asserted without valid deployed credentials
  and a successful provider request.
- Route-specific comparisons and travel measurements are unavailable because
  no routing/exposure data provider is integrated.
