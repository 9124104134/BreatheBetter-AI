# BreatheBetter AI – Frontend

The React and TypeScript dashboard presents backend-provided air-quality data
and lets people request family-oriented AI explanations.

## Features

- Current AQI estimate, pollutant cards, and 24-hour forecast chart.
- Forecast-aware daily planner and non-route-specific travel planning preview.
- Family profiles saved in browser local storage.
- Responsive AI Companion for questions, scenario comparisons, pollutant
  explanations, daily briefs, and family routine recommendations.
- Daily Clean-Air Challenge with device-local progress.
- Chennai fixed-default location label, loading/error handling, and
  provider/model disclosure.

The frontend never calls Gemini directly and contains no Gemini credentials.
It sends only optional category-based family context with AI requests. Local
family profile names and routine descriptions remain in browser storage. When
a user explicitly submits a question, that text is sent to Gemini; the UI
warns users not to include names, precise addresses, diagnoses, or other
sensitive details.

## Backend API

The app uses the deployed FastAPI backend at
`https://breathebetter-ai.onrender.com`.

| Endpoint | Purpose |
|---|---|
| `GET /api/air-quality` | Current estimate, pollutant concentrations, and sub-indices |
| `GET /api/air-quality/forecast` | Next 24 forecast estimates |
| `POST /api/family-routine-coach` | Structured family routine guidance |
| `POST /api/ai-companion` | Ask, what-if, pollutant, and briefing requests |

The AI endpoints fetch air-quality context on the backend. Gemini-generated
text is displayed separately from AQI, pollutant, and forecast data. A response
is labelled personalized only when Gemini returns valid structured output;
otherwise deterministic general guidance is labelled clearly.

## Local setup and verification

```bash
npm install
npm run dev
npm run build
```

The build command runs TypeScript project checks and creates a Vite production
build. The backend must include the `/api/ai-companion` endpoint before using
the new AI tools against production. A local frontend can connect to the
configured production backend. The backend base URL and endpoint paths are
centralized in `src/api.ts`; change them there for local backend development.
The forecast chart and AI workspace are loaded in separate chunks as their
sections approach the viewport.

## Data and interface limitations

Chennai is the fixed default; there is no dynamic location selector. Air
quality is based on Open-Meteo CAMS model estimates, not direct CPCB station
measurements or official CPCB forecasts. Route Planner is a planning preview:
no routing service, distances, durations, or route-specific exposure
comparisons are provided.

Family profiles and challenge progress are stored only in local storage on
this device. Clearing browser storage removes them.

---

**Project:** BreatheBetter AI  
**Challenge:** Google Developers Prompt War – Challenge 06
