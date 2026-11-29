# BreatheBetter AI – Backend

## 1. Overview

The BreatheBetter AI backend is developed using Python and FastAPI. It provides REST API endpoints to retrieve and process air-quality information and deliver structured responses to the frontend dashboard.

The backend integrates with the Open-Meteo Air Quality API, using CAMS model data to calculate current AQI estimates and provide air-quality forecasts.

## 2. Technology Stack

- **Python** – Backend programming language.
- **FastAPI** – REST API framework.
- **Uvicorn** – ASGI server.
- **Open-Meteo Air Quality API** – External air-quality data source.
- **Google GenAI SDK** – Server-side generation of validated family recommendations.
- **CORS Middleware** – Enables communication between the frontend and backend.

## 3. Features

- Current air-quality data retrieval.
- Pollutant concentration processing.
- CPCB-style AQI calculation.
- Individual pollutant sub-index calculation.
- AQI category classification.
- 24-hour air-quality forecasting.
- Structured JSON responses for personalized or fallback family guidance.
- API health monitoring.

## 4. API Endpoints

**Base URL:**  
`https://breathebetter-ai.onrender.com`

| Method | Endpoint | Description |
|---|---|---|
| GET | `/` | Backend service information |
| GET | `/health` | Checks backend health |
| GET | `/api/air-quality` | Retrieves current air-quality estimates |
| GET | `/api/air-quality/forecast` | Retrieves 24-hour AQI forecast |
| POST | `/api/family-routine-coach` | Generates family routine recommendations from current estimates and forecast |
| POST | `/api/ai-companion` | Generates on-demand answers, scenario guidance, pollutant explanations, or a daily brief |

Interactive documentation:

`https://breathebetter-ai.onrender.com/docs`

### Family Routine Coach

The recommendation endpoint accepts coordinates and optional, category-based
lifestyle context. It does not require names, addresses, diagnoses, or other
sensitive personal information.

```json
{
  "latitude": 13.0827,
  "longitude": 80.2707,
  "family_context": {
    "age_groups": ["child", "adult"],
    "regular_activities": ["school_commute", "walking"],
    "preferred_outdoor_periods": ["morning", "evening"],
    "usual_travel_modes": ["public_transit", "walking"]
  }
}
```

The response contains a validated recommendation for outdoor activity timing,
indoor air, family routines, and sustainable alternatives. Current AQI and
forecast values are copied from the existing air-quality endpoints; Gemini
generates recommendations only and cannot supply or alter those values.

The backend uses the stable `gemini-3.5-flash-lite` model with structured
outputs. The `google-genai` dependency is pinned to the locally verified 3.6.1
SDK version.

Set `GEMINI_API_KEY` in the backend deployment environment. The key is read by
the backend only and must not be added to frontend code or committed. If the
key is absent, Gemini fails, output validation fails, or the AQI/forecast data
is unavailable, the endpoint returns clearly labelled general guidance with a
fallback reason. The response distinguishes CAMS model-based estimates from
official monitoring-station measurements and includes the data limitations.
Gemini failures are logged with a sanitized category and HTTP status. For
allowlisted schema errors, a normalized diagnostic summary of at most 300
characters may be logged. Raw provider messages and response bodies, prompts,
questions, API keys, and request headers are never logged; unrecognized or
echoed content is omitted.

### AI Companion

`POST /api/ai-companion` uses the same server-side Gemini client. The
`mode` is `ask`, `scenario`, `pollutant`, or `briefing`. Scenario mode also
requires one of `outdoor_vs_indoor`, `now_vs_later`, `walking_vs_transit`, or
`outdoor_vs_indoor_family`. Pollutant mode requires a pollutant key from the
six supported pollutants. Ask mode accepts a question up to 500 characters.
Coordinates are range-validated and family context accepts only the same
optional category lists as the family routine endpoint.

Example request:

```json
{
  "latitude": 13.0827,
  "longitude": 80.2707,
  "mode": "scenario",
  "scenario": "now_vs_later",
  "family_context": {
    "age_groups": ["adult"],
    "regular_activities": ["walking"],
    "preferred_outdoor_periods": ["morning"],
    "usual_travel_modes": ["public_transit"]
  }
}
```

The backend fetches the current estimate and forecast itself; callers cannot
submit AQI values. Its response includes the provider-backed current pollutant
readings, pollutant sub-indices, and returned forecast estimates separately
from the generated answer. `status` is `personalized` only after a Gemini
response passes structured validation. Missing credentials, unavailable
provider data, timeouts, provider errors, or invalid output produce
`general_guidance` with a `fallback_reason`. Gemini output is rejected if it
contains numeric readings or values; authoritative numbers remain in the
provider-backed context.

The endpoint performs a Gemini request only after an explicit user action;
dashboard data refreshes do not call it. Prompts are treated as untrusted
input, and family profile names or free-text profile descriptions are not
accepted or sent. In ask mode, the submitted question is sent to Gemini; the
frontend warns users not to include identifying or sensitive details.

## 5. Air Quality Data Processing

The backend retrieves atmospheric pollutant concentrations from the Open-Meteo Air Quality API using the CAMS model.

The following six pollutants are processed:

1. PM2.5
2. PM10
3. Carbon Monoxide (CO)
4. Nitrogen Dioxide (NO2)
5. Sulphur Dioxide (SO2)
6. Ozone (O3)

The backend calculates pollutant sub-indices using CPCB-style breakpoint tables and the corresponding averaging periods.

The overall AQI estimate is determined using valid pollutant sub-indices, subject to the minimum data-coverage requirements.

## 6. Forecast Processing

The forecast endpoint retrieves model-based pollutant forecast data and processes it into hourly AQI estimates.

The frontend uses these responses to display the upcoming 24-hour air-quality trend.

## 7. Local Setup

### Prerequisites

- Python 3.10 or later
- pip

### Installation

Clone the repository:

```bash
git clone https://github.com/9124104134/BreatheBetter-AI.git
cd BreatheBetter-AI/backend
```

Install dependencies:

```bash
pip install -r requirements.txt
```

Run the FastAPI application:

```bash
uvicorn main:app --reload
```

The backend will be available at:

`http://127.0.0.1:8000`

Swagger API documentation:

`http://127.0.0.1:8000/docs`

## 8. Backend Tests

Run the recommendation endpoint tests from the `backend/` directory:

```bash
python -m unittest discover -s tests -v
```

The tests use mocked air-quality and Gemini responses; they do not require API
credentials or call external services.

## 9. Data Source and Limitations

**Data provider:** Open-Meteo Air Quality API  
**Atmospheric model:** Copernicus Atmosphere Monitoring Service (CAMS)

The AQI values are calculated from model-based pollutant concentration estimates. They are not direct CPCB monitoring-station measurements.

Forecast values are model-based estimates, not official CPCB forecasts.

## 10. Deployment

The backend is deployed on Render.

**Production URL:**  
https://breathebetter-ai.onrender.com

After the backend changes are reviewed and pushed by the project owner:

1. In Render, open the service that owns `breathebetter-ai.onrender.com`.
2. Confirm `GEMINI_API_KEY` exists in **Environment** without copying its value
   into code, logs, or screenshots.
3. Use **Manual Deploy → Deploy latest commit** for the selected `main` branch.
4. Test `/api/ai-companion` and `/api/family-routine-coach` through the API docs
   or frontend. A `personalized` status means validated Gemini output; a
   `general_guidance` status is fallback.
5. If fallback is returned, inspect Render logs for the sanitized
   `Gemini request failed category=... http_status=...` entry. Use the category
   to check model availability, permissions, credentials, quota, or network
   settings. Never log the key or provider response body.

## 11. Future Enhancements

- MongoDB Atlas integration.
- Dynamic pollution-aware route recommendations.
- Enhanced personalized recommendations.
- Historical air-quality analysis.

---

**Project:** BreatheBetter AI  
**Challenge:** Google Developers Prompt War – Challenge 06
