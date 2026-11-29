# BreatheBetter AI – System Architecture

## Overview

BreatheBetter AI combines a React and TypeScript dashboard, a FastAPI service,
Open-Meteo CAMS model data, and optional server-side Gemini explanations.
Chennai is the current fixed default location. The frontend displays that
location rather than silently querying different coordinates.

## Architecture

```text
User
  |
  v
React + TypeScript frontend
  |-- Current AQI and pollutants
  |-- 24-hour forecast and planner
  |-- Family profiles (browser localStorage only)
  |-- Route-planning preview (no route engine)
  |-- AI Companion and Family Routine Coach
  |-- Clean-Air Challenge (browser localStorage only)
  |
  | HTTP requests (Chennai default coordinates)
  v
FastAPI backend
  |-- AQI calculations and forecast processing
  |-- Validated AI request and response schemas
  |-- Deterministic guidance when AI/data is unavailable
  |
  +-----------------------> Open-Meteo Air Quality API (CAMS)
  |                           |
  |<--------------------------+
  |
  +-- Explicit user AI request --> Google GenAI SDK --> Gemini
                                   (server-side only)
```

## Responsibilities and data flow

1. The frontend requests current air quality and the next day of estimates from
   the FastAPI backend.
2. FastAPI retrieves pollutant data from Open-Meteo and calculates pollutant
   sub-indices and an overall AQI estimate using the project's CPCB-style
   breakpoint implementation.
3. The frontend displays those backend/provider values. Gemini never supplies
   AQI values, pollutant readings, timestamps, or forecast entries.
4. Only when a user explicitly submits an AI task does the backend fetch current
   and forecast context and make a Gemini request. Dashboard refreshes do not
   invoke Gemini.
5. Backend schemas validate AI input and structured output. Numeric readings
   in generated prose are rejected. If Gemini, the provider, or validation is
   unavailable, the response is clearly marked general guidance.
6. Local family profiles and challenge progress stay in the user's browser.
   The family-context schema accepts only broad age/activity/time/travel
   categories; profile names and descriptions are not sent. An explicitly
   submitted Ask question is sent to Gemini, and the UI warns users not to
   include names, precise addresses, diagnoses, or other sensitive details.

## Backend API

| Endpoint | Purpose |
|---|---|
| `GET /` | Service information |
| `GET /health` | Health check |
| `GET /api/air-quality` | Current estimate, pollutant readings, and sub-indices |
| `GET /api/air-quality/forecast` | Next 24 forecast estimates |
| `POST /api/family-routine-coach` | Four structured family recommendations |
| `POST /api/ai-companion` | Ask, scenario comparison, pollutant explanation, or daily brief |

Interactive API documentation is available at `/docs` when the service is
running.

## Stack

- Frontend: React, TypeScript, Vite, CSS, Recharts, Lucide React.
- Backend: Python, FastAPI, Pydantic, `google-genai`.
- Air-quality data: Open-Meteo Air Quality API using CAMS model data.
- AI: Gemini through the backend only; API credentials remain in the backend
  environment.
- Deployment: Vercel frontend and Render backend.

The forecast chart and AI workspace are separate frontend chunks. They load
when their sections approach the viewport; their anchor targets remain
available with accessible loading placeholders while chunks load.

## Data sources and limitations

Air-quality concentrations and forecasts are Open-Meteo CAMS model-based
estimates, not direct CPCB monitoring-station measurements or official CPCB
forecasts. Forecasts are uncertain and may differ from local conditions. Follow
official local advisories.

The route planner is a planning preview; it does not calculate roads, route
distances, travel times, or route-specific exposure. The daily routine cards
are sample ideas alongside provider forecast context. The app provides
informational guidance and does not provide medical advice.

## Local checks

From the repository root:

```bash
python -m py_compile backend/main.py backend/tests/test_recommendations.py
PYTHONPATH=backend python -m unittest discover -s backend/tests -v
npm --prefix frontend run build
git diff --check
```

For backend setup and API schemas, see [backend/README.md](../backend/README.md).

---

**Project:** BreatheBetter AI  
**Challenge:** Google Developers Prompt War – Challenge 06  
**Theme:** Urban Air Quality Assistant
