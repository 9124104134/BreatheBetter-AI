# BreatheBetter AI – Urban Air Quality Assistant

BreatheBetter AI helps families understand urban air-quality estimates and use
them when planning everyday activities. It combines a live dashboard,
provider-backed pollutant and forecast data, and an on-demand Gemini-powered
explanation layer.

## Features

- Current AQI estimate and six pollutant cards.
- Twenty-four-hour model-based AQI forecast chart and planner context.
- Family profiles editable in the browser and stored only in local storage.
- Practical indoor-air guidance and a clearly labelled route-planning preview.
- One AI Companion workspace for air-quality questions, what-if comparisons,
  pollutant explanations, and daily clean-air briefs.
- Family Routine Coach with optional age-group, activity, preferred-time, and
  travel-mode preferences.
- Daily Clean-Air Challenge with local progress and streak badges; no
  unsupported carbon-savings estimates.
- Deterministic guidance when Gemini or provider data is unavailable.

## Architecture

The React and TypeScript frontend requests current air-quality data and
forecasts from the FastAPI backend. The backend retrieves pollutant data from
Open-Meteo's CAMS model and calculates AQI estimates. For an explicit AI
request, FastAPI sends relevant provider data and optional category-based
preferences to Gemini using the Google GenAI SDK. AQI, pollutant readings,
timestamps, and forecast values remain backend/provider-owned.

The Gemini API key belongs only in the backend environment variable
`GEMINI_API_KEY`. It must never be added to frontend code. See
[the architecture guide](docs/architecture.md) and
[backend API documentation](backend/README.md).
The user's submitted question is sent to Gemini when requested; users are
warned not to include identifying or sensitive details.

## Data transparency

Air-quality readings and forecasts use Open-Meteo Air Quality API CAMS
model-based estimates. They are not direct CPCB monitoring-station
measurements or official CPCB forecasts. Forecasts are uncertain; follow
official local advisories. The application is informational and does not
provide medical advice.

Chennai is the fixed default location. The route planner does not use a routing
service and does not provide route distances, travel durations, or
route-specific exposure comparisons. Family profiles and Clean-Air Challenge
progress are stored locally in the browser. Saved profile names and notes are
not sent. The family-context API does not include names, diagnoses, or
addresses; avoid entering such details in the free-text question, which is sent
to Gemini when submitted.

## Technology

| Component | Technology |
|---|---|
| Frontend | React, TypeScript, Vite |
| Charts and icons | Recharts, Lucide React |
| Backend | Python, FastAPI, Pydantic |
| AI integration | Google GenAI SDK and Gemini, server-side only |
| Air-quality source | Open-Meteo Air Quality API (CAMS) |
| Deployment targets | Vercel frontend, Render backend |

The backend uses `gemini-3.5-flash-lite` and pins the tested `google-genai`
SDK. Model availability for a particular API key, account, quota, and region
must still be verified through a real deployed request.

## Local setup

### Backend

```bash
cd backend
python -m pip install -r requirements.txt
uvicorn main:app --reload
```

The backend runs at `http://127.0.0.1:8000`; interactive API documentation is
at `/docs`. Set `GEMINI_API_KEY` in the backend process environment to enable
Gemini. Without a key, validated deterministic fallback guidance is returned.

### Frontend

```bash
cd frontend
npm install
npm run dev
```

The Vite development server typically uses `http://localhost:5173`.

## Verification

From the repository root:

```bash
python -m py_compile backend/main.py backend/tests/test_recommendations.py
PYTHONPATH=backend python -m unittest discover -s backend/tests -v
npm --prefix frontend run build
git diff --check
```

The automated backend tests mock provider and Gemini responses; they do not
require credentials or make external calls. A live Gemini connectivity check
requires a valid backend `GEMINI_API_KEY`.

## Production endpoints

- Backend: <https://breathebetter-ai.onrender.com>
- Frontend: <https://breathe-better-ai-frontend.vercel.app/>
- API docs: <https://breathebetter-ai.onrender.com/docs>

The new `/api/ai-companion` endpoint and frontend changes must be deployed
before the production frontend can use these features. Local changes do not
update Render or Vercel automatically. See [backend deployment notes](backend/README.md).

---

**Challenge:** Google Developers Prompt War – Challenge 06  
**Theme:** Urban Air Quality Assistant
