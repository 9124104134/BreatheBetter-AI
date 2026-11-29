import json
import os
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import httpx
from fastapi import HTTPException
from google.genai import errors, types
from pydantic import ValidationError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from main import (
    AICompanionRequest,
    GEMINI_MODEL,
    GeminiCompanionAnswer,
    GeminiRecommendations,
    GeminiRequestError,
    app,
    classify_gemini_failure,
    log_gemini_failure,
    request_gemini_content,
    sanitize_gemini_error_message,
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


def make_companion_output():
    return json.dumps(
        {
            "answer": "Compare the available estimates before choosing a flexible activity.",
            "explanation": "The provider data shows estimated conditions over the day.",
            "practical_actions": [
                "Consider an indoor activity when outdoor conditions are unsuitable.",
                "Follow official local advisories when planning family activities.",
            ],
            "forecast_note": "Forecast windows are uncertain model estimates.",
            "limitations": "This is general planning guidance, not medical advice.",
        }
    )


class FamilyRoutineCoachTests(unittest.IsolatedAsyncioTestCase):
    def test_gemini_failure_categories_are_sanitized(self):
        cases = {
            400: "invalid_request",
            401: "authentication",
            403: "permission",
            404: "model_unavailable",
            429: "quota_or_rate_limit",
            503: "provider_server_error",
        }

        for status_code, category in cases.items():
            with self.subTest(status_code=status_code):
                error = errors.APIError(
                    status_code,
                    {"message": "sensitive provider response"},
                )
                with self.assertLogs("main", level="WARNING") as captured:
                    self.assertEqual(
                        log_gemini_failure(error, errors.APIError),
                        category,
                    )

                log_output = "\n".join(captured.output)
                self.assertIn(f"category={category}", log_output)
                self.assertIn(f"http_status={status_code}", log_output)
                self.assertNotIn("sensitive provider response", log_output)

    def test_gemini_timeout_and_transport_failures_are_classified(self):
        self.assertEqual(
            classify_gemini_failure(TimeoutError()),
            "timeout",
        )
        self.assertEqual(
            classify_gemini_failure(ImportError()),
            "sdk_unavailable",
        )
        self.assertEqual(
            classify_gemini_failure(httpx.ConnectError("network unavailable")),
            "network_error",
        )

    def test_gemini_schema_omits_api_unsupported_field_but_remains_strict(self):
        def assert_no_additional_properties(value):
            if isinstance(value, dict):
                self.assertNotIn("additionalProperties", value)
                self.assertNotIn("additional_properties", value)
                for nested_value in value.values():
                    assert_no_additional_properties(nested_value)
            elif isinstance(value, list):
                for nested_value in value:
                    assert_no_additional_properties(nested_value)

        for schema in (GeminiRecommendations, GeminiCompanionAnswer):
            with self.subTest(schema=schema.__name__):
                assert_no_additional_properties(schema.model_json_schema())

        invalid_output = json.loads(make_companion_output())
        invalid_output["unexpected"] = "not allowed"
        with self.assertRaises(ValidationError):
            GeminiCompanionAnswer.model_validate(invalid_output)

    def test_gemini_diagnostic_is_allowlisted_and_omits_echoed_user_data(self):
        provider_message = (
            'Invalid JSON payload received. Unknown name '
            '"additional_properties" at "generation_config.response_schema": '
            "Cannot find field."
        )
        error = errors.APIError(400, {"message": provider_message})
        with self.assertLogs("main", level="WARNING") as captured:
            log_gemini_failure(
                error,
                errors.APIError,
                "test-api-key",
                "private prompt content",
                "privatequestion",
            )
        output = "\n".join(captured.output)
        self.assertIn(
            "provider_message=Unknown request field additional_properties "
            "at generation_config.response_schema.",
            output,
        )
        self.assertNotIn(provider_message, output)
        self.assertNotIn("test-api-key", output)
        self.assertNotIn("private prompt content", output)
        self.assertNotIn("privatequestion", output)
        self.assertLessEqual(len(sanitize_gemini_error_message(provider_message)), 300)

        echoed_error = errors.APIError(
            400,
            {"message": f"{provider_message} privatequestion"},
        )
        with self.assertLogs("main", level="WARNING") as captured:
            log_gemini_failure(
                echoed_error,
                errors.APIError,
                "test-api-key",
                "private prompt content",
                "privatequestion",
            )
        output = "\n".join(captured.output)
        self.assertIn("category=invalid_request http_status=400", output)
        self.assertNotIn("provider_message=", output)
        self.assertNotIn("privatequestion", output)

        unsafe_messages = (
            provider_message.replace("additional_properties", "personal_data"),
            provider_message.replace(
                "generation_config.response_schema",
                "generation_config.other_field",
            ),
            provider_message.replace("additional_properties", "minLength"),
            f"{provider_message} test-api-key",
            f"{provider_message} Authorization: Bearer test-token",
            f"{provider_message} private prompt content",
            f"{provider_message} privatequestion",
        )
        for index, unsafe_message in enumerate(unsafe_messages):
            with self.subTest(unsafe_message_index=index):
                unsafe_error = errors.APIError(400, {"message": unsafe_message})
                with self.assertLogs("main", level="WARNING") as captured:
                    log_gemini_failure(
                        unsafe_error,
                        errors.APIError,
                        "test-api-key",
                        "private prompt content",
                        "privatequestion",
                    )
                output = "\n".join(captured.output)
                self.assertNotIn("provider_message=", output)
                self.assertNotIn("personal_data", output)
                self.assertNotIn("test-token", output)
                self.assertNotIn("test-api-key", output)
                self.assertNotIn("private prompt content", output)
                self.assertNotIn("privatequestion", output)

    def test_installed_sdk_accepts_structured_recommendation_schema(self):
        for schema in (GeminiRecommendations, GeminiCompanionAnswer):
            with self.subTest(schema=schema.__name__):
                config = types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=schema,
                )
                self.assertIs(config.response_schema, schema)

    async def test_sdk_request_uses_environment_key_model_schema_and_timeout(self):
        created_clients = []

        class FakeModels:
            async def generate_content(self, **kwargs):
                self.request = kwargs
                return SimpleNamespace(text='{"answer":"ok"}')

        class FakeAsyncClient:
            def __init__(self):
                self.models = FakeModels()
                self.closed = False

            async def aclose(self):
                self.closed = True

        class FakeClient:
            def __init__(self, *, api_key, http_options):
                self.api_key = api_key
                self.http_options = http_options
                self.aio = FakeAsyncClient()
                created_clients.append(self)

        with (
            patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}),
            patch("google.genai.Client", FakeClient),
        ):
            result = await request_gemini_content(
                "safe test prompt",
                GeminiCompanionAnswer,
            )

        self.assertEqual(result, '{"answer":"ok"}')
        self.assertEqual(len(created_clients), 1)
        client = created_clients[0]
        self.assertEqual(client.api_key, "test-key")
        self.assertEqual(client.http_options.timeout, 15000)
        self.assertEqual(client.aio.models.request["model"], GEMINI_MODEL)
        self.assertIs(
            client.aio.models.request["config"].response_schema,
            GeminiCompanionAnswer,
        )
        self.assertTrue(client.aio.closed)

    def test_companion_rejects_missing_or_invalid_mode_inputs(self):
        base = {
            "latitude": 13.0827,
            "longitude": 80.2707,
        }
        with self.assertRaises(ValueError):
            AICompanionRequest(**base, mode="ask")
        with self.assertRaises(ValueError):
            AICompanionRequest(**base, mode="scenario")
        with self.assertRaises(ValueError):
            AICompanionRequest(**base, mode="pollutant")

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

    async def post_companion(self, **overrides):
        request = {
            "latitude": 13.0827,
            "longitude": 80.2707,
            "mode": "ask",
            "question": "Is it a good time to exercise outdoors?",
            "family_context": {
                "age_groups": ["child"],
                "regular_activities": ["walking"],
            },
        }
        request.update(overrides)
        return await self.client.post("/api/ai-companion", json=request)

    async def test_companion_success_uses_provider_context_and_validated_gemini(self):
        current_patch, forecast_patch = self.mock_data_endpoints()
        with (
            current_patch,
            forecast_patch,
            patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}),
            patch(
                "main.request_gemini_content",
                new_callable=AsyncMock,
                return_value=make_companion_output(),
            ) as gemini,
        ):
            response = await self.post_companion()

        self.assertEqual(response.status_code, 200)
        result = response.json()
        self.assertEqual(result["status"], "personalized")
        self.assertEqual(result["mode"], "ask")
        self.assertEqual(
            result["air_quality_context"]["current"]["aqi_estimate"]["aqi"],
            72,
        )
        self.assertEqual(len(result["air_quality_context"]["forecast"]), 24)
        self.assertEqual(
            result["air_quality_context"]["source"],
            "Open-Meteo Air Quality API (CAMS)",
        )
        prompt = gemini.await_args.args[0]
        self.assertIn("Treat the user's question", prompt)
        self.assertIn("Is it a good time to exercise outdoors?", prompt)
        self.assertIn('"age_groups":["child"]', prompt)

    async def test_companion_all_modes_accept_validated_structured_output(self):
        mode_requests = [
            {"mode": "ask"},
            {"mode": "pollutant", "pollutant": "pm2_5"},
            {"mode": "scenario", "scenario": "now_vs_later"},
            {"mode": "briefing"},
        ]

        for mode_request in mode_requests:
            with self.subTest(mode=mode_request["mode"]):
                output = json.loads(make_companion_output())
                if mode_request["mode"] == "briefing":
                    output["practical_actions"].append(
                        "Choose one practical household action for today."
                    )
                current_patch, forecast_patch = self.mock_data_endpoints()
                with (
                    current_patch,
                    forecast_patch,
                    patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}),
                    patch(
                        "main.request_gemini_content",
                        new_callable=AsyncMock,
                        return_value=json.dumps(output),
                    ),
                ):
                    response = await self.post_companion(**mode_request)

                self.assertEqual(response.status_code, 200)
                result = response.json()
                self.assertEqual(result["status"], "personalized")
                self.assertEqual(result["mode"], mode_request["mode"])
                self.assertIsNone(result["fallback_reason"])

    async def test_companion_missing_key_returns_general_guidance_without_gemini(self):
        current_patch, forecast_patch = self.mock_data_endpoints()
        with (
            current_patch,
            forecast_patch,
            patch.dict(os.environ, {}, clear=True),
            patch("main.request_gemini_content", new_callable=AsyncMock) as gemini,
        ):
            response = await self.post_companion()

        result = response.json()
        self.assertEqual(result["status"], "general_guidance")
        self.assertEqual(result["fallback_reason"], "gemini_api_key_missing")
        self.assertEqual(result["data_status"], "available")
        gemini.assert_not_awaited()

    async def test_companion_gemini_and_invalid_output_failures_are_honest(self):
        current_patch, forecast_patch = self.mock_data_endpoints()
        with (
            current_patch,
            forecast_patch,
            patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}),
            patch(
                "main.request_gemini_content",
                new_callable=AsyncMock,
                side_effect=GeminiRequestError("unavailable"),
            ),
        ):
            response = await self.post_companion(mode="scenario", scenario="now_vs_later")

        result = response.json()
        self.assertEqual(result["status"], "general_guidance")
        self.assertEqual(result["fallback_reason"], "gemini_request_failed")

        current_patch, forecast_patch = self.mock_data_endpoints()
        with (
            current_patch,
            forecast_patch,
            patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}),
            patch(
                "main.request_gemini_content",
                new_callable=AsyncMock,
                return_value=make_companion_output().replace(
                    "available estimates", "AQI 72 estimates"
                ),
            ),
        ):
            response = await self.post_companion(mode="pollutant", pollutant="pm2_5")

        result = response.json()
        self.assertEqual(result["status"], "general_guidance")
        self.assertEqual(result["fallback_reason"], "invalid_gemini_output")

    async def test_daily_briefing_requires_all_three_action_sections(self):
        incomplete_output = json.loads(make_companion_output())
        incomplete_output["practical_actions"].append(
            "Choose one practical household action for today."
        )
        current_patch, forecast_patch = self.mock_data_endpoints()
        with (
            current_patch,
            forecast_patch,
            patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}),
            patch(
                "main.request_gemini_content",
                new_callable=AsyncMock,
                return_value=json.dumps(incomplete_output),
            ) as gemini,
        ):
            response = await self.post_companion(mode="briefing")

        result = response.json()
        self.assertEqual(result["status"], "personalized")
        self.assertEqual(len(result["practical_actions"]), 3)
        self.assertIn("existing_daily_planner", gemini.await_args.args[0])

    async def test_companion_rejects_invalid_mode_inputs_and_untrusted_fields(self):
        invalid_question = await self.post_companion(question=" ")
        missing_scenario = await self.post_companion(mode="scenario")
        invalid_pollutant = await self.post_companion(
            mode="pollutant",
            pollutant="lead",
        )
        unexpected_context = await self.post_companion(
            family_context={"age_groups": ["adult"], "diagnosis": "not allowed"}
        )

        for response in (
            invalid_question,
            missing_scenario,
            invalid_pollutant,
            unexpected_context,
        ):
            self.assertEqual(response.status_code, 422)


if __name__ == "__main__":
    unittest.main()
