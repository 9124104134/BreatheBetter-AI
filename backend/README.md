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
- Structured JSON responses.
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

Set `GEMINI_API_KEY` in the backend deployment environment. The key is read by
the backend only and must not be added to frontend code or committed. If the
key is absent, Gemini fails, output validation fails, or the AQI/forecast data
is unavailable, the endpoint returns clearly labelled general guidance with a
fallback reason. The response distinguishes CAMS model-based estimates from
official monitoring-station measurements and includes the data limitations.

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
git clone https://github.com/9124104134/BreatheBetter-AI/edit/main/backend/README.md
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

## 11. Future Enhancements

- Gemini-powered personalized air-quality assistance.
- MongoDB Atlas integration.
- Dynamic pollution-aware route recommendations.
- Enhanced personalized recommendations.
- Historical air-quality analysis.

---

**Project:** BreatheBetter AI  
**Challenge:** Google Developers Prompt War – Challenge 06
