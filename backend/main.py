
import asyncio
import json
import os
from datetime import datetime
from zoneinfo import ZoneInfo
from math import floor, isfinite
from typing import Literal

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
import httpx
from pydantic import BaseModel, Field, ValidationError, validator


# --------------------------------------------------
# FASTAPI APPLICATION
# --------------------------------------------------

app = FastAPI(
    title="BreatheBetter AI API",
    description="Urban Air Quality Assistant for healthier daily routines",
    version="2.1.0"
)


# --------------------------------------------------
# CORS CONFIGURATION
# --------------------------------------------------

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "https://breathe-better-ai-frontend.vercel.app",
    ],
    allow_origin_regex=(
        r"https://breathe-better-ai-frontend-[a-z0-9]+-"
        r"sai-shruthi-v\.vercel\.app"
    ),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


TIMEZONE = ZoneInfo("Asia/Kolkata")

AIR_QUALITY_REQUEST_TIMEOUT_SECONDS = 12
GEMINI_REQUEST_TIMEOUT_SECONDS = 10
GEMINI_HTTP_TIMEOUT_MILLISECONDS = GEMINI_REQUEST_TIMEOUT_SECONDS * 1000
GEMINI_MODEL = "gemini-2.5-flash"

DATA_LIMITATIONS = (
    "Air-quality values and forecasts are Open-Meteo CAMS model-based "
    "estimates, not direct CPCB monitoring-station measurements or official "
    "health alerts. Forecasts are uncertain and may differ from local "
    "conditions. Follow official local advisories."
)


class StrictModel(BaseModel):
    class Config:
        extra = "forbid"


class FamilyLifestyleContext(StrictModel):
    age_groups: list[Literal["child", "adult", "senior"]] = Field(
        default_factory=list
    )
    regular_activities: list[
        Literal[
            "walking",
            "cycling",
            "outdoor_exercise",
            "school_commute",
            "gardening",
            "public_transit_commute",
        ]
    ] = Field(default_factory=list)
    preferred_outdoor_periods: list[
        Literal["morning", "afternoon", "evening"]
    ] = Field(default_factory=list)
    usual_travel_modes: list[
        Literal[
            "walking",
            "cycling",
            "public_transit",
            "car",
            "two_wheeler",
        ]
    ] = Field(default_factory=list)

    @validator(
        "age_groups",
        "regular_activities",
        "preferred_outdoor_periods",
        "usual_travel_modes",
    )
    def limit_context_items(cls, items):
        if len(items) > 8:
            raise ValueError("Provide no more than eight values per context field.")
        return items


class FamilyRoutineCoachRequest(StrictModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    family_context: FamilyLifestyleContext = Field(
        default_factory=FamilyLifestyleContext
    )


class GeneratedRecommendation(StrictModel):
    category: Literal[
        "outdoor_activity_timing",
        "indoor_air_improvement",
        "family_daily_routine",
        "sustainable_alternative",
    ]
    title: str = Field(min_length=3, max_length=80)
    action: str = Field(min_length=8, max_length=400)
    why_relevant: str = Field(min_length=8, max_length=300)
    environmental_impact_explanation: str = Field(
        min_length=3, max_length=240
    )


class GeminiRecommendations(StrictModel):
    recommendations: list[GeneratedRecommendation] = Field(
        min_items=4, max_items=4
    )


class AirQualityContext(StrictModel):
    source: str
    data_type: str
    current: dict
    forecast: list[dict]


class FamilyRoutineCoachResponse(StrictModel):
    status: Literal["personalized", "general_guidance"]
    data_status: Literal["available", "partial", "unavailable"]
    air_quality_context: AirQualityContext | None
    recommendations: list[GeneratedRecommendation] = Field(
        min_items=4, max_items=4
    )
    data_limitations: str
    fallback_reason: str | None = None


class GeminiRequestError(Exception):
    pass


RECOMMENDATION_CATEGORIES = {
    "outdoor_activity_timing",
    "indoor_air_improvement",
    "family_daily_routine",
    "sustainable_alternative",
}


# --------------------------------------------------
# AQI BREAKPOINTS
# --------------------------------------------------

AQI_BREAKPOINTS = {
    "pm2_5": [
        (0, 30, 0, 50),
        (31, 60, 51, 100),
        (61, 90, 101, 200),
        (91, 120, 201, 300),
        (121, 250, 301, 400),
    ],
    "pm10": [
        (0, 50, 0, 50),
        (51, 100, 51, 100),
        (101, 250, 101, 200),
        (251, 350, 201, 300),
        (351, 430, 301, 400),
    ],
    "nitrogen_dioxide": [
        (0, 40, 0, 50),
        (41, 80, 51, 100),
        (81, 180, 101, 200),
        (181, 280, 201, 300),
        (281, 400, 301, 400),
    ],
    "sulphur_dioxide": [
        (0, 40, 0, 50),
        (41, 80, 51, 100),
        (81, 380, 101, 200),
        (381, 800, 201, 300),
        (801, 1600, 301, 400),
    ],
    "carbon_monoxide": [
        (0.0, 1.0, 0, 50),
        (1.1, 2.0, 51, 100),
        (2.1, 10.0, 101, 200),
        (10.1, 17.0, 201, 300),
        (17.1, 34.0, 301, 400),
    ],
    "ozone": [
        (0, 50, 0, 50),
        (51, 100, 51, 100),
        (101, 168, 101, 200),
        (169, 208, 201, 300),
        (209, 748, 301, 400),
    ],
}


SEVERE_THRESHOLDS = {
    "pm2_5": 250,
    "pm10": 430,
    "nitrogen_dioxide": 400,
    "sulphur_dioxide": 1600,
    "carbon_monoxide": 34.0,
    "ozone": 748,
}


POLLUTANT_NAMES = {
    "pm2_5": "PM2.5",
    "pm10": "PM10",
    "carbon_monoxide": "Carbon Monoxide",
    "nitrogen_dioxide": "Nitrogen Dioxide",
    "sulphur_dioxide": "Sulphur Dioxide",
    "ozone": "Ozone",
}


POLLUTANT_UNITS = {
    "pm2_5": "µg/m³",
    "pm10": "µg/m³",
    "carbon_monoxide": "mg/m³",
    "nitrogen_dioxide": "µg/m³",
    "sulphur_dioxide": "µg/m³",
    "ozone": "µg/m³",
}


POLLUTANTS = list(POLLUTANT_NAMES.keys())


# --------------------------------------------------
# COMMON AQI FUNCTIONS
# --------------------------------------------------

def get_aqi_category(aqi):
    if aqi <= 50:
        return "Good"
    elif aqi <= 100:
        return "Satisfactory"
    elif aqi <= 200:
        return "Moderate"
    elif aqi <= 300:
        return "Poor"
    elif aqi <= 400:
        return "Very Poor"

    return "Severe"


def calculate_sub_index(pollutant, concentration):
    """
    Calculate a CPCB-breakpoint-based approximate sub-index.
    """

    if concentration is None or not isfinite(concentration):
        return None

    if concentration < 0:
        return None

    if pollutant == "carbon_monoxide":
        concentration = floor(concentration * 10) / 10
    else:
        concentration = floor(concentration)

    if concentration >= SEVERE_THRESHOLDS[pollutant]:
        return 401

    for c_low, c_high, i_low, i_high in AQI_BREAKPOINTS[pollutant]:

        if c_low <= concentration <= c_high:

            sub_index = (
                (i_high - i_low)
                / (c_high - c_low)
                * (concentration - c_low)
                + i_low
            )

            return round(sub_index)

    return None


def calculate_overall_aqi(sub_indices):
    """
    Calculate overall AQI from valid pollutant sub-indices.
    Requires at least three pollutants, including PM2.5 or PM10.
    """

    valid_pollutants = list(sub_indices.keys())

    has_particulate_data = (
        "pm2_5" in valid_pollutants
        or "pm10" in valid_pollutants
    )

    if len(valid_pollutants) < 3 or not has_particulate_data:
        return {
            "aqi": None,
            "aqi_display": "Insufficient data",
            "category": None,
            "dominant_pollutant": None,
            "valid_pollutant_count": len(valid_pollutants),
            "minimum_pollutants_required": 3,
            "particulate_data_available": has_particulate_data,
            "calculation_method": "CPCB breakpoint interpolation"
        }

    dominant_key = max(
        valid_pollutants,
        key=lambda key: sub_indices[key]["sub_index"]
    )

    overall_aqi = sub_indices[dominant_key]["sub_index"]

    return {
        "aqi": overall_aqi,
        "aqi_display": (
            "401+" if overall_aqi == 401 else str(overall_aqi)
        ),
        "category": get_aqi_category(overall_aqi),
        "dominant_pollutant": POLLUTANT_NAMES[dominant_key],
        "valid_pollutant_count": len(valid_pollutants),
        "minimum_pollutants_required": 3,
        "particulate_data_available": has_particulate_data,
        "calculation_method": "CPCB breakpoint interpolation"
    }


# --------------------------------------------------
# CURRENT AQI HELPER
# --------------------------------------------------

def get_hourly_average(
    hourly_data,
    pollutant,
    window_size,
    minimum_values
):
    """
    Calculate an average from the latest available
    hourly observations that are not in the future.
    """

    times = hourly_data.get("time", [])
    values = hourly_data.get(pollutant, [])

    now = datetime.now(TIMEZONE)
    observations = []

    for timestamp, value in zip(times, values):

        if value is None:
            continue

        try:
            observation_time = datetime.fromisoformat(
                timestamp.replace("Z", "+00:00")
            )

            if observation_time.tzinfo is None:
                observation_time = observation_time.replace(
                    tzinfo=TIMEZONE
                )

            if observation_time <= now:
                observations.append(
                    (observation_time, float(value))
                )

        except (ValueError, TypeError):
            continue

    observations.sort(key=lambda item: item[0])
    observations = observations[-window_size:]

    valid_values = [
        value
        for _, value in observations
        if isfinite(value) and value >= 0
    ]

    if len(valid_values) < minimum_values:
        return {
            "average": None,
            "valid_hours": len(valid_values),
            "required_hours": minimum_values,
            "window_hours": window_size
        }

    return {
        "average": sum(valid_values) / len(valid_values),
        "valid_hours": len(valid_values),
        "required_hours": minimum_values,
        "window_hours": window_size
    }


# --------------------------------------------------
# FORECAST HELPER
# --------------------------------------------------

def calculate_forecast_average(
    values,
    start_index,
    window_size,
    minimum_values
):
    """
    Calculate an average using upcoming forecast hours.
    """

    window = values[start_index:start_index + window_size]

    valid_values = []

    for value in window:

        if value is None:
            continue

        try:
            numeric_value = float(value)

            if isfinite(numeric_value) and numeric_value >= 0:
                valid_values.append(numeric_value)

        except (ValueError, TypeError):
            continue

    if len(valid_values) < minimum_values:
        return None

    return sum(valid_values) / len(valid_values)


# --------------------------------------------------
# HOME AND HEALTH ENDPOINTS
# --------------------------------------------------

@app.get("/")
def home():
    return {
        "message": "Welcome to BreatheBetter AI",
        "status": "Backend is running"
    }


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "service": "BreatheBetter AI API"
    }


# --------------------------------------------------
# CURRENT AIR QUALITY ENDPOINT
# --------------------------------------------------

@app.get("/api/air-quality")
async def get_air_quality(
    latitude: float = Query(13.0827, ge=-90, le=90),
    longitude: float = Query(80.2707, ge=-180, le=180)
):
    """
    Fetch current and hourly model-based pollutant data
    and calculate an approximate CPCB-breakpoint AQI.
    """

    url = "https://air-quality-api.open-meteo.com/v1/air-quality"

    params = {
        "latitude": latitude,
        "longitude": longitude,
        "current": ",".join(POLLUTANTS),
        "hourly": ",".join(POLLUTANTS),
        "past_hours": 25,
        "forecast_hours": 1,
        "timezone": "Asia/Kolkata"
    }

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.get(url, params=params)
            response.raise_for_status()
            data = response.json()

        current = data.get("current")
        hourly = data.get("hourly")

        if not current or not hourly:
            raise HTTPException(
                status_code=502,
                detail="Air-quality data is currently unavailable."
            )

        current_pollutants = {
            pollutant: current.get(pollutant)
            for pollutant in POLLUTANTS
        }

        pollutant_averages = {}
        sub_indices = {}
        data_coverage = {}

        for pollutant in POLLUTANTS:

            if pollutant in ["carbon_monoxide", "ozone"]:
                window_size = 8
                minimum_values = 6
            else:
                window_size = 24
                minimum_values = 16

            result = get_hourly_average(
                hourly,
                pollutant,
                window_size,
                minimum_values
            )

            average = result["average"]

            if pollutant == "carbon_monoxide" and average is not None:
                average = average / 1000

            pollutant_averages[pollutant] = (
                round(average, 4)
                if average is not None
                else None
            )

            data_coverage[pollutant] = {
                "valid_hours": result["valid_hours"],
                "required_hours": result["required_hours"],
                "window_hours": result["window_hours"],
                "sufficient": average is not None
            }

            if average is not None:

                sub_index = calculate_sub_index(
                    pollutant,
                    average
                )

                if sub_index is not None:
                    sub_indices[pollutant] = {
                        "name": POLLUTANT_NAMES[pollutant],
                        "average_concentration": round(average, 3),
                        "unit": POLLUTANT_UNITS[pollutant],
                        "sub_index": sub_index,
                        "category": get_aqi_category(sub_index)
                    }

        aqi_estimate = calculate_overall_aqi(sub_indices)

        return {
            "location": "Requested coordinates",
            "latitude": data.get("latitude"),
            "longitude": data.get("longitude"),
            "timestamp": current.get("time"),
            "data_type": "model_estimate",
            "source": "Open-Meteo Air Quality API (CAMS)",
            "attribution": "Data by Open-Meteo",
            "current_pollutants": current_pollutants,
            "pollutant_averages": pollutant_averages,
            "sub_indices": sub_indices,
            "aqi_estimate": aqi_estimate,
            "data_coverage": data_coverage,
            "notes": [
                "This is a model-based AQI estimate, not an official CPCB AQI.",
                "Open-Meteo pollutant concentrations are CAMS model estimates, not direct CPCB station measurements.",
                "PM2.5, PM10, NO2 and SO2 use 24-hour averaging windows.",
                "CO and O3 use 8-hour averaging windows.",
                "At least three valid pollutants, including PM2.5 or PM10, are required for an overall AQI.",
                "The CPCB Severe concentration bands are open-ended. A value of 401+ is reported without unsupported extrapolation.",
                "This implementation uses six pollutants. NH3 and lead are not included."
            ]
        }

    except httpx.HTTPError:
        raise HTTPException(
            status_code=503,
            detail="Unable to connect to the air-quality data provider."
        )


# --------------------------------------------------
# 24-HOUR AIR QUALITY FORECAST ENDPOINT
# --------------------------------------------------

@app.get("/api/air-quality/forecast")
async def get_air_quality_forecast(
    latitude: float = Query(13.0827, ge=-90, le=90),
    longitude: float = Query(80.2707, ge=-180, le=180)
):
    """
    Return the next 24 hours of forecast air-quality estimates.

    Forecast values are model-based, not official CPCB readings.
    """

    url = "https://air-quality-api.open-meteo.com/v1/air-quality"

    params = {
        "latitude": latitude,
        "longitude": longitude,
        "hourly": ",".join(POLLUTANTS),
        "forecast_hours": 48,
        "timezone": "Asia/Kolkata"
    }

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.get(url, params=params)
            response.raise_for_status()
            data = response.json()

        hourly = data.get("hourly")

        if not hourly or not hourly.get("time"):
            raise HTTPException(
                status_code=502,
                detail="Forecast data is currently unavailable."
            )

        times = hourly.get("time", [])
        forecast = []

        for index in range(min(24, len(times))):

            pollutant_averages = {}
            sub_indices = {}

            for pollutant in POLLUTANTS:

                if pollutant in ["carbon_monoxide", "ozone"]:
                    window_size = 8
                    minimum_values = 6
                else:
                    window_size = 24
                    minimum_values = 16

                values = hourly.get(pollutant, [])

                average = calculate_forecast_average(
                    values,
                    index,
                    window_size,
                    minimum_values
                )

                if pollutant == "carbon_monoxide" and average is not None:
                    average = average / 1000

                pollutant_averages[pollutant] = (
                    round(average, 4)
                    if average is not None
                    else None
                )

                if average is not None:

                    sub_index = calculate_sub_index(
                        pollutant,
                        average
                    )

                    if sub_index is not None:
                        sub_indices[pollutant] = {
                            "name": POLLUTANT_NAMES[pollutant],
                            "average_concentration": round(average, 3),
                            "unit": POLLUTANT_UNITS[pollutant],
                            "sub_index": sub_index,
                            "category": get_aqi_category(sub_index)
                        }

            aqi_estimate = calculate_overall_aqi(sub_indices)

            forecast.append({
                "timestamp": times[index],
                "aqi_estimate": aqi_estimate,
                "pollutant_averages": pollutant_averages,
                "sub_indices": sub_indices
            })

        return {
            "location": "Requested coordinates",
            "latitude": data.get("latitude"),
            "longitude": data.get("longitude"),
            "data_type": "model_forecast",
            "source": "Open-Meteo Air Quality API (CAMS)",
            "attribution": "Data by Open-Meteo",
            "forecast_period": "Next 24 hours",
            "averaging_method": (
                "Forward forecast-window averages: "
                "24 hours for PM2.5, PM10, NO2 and SO2; "
                "8 hours for CO and O3"
            ),
            "notes": [
                "Forecasts are CAMS model estimates, not official CPCB station readings.",
                "Each timestamp represents a forecast averaging window beginning at that time.",
                "At least three valid pollutants, including PM2.5 or PM10, are required for an overall estimate.",
                "Only six pollutants are included; NH3 and lead are excluded."
            ],
            "forecast": forecast
        }

    except httpx.HTTPError:
        raise HTTPException(
            status_code=503,
            detail="Unable to connect to the air-quality forecast provider."
        )


# --------------------------------------------------
# FAMILY ROUTINE COACH
# --------------------------------------------------

def build_air_quality_context(current_data, forecast_data):
    current_estimate = current_data.get("aqi_estimate")
    current_valid = (
        isinstance(current_estimate, dict)
        and current_estimate.get("aqi") is not None
    )

    forecast_items = forecast_data.get("forecast")
    if not isinstance(forecast_items, list):
        forecast_items = []

    forecast_context = []
    for item in forecast_items:
        if not isinstance(item, dict):
            continue

        estimate = item.get("aqi_estimate")
        if not isinstance(estimate, dict):
            continue

        forecast_context.append({
            "timestamp": item.get("timestamp"),
            "aqi_estimate": estimate
        })

    valid_forecast_count = sum(
        item["aqi_estimate"].get("aqi") is not None
        for item in forecast_context
    )
    if not current_valid or valid_forecast_count == 0:
        data_status = "unavailable"
    elif valid_forecast_count < len(forecast_context) or valid_forecast_count < 24:
        data_status = "partial"
    else:
        data_status = "available"

    context = AirQualityContext(
        source=current_data.get("source", ""),
        data_type=current_data.get("data_type", ""),
        current={
            "timestamp": current_data.get("timestamp"),
            "aqi_estimate": current_estimate
        },
        forecast=forecast_context
    )
    return context, data_status, current_valid and valid_forecast_count > 0


def build_general_recommendations():
    return [
        GeneratedRecommendation(
            category="outdoor_activity_timing",
            title="Check conditions before outdoor activities",
            action=(
                "Review the latest local air-quality information and official "
                "advisories before choosing when to exercise or play outdoors."
            ),
            why_relevant=(
                "This general step helps your family adapt plans when local "
                "conditions or official guidance change."
            ),
            environmental_impact_explanation="Not applicable."
        ),
        GeneratedRecommendation(
            category="indoor_air_improvement",
            title="Reduce indoor pollution sources",
            action=(
                "Use kitchen exhaust ventilation while cooking, avoid indoor "
                "smoking, and maintain any air filters you already use."
            ),
            why_relevant=(
                "These practical steps address common indoor pollution sources "
                "without assuming particular equipment is available."
            ),
            environmental_impact_explanation="Not applicable."
        ),
        GeneratedRecommendation(
            category="family_daily_routine",
            title="Build an air-quality check into the day",
            action=(
                "Check local conditions before the main outdoor activity and "
                "adjust the plan if an official advisory recommends it."
            ),
            why_relevant=(
                "A simple check-in makes it easier for household members to "
                "coordinate routine changes."
            ),
            environmental_impact_explanation="Not applicable."
        ),
        GeneratedRecommendation(
            category="sustainable_alternative",
            title="Consider shared or active travel when suitable",
            action=(
                "When local air quality and the route make it suitable, consider "
                "walking or cycling for a short trip. Otherwise, consider public "
                "transport or sharing a ride when practical."
            ),
            why_relevant=(
                "These options can fit everyday errands and commuting when "
                "they work for your household and route."
            ),
            environmental_impact_explanation=(
                "They can reduce per-person vehicle emissions compared with "
                "a solo car trip; the actual impact depends on the trip and mode."
            )
        )
    ]


def build_coach_response(
    *,
    status,
    data_status,
    air_quality_context=None,
    fallback_reason=None
):
    return FamilyRoutineCoachResponse(
        status=status,
        data_status=data_status,
        air_quality_context=air_quality_context,
        recommendations=build_general_recommendations(),
        data_limitations=DATA_LIMITATIONS,
        fallback_reason=fallback_reason
    )


def prepare_gemini_context(family_context, air_quality_context):
    family_values = (
        family_context.model_dump()
        if hasattr(family_context, "model_dump")
        else family_context.dict()
    )
    return {
        "air_quality": {
            "source": air_quality_context.source,
            "data_type": air_quality_context.data_type,
            "current": air_quality_context.current,
            "forecast": air_quality_context.forecast
        },
        "family_lifestyle": family_values,
        "data_limitations": DATA_LIMITATIONS
    }


async def request_gemini_recommendations(context):
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise GeminiRequestError("Gemini is not configured.")

    try:
        from google import genai
        from google.genai import errors, types
    except ImportError as exc:
        raise GeminiRequestError("Google GenAI SDK is unavailable.") from exc

    client = genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(
            timeout=GEMINI_HTTP_TIMEOUT_MILLISECONDS
        )
    )
    try:
        response = await asyncio.wait_for(
            client.aio.models.generate_content(
                model=GEMINI_MODEL,
                contents=(
                    "Create exactly four concise, practical family air-quality "
                    "recommendations: one for each required category in the "
                    "response schema. Use only the supplied data and lifestyle "
                    "categories. The AQI and forecast are model-based estimates, "
                    "not monitoring-station measurements. Do not output, "
                    "restate, calculate, or invent AQI readings, pollutant "
                    "measurements, numeric environmental impacts, medical "
                    "claims, or official alerts. Do not claim an alternative "
                    "is safe without qualification. Do not recommend outdoor "
                    "active travel when the supplied AQI or forecast category "
                    "is Poor, Very Poor, or Severe; prefer public or shared "
                    "transport where practical in that case. Keep environmental impact "
                    "qualitative and provide it only for sustainable alternatives; "
                    "use 'Not applicable.' for the other categories. Do not "
                    "include digits in recommendation text. Return only the "
                    "structured recommendations.\n\n"
                    + json.dumps(context, separators=(",", ":"), ensure_ascii=True)
                ),
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=GeminiRecommendations,
                    temperature=0.2
                )
            ),
            timeout=GEMINI_REQUEST_TIMEOUT_SECONDS
        )
    except (errors.APIError, httpx.HTTPError, asyncio.TimeoutError) as exc:
        raise GeminiRequestError("Gemini request failed.") from exc
    finally:
        await client.aio.aclose()

    return response.text


def parse_gemini_recommendations(response_text):
    if not isinstance(response_text, str) or not response_text.strip():
        raise ValueError("Gemini returned no structured recommendations.")

    if hasattr(GeminiRecommendations, "model_validate_json"):
        parsed = GeminiRecommendations.model_validate_json(response_text)
    else:
        parsed = GeminiRecommendations.parse_raw(response_text)
    categories = [item.category for item in parsed.recommendations]
    if set(categories) != RECOMMENDATION_CATEGORIES or len(categories) != 4:
        raise ValueError("Gemini did not return one recommendation per category.")

    for recommendation in parsed.recommendations:
        text_fields = (
            recommendation.title,
            recommendation.action,
            recommendation.why_relevant,
            recommendation.environmental_impact_explanation
        )
        if any(character.isdigit() for text in text_fields for character in text):
            raise ValueError("Gemini recommendation text must not contain digits.")

        if (
            recommendation.category == "sustainable_alternative"
            and recommendation.environmental_impact_explanation == "Not applicable."
        ):
            raise ValueError(
                "Sustainable alternatives require an environmental impact explanation."
            )

    return parsed.recommendations


@app.post("/api/family-routine-coach", response_model=FamilyRoutineCoachResponse)
async def get_family_routine_recommendations(
    request: FamilyRoutineCoachRequest
):
    try:
        current_data, forecast_data = await asyncio.wait_for(
            asyncio.gather(
                get_air_quality(
                    latitude=request.latitude,
                    longitude=request.longitude
                ),
                get_air_quality_forecast(
                    latitude=request.latitude,
                    longitude=request.longitude
                ),
                return_exceptions=True
            ),
            timeout=AIR_QUALITY_REQUEST_TIMEOUT_SECONDS
        )
    except asyncio.TimeoutError:
        return build_coach_response(
            status="general_guidance",
            data_status="unavailable",
            fallback_reason="air_quality_request_timeout"
        )

    if isinstance(current_data, Exception) or isinstance(forecast_data, Exception):
        return build_coach_response(
            status="general_guidance",
            data_status="unavailable",
            fallback_reason="air_quality_data_unavailable"
        )

    try:
        air_quality_context, data_status, sufficient_data = (
            build_air_quality_context(current_data, forecast_data)
        )
    except (AttributeError, TypeError, ValidationError):
        return build_coach_response(
            status="general_guidance",
            data_status="unavailable",
            fallback_reason="air_quality_data_invalid"
        )

    if not sufficient_data:
        return build_coach_response(
            status="general_guidance",
            data_status=data_status,
            air_quality_context=air_quality_context,
            fallback_reason="insufficient_air_quality_data"
        )

    if not os.getenv("GEMINI_API_KEY"):
        return build_coach_response(
            status="general_guidance",
            data_status=data_status,
            air_quality_context=air_quality_context,
            fallback_reason="gemini_api_key_missing"
        )

    context = prepare_gemini_context(
        request.family_context,
        air_quality_context
    )
    try:
        response_text = await request_gemini_recommendations(context)
        recommendations = parse_gemini_recommendations(response_text)
    except GeminiRequestError:
        return build_coach_response(
            status="general_guidance",
            data_status=data_status,
            air_quality_context=air_quality_context,
            fallback_reason="gemini_request_failed"
        )
    except (ValidationError, ValueError, json.JSONDecodeError):
        return build_coach_response(
            status="general_guidance",
            data_status=data_status,
            air_quality_context=air_quality_context,
            fallback_reason="invalid_gemini_output"
        )

    return FamilyRoutineCoachResponse(
        status="personalized",
        data_status=data_status,
        air_quality_context=air_quality_context,
        recommendations=recommendations,
        data_limitations=DATA_LIMITATIONS
    )
