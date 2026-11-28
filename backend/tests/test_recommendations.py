import json
import os
import unittest
from unittest.mock import AsyncMock, patch

import httpx
from fastapi import HTTPException

from main import (
    GeminiRequestError,
    app,
)


def make_current_data(aqi=72):
    return {
        "latitude": 13.0827,
        "longitude": 80.2707,
        "timestamp": "2026-11-28T10:00",
        "data_type": "model_estimate",
        "source": "Open-Meteo Air Quality API (CAMS)",
        "aqi_estimate": {
            "aqi": aqi,
            "aqi_display": str(aqi),
            "category": "Satisfactory",
            "dominant_pollutant": "PM2.5",
        },
    }


def make_forecast_data():
    return {
        "data_type": "model_forecast",
        "source": "Open-Meteo Air Quality API (CAMS)",
        "forecast": [
            {
                "timestamp": f"2026-11-28T{hour:02}:00",
                "aqi_estimate": {
                    "aqi": 60 + hour,
                    "aqi_display": str(60 + hour),
                    "category": "Satisfactory",
                    "dominant_pollutant": "PM2.5",
                },
            }
            for hour in range(24)
        ],
    }


def make_model_output():
    recommendations = [
        {
            "category": "outdoor_activity_timing",
            "title": "Plan outdoor time thoughtfully",
            "action": "Compare the forecast periods before scheduling outdoor play.",
            "why_relevant": "The forecast provides estimated changes across the day.",
            "environmental_impact_explanation": "Not applicable.",
        },
        {
            "category": "indoor_air_improvement",
            "title": "Use kitchen ventilation",
            "action": "Run the kitchen exhaust fan while cooking when available.",
            "why_relevant": "Cooking can add pollutants to indoor air.",
            "environmental_impact_explanation": "Not applicable.",
        },
        {
            "category": "family_daily_routine",
            "title": "Share a daily air check",
            "action": "Review air conditions before the household's main activity.",
            "why_relevant": "A shared check helps coordinate family plans.",
            "environmental_impact_explanation": "Not applicable.",
        },
        {
            "category": "sustainable_alternative",
            "title": "Try shared travel",
            "action": "Consider public transport or a shared ride when practical.",
            "why_relevant": "These options may fit regular household journeys.",
            "environmental_impact_explanation": (
                "Shared travel can reduce per-person vehicle emissions "
                "compared with a solo car trip."
            ),
        },
    ]
    return json.dumps({"recommendations": recommendations})


class FamilyRoutineCoachTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.client = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        )
        self.current_data = make_current_data()
        self.forecast_data = make_forecast_data()

    async def asyncTearDown(self):
        await self.client.aclose()

    async def post_recommendations(self, **overrides):
        request = {
            "latitude": 13.0827,
            "longitude": 80.2707,
            "family_context": {
                "age_groups": ["child", "adult"],
                "regular_activities": ["school_commute", "walking"],
                "preferred_outdoor_periods": ["morning", "evening"],
                "usual_travel_modes": ["public_transit", "walking"],
            },
        }
        request.update(overrides)
        return await self.client.post(
            "/api/family-routine-coach",
            json=request,
        )

    def mock_data_endpoints(self):
        return (
            patch(
                "main.get_air_quality",
                new_callable=AsyncMock,
                return_value=self.current_data,
            ),
            patch(
                "main.get_air_quality_forecast",
                new_callable=AsyncMock,
                return_value=self.forecast_data,
            ),
        )

    async def test_successful_generation_uses_real_air_quality_context(self):
        current_patch, forecast_patch = self.mock_data_endpoints()
        with (
            current_patch,
            forecast_patch,
            patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}),
            patch(
                "main.request_gemini_recommendations",
                new_callable=AsyncMock,
                return_value=make_model_output(),
            ) as gemini,
        ):
            response = await self.post_recommendations()

        self.assertEqual(response.status_code, 200)
        result = response.json()
        self.assertEqual(result["status"], "personalized")
        self.assertEqual(result["air_quality_context"]["current"]["aqi_estimate"]["aqi"], 72)
        self.assertEqual(len(result["air_quality_context"]["forecast"]), 24)
        self.assertEqual(
            {item["category"] for item in result["recommendations"]},
            {
                "outdoor_activity_timing",
                "indoor_air_improvement",
                "family_daily_routine",
                "sustainable_alternative",
            },
        )
        self.assertIn("model-based estimates", result["data_limitations"])
        prompt_context = gemini.await_args.args[0]
        self.assertEqual(
            prompt_context["air_quality"]["current"]["aqi_estimate"]["aqi"],
            72,
        )
        self.assertEqual(
            prompt_context["family_lifestyle"]["age_groups"],
            ["child", "adult"],
        )

    async def test_missing_api_key_returns_labelled_general_guidance(self):
        current_patch, forecast_patch = self.mock_data_endpoints()
        with (
            current_patch,
            forecast_patch,
            patch.dict(os.environ, {}, clear=True),
            patch("main.request_gemini_recommendations", new_callable=AsyncMock) as gemini,
        ):
            response = await self.post_recommendations()

        result = response.json()
        self.assertEqual(result["status"], "general_guidance")
        self.assertEqual(result["fallback_reason"], "gemini_api_key_missing")
        self.assertEqual(result["data_status"], "available")
        self.assertIsNotNone(result["air_quality_context"])
        self.assertEqual(len(result["recommendations"]), 4)
        gemini.assert_not_awaited()

    async def test_gemini_failure_returns_general_guidance(self):
        current_patch, forecast_patch = self.mock_data_endpoints()
        with (
            current_patch,
            forecast_patch,
            patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}),
            patch(
                "main.request_gemini_recommendations",
                new_callable=AsyncMock,
                side_effect=GeminiRequestError("provider unavailable"),
            ),
        ):
            response = await self.post_recommendations()

        result = response.json()
        self.assertEqual(result["status"], "general_guidance")
        self.assertEqual(result["fallback_reason"], "gemini_request_failed")
        self.assertEqual(result["recommendations"][3]["category"], "sustainable_alternative")

    async def test_invalid_model_output_returns_general_guidance(self):
        current_patch, forecast_patch = self.mock_data_endpoints()
        with (
            current_patch,
            forecast_patch,
            patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}),
            patch(
                "main.request_gemini_recommendations",
                new_callable=AsyncMock,
                return_value='{"recommendations":[{"category":"outdoor_activity_timing"}]}',
            ),
        ):
            response = await self.post_recommendations()

        result = response.json()
        self.assertEqual(result["status"], "general_guidance")
        self.assertEqual(result["fallback_reason"], "invalid_gemini_output")

    async def test_insufficient_aqi_or_forecast_data_uses_general_guidance(self):
        current_data = make_current_data(aqi=None)
        forecast_data = make_forecast_data()
        forecast_data["forecast"] = [
            {
                **item,
                "aqi_estimate": {**item["aqi_estimate"], "aqi": None},
            }
            for item in forecast_data["forecast"]
        ]
        with (
            patch(
                "main.get_air_quality",
                new_callable=AsyncMock,
                return_value=current_data,
            ),
            patch(
                "main.get_air_quality_forecast",
                new_callable=AsyncMock,
                return_value=forecast_data,
            ),
            patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}),
            patch("main.request_gemini_recommendations", new_callable=AsyncMock) as gemini,
        ):
            response = await self.post_recommendations()

        result = response.json()
        self.assertEqual(result["status"], "general_guidance")
        self.assertEqual(result["data_status"], "unavailable")
        self.assertEqual(result["fallback_reason"], "insufficient_air_quality_data")
        gemini.assert_not_awaited()

    async def test_aqi_failure_returns_guidance_without_air_quality_claims(self):
        with (
            patch(
                "main.get_air_quality",
                new_callable=AsyncMock,
                side_effect=HTTPException(status_code=503),
            ),
            patch(
                "main.get_air_quality_forecast",
                new_callable=AsyncMock,
                return_value=self.forecast_data,
            ),
            patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}),
            patch("main.request_gemini_recommendations", new_callable=AsyncMock) as gemini,
        ):
            response = await self.post_recommendations()

        result = response.json()
        self.assertEqual(result["status"], "general_guidance")
        self.assertEqual(result["data_status"], "unavailable")
        self.assertEqual(result["fallback_reason"], "air_quality_data_unavailable")
        self.assertIsNone(result["air_quality_context"])
        gemini.assert_not_awaited()

    async def test_forecast_failure_returns_guidance_without_air_quality_claims(self):
        with (
            patch(
                "main.get_air_quality",
                new_callable=AsyncMock,
                return_value=self.current_data,
            ),
            patch(
                "main.get_air_quality_forecast",
                new_callable=AsyncMock,
                side_effect=HTTPException(status_code=503),
            ),
            patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}),
            patch("main.request_gemini_recommendations", new_callable=AsyncMock) as gemini,
        ):
            response = await self.post_recommendations()

        result = response.json()
        self.assertEqual(result["status"], "general_guidance")
        self.assertEqual(result["data_status"], "unavailable")
        self.assertEqual(result["fallback_reason"], "air_quality_data_unavailable")
        self.assertIsNone(result["air_quality_context"])
        gemini.assert_not_awaited()

    async def test_request_rejects_out_of_range_coordinates_and_unexpected_fields(self):
        current_patch, forecast_patch = self.mock_data_endpoints()
        with current_patch, forecast_patch:
            bad_coordinates = await self.post_recommendations(latitude=91)
            unexpected_personal_data = await self.post_recommendations(
                family_context={
                    "age_groups": ["adult"],
                    "name": "Do not collect names",
                }
            )

        self.assertEqual(bad_coordinates.status_code, 422)
        self.assertEqual(unexpected_personal_data.status_code, 422)


if __name__ == "__main__":
    unittest.main()
