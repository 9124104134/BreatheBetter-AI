import {
  useState,
  useEffect,
  useRef,
  type Dispatch,
  type FormEvent,
  type MutableRefObject,
  type SetStateAction
} from "react";
import {
  ArrowUpRight,
  Bot,
  MessageCircle,
  RefreshCw,
  Send,
  Sparkles
} from "lucide-react";
import { API_ENDPOINTS } from "./api";

type Coordinates = { latitude: number; longitude: number };
type PollutantKey =
  | "pm2_5"
  | "pm10"
  | "carbon_monoxide"
  | "nitrogen_dioxide"
  | "sulphur_dioxide"
  | "ozone";
const POLLUTANT_KEYS = [
  "pm2_5",
  "pm10",
  "carbon_monoxide",
  "nitrogen_dioxide",
  "sulphur_dioxide",
  "ozone"
];
type CompanionSubIndices = Partial<
  Record<
    PollutantKey,
    {
      name: string;
      average_concentration: number;
      unit: string;
      sub_index: number;
      category: string;
    }
  >
>;

const FAMILY_CONTEXT_OPTIONS = {
  age_groups: [
    { value: "child", label: "Child" },
    { value: "adult", label: "Adult" },
    { value: "senior", label: "Senior" }
  ],
  regular_activities: [
    { value: "walking", label: "Walking" },
    { value: "cycling", label: "Cycling" },
    { value: "outdoor_exercise", label: "Outdoor exercise" },
    { value: "school_commute", label: "School commute" },
    { value: "gardening", label: "Gardening" },
    { value: "public_transit_commute", label: "Public-transit commute" }
  ],
  preferred_outdoor_periods: [
    { value: "morning", label: "Morning" },
    { value: "afternoon", label: "Afternoon" },
    { value: "evening", label: "Evening" }
  ],
  usual_travel_modes: [
    { value: "walking", label: "Walking" },
    { value: "cycling", label: "Cycling" },
    { value: "public_transit", label: "Public transit" },
    { value: "car", label: "Car" },
    { value: "two_wheeler", label: "Two-wheeler" }
  ]
} as const;

type FamilyRoutineContext = {
  age_groups: Array<"child" | "adult" | "senior">;
  regular_activities: Array<
    | "walking"
    | "cycling"
    | "outdoor_exercise"
    | "school_commute"
    | "gardening"
    | "public_transit_commute"
  >;
  preferred_outdoor_periods: Array<"morning" | "afternoon" | "evening">;
  usual_travel_modes: Array<
    "walking" | "cycling" | "public_transit" | "car" | "two_wheeler"
  >;
};

type RecommendationCategory =
  | "outdoor_activity_timing"
  | "indoor_air_improvement"
  | "family_daily_routine"
  | "sustainable_alternative";

type FamilyRecommendation = {
  category: RecommendationCategory;
  title: string;
  action: string;
  why_relevant: string;
  environmental_impact_explanation: string;
};

type CoachAQIEstimate = {
  aqi: number | null;
  aqi_display: string;
  category: string | null;
  dominant_pollutant: string | null;
};

type FamilyRoutineCoachResponse = {
  status: "personalized" | "general_guidance";
  data_status: "available" | "partial" | "unavailable";
  air_quality_context: {
    source: string;
    data_type: string;
    current: {
      timestamp: string | null;
      aqi_estimate: CoachAQIEstimate;
    };
    forecast: Array<{
      timestamp: string | null;
      aqi_estimate: CoachAQIEstimate;
    }>;
  } | null;
  recommendations: FamilyRecommendation[];
  data_limitations: string;
  fallback_reason?: string | null;
};

type CompanionMode = "ask" | "scenario" | "pollutant" | "briefing";

type CompanionAirQualityContext = {
  source: string;
  data_type: string;
  current: {
    timestamp: string | null;
    aqi_estimate: CoachAQIEstimate;
    current_pollutants: Partial<Record<PollutantKey, number | null>>;
    pollutant_averages: Partial<Record<PollutantKey, number | null>>;
    sub_indices: CompanionSubIndices;
  } | null;
  forecast: Array<{
    timestamp: string | null;
    aqi_estimate: CoachAQIEstimate;
  }>;
};

type AICompanionResponse = {
  status: "personalized" | "general_guidance";
  mode: CompanionMode;
  data_status: "available" | "partial" | "unavailable";
  air_quality_context: CompanionAirQualityContext | null;
  answer: string;
  explanation: string;
  practical_actions: string[];
  forecast_note: string;
  limitations: string;
  data_limitations: string;
  fallback_reason?: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isAICompanionResponse(value: unknown): value is AICompanionResponse {
  if (
    !isRecord(value) ||
    (value.status !== "personalized" &&
      value.status !== "general_guidance") ||
    !["ask", "scenario", "pollutant", "briefing"].includes(
      String(value.mode)
    ) ||
    !["available", "partial", "unavailable"].includes(
      String(value.data_status)
    ) ||
    typeof value.answer !== "string" ||
    typeof value.explanation !== "string" ||
    !Array.isArray(value.practical_actions) ||
    value.practical_actions.length === 0 ||
    !value.practical_actions.every((action) => typeof action === "string") ||
    typeof value.forecast_note !== "string" ||
    typeof value.limitations !== "string" ||
    typeof value.data_limitations !== "string" ||
    (value.fallback_reason !== undefined &&
      value.fallback_reason !== null &&
      typeof value.fallback_reason !== "string")
  ) {
    return false;
  }

  if (value.air_quality_context === null) return true;
  const context = value.air_quality_context;
  return (
    isRecord(context) &&
    typeof context.source === "string" &&
    typeof context.data_type === "string" &&
    (context.current === null ||
      (isRecord(context.current) &&
        (typeof context.current.timestamp === "string" ||
          context.current.timestamp === null) &&
        isCoachAQIEstimate(context.current.aqi_estimate) &&
        isPollutantValues(context.current.current_pollutants) &&
        isPollutantValues(context.current.pollutant_averages) &&
        isPollutantSubIndices(context.current.sub_indices))) &&
    Array.isArray(context.forecast) &&
    context.forecast.every(
      (item) =>
        isRecord(item) &&
          (typeof item.timestamp === "string" || item.timestamp === null) &&
        isCoachAQIEstimate(item.aqi_estimate)
    )
  );
}

function isRecommendationCategory(
  value: unknown
): value is RecommendationCategory {
  return (
    value === "outdoor_activity_timing" ||
    value === "indoor_air_improvement" ||
    value === "family_daily_routine" ||
    value === "sustainable_alternative"
  );
}

function isCoachAQIEstimate(value: unknown): value is CoachAQIEstimate {
  return (
    isRecord(value) &&
    (typeof value.aqi === "number" || value.aqi === null) &&
    typeof value.aqi_display === "string" &&
    (typeof value.category === "string" || value.category === null) &&
    (typeof value.dominant_pollutant === "string" ||
      value.dominant_pollutant === null)
  );
}

function isPollutantValues(
  value: unknown
): value is Partial<Record<PollutantKey, number | null>> {
  return (
    isRecord(value) &&
    Object.entries(value).every(
      ([key, reading]) =>
        POLLUTANT_KEYS.includes(key) &&
        (typeof reading === "number" || reading === null)
    )
  );
}

function isPollutantSubIndices(
  value: unknown
): value is CompanionSubIndices {
  return (
    isRecord(value) &&
    Object.entries(value).every(
      ([key, subIndex]) =>
        POLLUTANT_KEYS.includes(key) &&
        isRecord(subIndex) &&
        typeof subIndex.name === "string" &&
        typeof subIndex.average_concentration === "number" &&
        typeof subIndex.unit === "string" &&
        typeof subIndex.sub_index === "number" &&
        typeof subIndex.category === "string"
    )
  );
}

function isFamilyRecommendation(
  value: unknown
): value is FamilyRecommendation {
  return (
    isRecord(value) &&
    isRecommendationCategory(value.category) &&
    typeof value.title === "string" &&
    typeof value.action === "string" &&
    typeof value.why_relevant === "string" &&
    typeof value.environmental_impact_explanation === "string"
  );
}

function isFamilyRoutineCoachResponse(
  value: unknown
): value is FamilyRoutineCoachResponse {
  if (
    !isRecord(value) ||
    (value.status !== "personalized" &&
      value.status !== "general_guidance") ||
    (value.data_status !== "available" &&
      value.data_status !== "partial" &&
      value.data_status !== "unavailable") ||
    typeof value.data_limitations !== "string" ||
    !Array.isArray(value.recommendations) ||
    !value.recommendations.every(isFamilyRecommendation) ||
    (value.fallback_reason !== undefined &&
      value.fallback_reason !== null &&
      typeof value.fallback_reason !== "string")
  ) {
    return false;
  }

  if (value.air_quality_context === null) return true;

  const context = value.air_quality_context;
  if (
    !isRecord(context) ||
    typeof context.source !== "string" ||
    typeof context.data_type !== "string" ||
    !isRecord(context.current) ||
    (typeof context.current.timestamp !== "string" &&
      context.current.timestamp !== null) ||
    !isCoachAQIEstimate(context.current.aqi_estimate) ||
    !Array.isArray(context.forecast)
  ) {
    return false;
  }

  return context.forecast.every(
    (item) =>
      isRecord(item) &&
      (typeof item.timestamp === "string" || item.timestamp === null) &&
      isCoachAQIEstimate(item.aqi_estimate)
  );
}

function toggleSelectedValue<T extends string>(
  selected: T[],
  value: T
): T[] {
  return selected.includes(value)
    ? selected.filter((item) => item !== value)
    : [...selected, value];
}

function formatCoachTimestamp(timestamp: string | null) {
  return timestamp ? timestamp.replace("T", " ") : "Time unavailable";
}

function fallbackReasonDescription(reason: string) {
  const descriptions: Record<string, string> = {
    air_quality_request_timeout:
      "The air-quality services took too long to respond.",
    air_quality_data_unavailable:
      "Current air-quality or forecast data could not be retrieved.",
    air_quality_data_invalid:
      "The air-quality provider returned data in an unexpected format.",
    insufficient_air_quality_data:
      "There was not enough current and forecast data for personalization.",
    gemini_api_key_missing:
      "The personalized recommendation service is not configured.",
    gemini_request_failed:
      "The personalized recommendation service was temporarily unavailable.",
    invalid_gemini_output:
      "The personalized recommendation service returned an unusable response."
  };

  return descriptions[reason] ?? "Personalized recommendations were unavailable.";
}

// -------------------- AI ASSISTANT --------------------

function FamilyRoutineCoach({
  coordinates,
  familyContext,
  requestInProgress,
  setAIRequestBusy
}: {
  coordinates: Coordinates;
  familyContext: FamilyRoutineContext;
  requestInProgress: MutableRefObject<boolean>;
  setAIRequestBusy: Dispatch<SetStateAction<boolean>>;
}) {
  const [coachResponse, setCoachResponse] =
    useState<FamilyRoutineCoachResponse | null>(null);
  const [coachLoading, setCoachLoading] = useState(false);
  const [coachError, setCoachError] = useState("");
  const activeController = useRef<AbortController | null>(null);
  const isMounted = useRef(true);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
      activeController.current?.abort();
    };
  }, []);

  async function requestRecommendations() {
    if (requestInProgress.current) return;

    requestInProgress.current = true;
    setAIRequestBusy(true);
    setCoachLoading(true);
    setCoachError("");
    setCoachResponse(null);

    const controller = new AbortController();
    activeController.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 30000);

    try {
      const response = await fetch(API_ENDPOINTS.familyRoutineCoach, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          ...coordinates,
          family_context: familyContext
        }),
        signal: controller.signal
      });

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }

      if (!response.ok) {
        const detail =
          isRecord(payload) && typeof payload.detail === "string"
            ? payload.detail
            : `The routine coach returned HTTP ${response.status}.`;
        throw new Error(detail);
      }

      if (!isFamilyRoutineCoachResponse(payload)) {
        throw new Error(
          "The routine coach returned a response in an unexpected format."
        );
      }

      if (isMounted.current) setCoachResponse(payload);
    } catch (error) {
      if (!isMounted.current) return;

      if (controller.signal.aborted) {
        setCoachError(
          "The routine request timed out. Check your connection and try again."
        );
      } else if (error instanceof TypeError) {
        setCoachError(
          "Unable to reach the routine coach. Check your internet connection and try again."
        );
      } else {
        setCoachError(
          error instanceof Error
            ? error.message
            : "Unable to load family routine recommendations. Please try again."
        );
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (activeController.current === controller) {
        activeController.current = null;
      }
      requestInProgress.current = false;
      setAIRequestBusy(false);
      if (isMounted.current) setCoachLoading(false);
    }
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void requestRecommendations();
  }

  const recommendationSections: Array<{
    category: RecommendationCategory;
    title: string;
  }> = [
    {
      category: "outdoor_activity_timing",
      title: "Outdoor activity timing"
    },
    {
      category: "indoor_air_improvement",
      title: "Indoor air-quality improvements"
    },
    {
      category: "family_daily_routine",
      title: "Family-friendly daily routines"
    },
    {
      category: "sustainable_alternative",
      title: "Sustainable alternatives"
    }
  ];

  return (
    <section className="section-block panel ai-family-coach" id="family-routine">
      <div className="section-heading">
        <div>
          <h3>
            <Sparkles size={19} /> Family Routine Coach
          </h3>
          <p>Air-quality guidance shaped around your household routines</p>
        </div>

        <span className="ai-tag">FAMILY ROUTINE COACH</span>
      </div>

      <p className="coach-intro">
        This uses the optional family preferences above and the same provider
        data as the shared AI companion. No profile names or medical details are sent.
      </p>

      <form onSubmit={handleSubmit} className="coach-form">
        <button
          type="submit"
          className="primary-button"
          disabled={coachLoading}
        >
          {coachLoading ? (
            <RefreshCw size={17} className="coach-spinner" aria-hidden="true" />
          ) : (
            <Send size={17} aria-hidden="true" />
          )}
          {coachLoading ? "Creating routine..." : "Get family recommendations"}
        </button>
      </form>

      {coachLoading && (
        <p className="coach-status" role="status" aria-live="polite">
          Checking Chennai air-quality conditions and preparing guidance...
        </p>
      )}

      {coachError && (
        <div className="coach-error" role="alert">
          <p>{coachError}</p>
          <button
            type="button"
            className="secondary-button"
            onClick={() => void requestRecommendations()}
            disabled={coachLoading}
          >
            <RefreshCw size={15} aria-hidden="true" /> Retry
          </button>
        </div>
      )}

      {!coachLoading && !coachError && !coachResponse && (
        <div className="coach-empty" role="status">
          <Sparkles size={19} aria-hidden="true" />
          <p>
            Your recommendations and the latest available AQI context will
            appear here. All lifestyle details are optional.
          </p>
        </div>
      )}

      {coachResponse && (
        <div className="coach-results" aria-live="polite">
          <div
            className={`coach-result-banner ${
              coachResponse.status === "personalized"
                ? "is-personalized"
                : "is-general"
            }`}
          >
            <div>
              <strong>
                {coachResponse.status === "personalized"
                  ? "Personalized Gemini recommendations"
                  : "General fallback guidance"}
              </strong>
              <p>
                {coachResponse.status === "personalized"
                  ? "Generated for the lifestyle context you selected."
                  : "These practical tips are general guidance, not Gemini-personalized advice."}
              </p>
              {coachResponse.status === "general_guidance" &&
                coachResponse.fallback_reason && (
                  <p className="coach-fallback-reason">
                    {fallbackReasonDescription(
                      coachResponse.fallback_reason
                    )}
                  </p>
                )}
            </div>
          </div>

          <section className="coach-air-context" aria-labelledby="coach-air-title">
            <div className="coach-subheading">
              <h4 id="coach-air-title">AQI and forecast context</h4>
              {coachResponse.air_quality_context && (
                <span>
                  {coachResponse.air_quality_context.source} ·{" "}
                  {coachResponse.data_status} data
                </span>
              )}
            </div>

            {coachResponse.air_quality_context ? (
              <>
                <div className="coach-current-aqi">
                  <div>
                    <span>Current AQI estimate</span>
                    <strong>
                      {coachResponse.air_quality_context.current.aqi_estimate
                        .aqi ??
                        coachResponse.air_quality_context.current.aqi_estimate
                          .aqi_display}
                    </strong>
                    <small>
                      {coachResponse.air_quality_context.current.aqi_estimate
                        .category ?? "Category unavailable"}
                    </small>
                  </div>
                  <p>
                    {formatCoachTimestamp(
                      coachResponse.air_quality_context.current.timestamp
                    )}
                    {coachResponse.air_quality_context.current.aqi_estimate
                      .dominant_pollutant
                      ? ` · Dominant pollutant: ${coachResponse.air_quality_context.current.aqi_estimate.dominant_pollutant}`
                      : ""}
                  </p>
                </div>

                <div className="coach-forecast">
                  <h5>Returned forecast estimates</h5>
                  {coachResponse.air_quality_context.forecast.length > 0 ? (
                    <div className="coach-forecast-list">
                      {coachResponse.air_quality_context.forecast.map(
                        (item, index) => (
                          <div
                            className="coach-forecast-item"
                            key={`${item.timestamp ?? "forecast"}-${index}`}
                          >
                            <span>{formatCoachTimestamp(item.timestamp)}</span>
                            <strong>
                              {item.aqi_estimate.aqi ??
                                item.aqi_estimate.aqi_display}
                            </strong>
                            <small>
                              {item.aqi_estimate.category ??
                                "Category unavailable"}
                            </small>
                          </div>
                        )
                      )}
                    </div>
                  ) : (
                    <p className="coach-no-forecast">
                      No forecast estimates were returned.
                    </p>
                  )}
                </div>
              </>
            ) : (
              <p className="coach-no-forecast">
                Current AQI and forecast estimates are unavailable for this
                response.
              </p>
            )}

            <p className="coach-disclosure">
              {coachResponse.data_limitations}
            </p>
          </section>

          {coachResponse.recommendations.length > 0 ? (
            <div className="coach-recommendation-sections">
              {recommendationSections.map((section) => {
                const recommendations =
                  coachResponse.recommendations.filter(
                    (recommendation) =>
                      recommendation.category === section.category
                  );

                return (
                  <section
                    className="coach-recommendation-section"
                    key={section.category}
                    aria-label={section.title}
                  >
                    <h4>{section.title}</h4>
                    {recommendations.length > 0 ? (
                      recommendations.map((recommendation, index) => (
                        <article
                          className="coach-recommendation"
                          key={`${recommendation.category}-${index}`}
                        >
                          <h5>{recommendation.title}</h5>
                          <p>{recommendation.action}</p>
                          <p className="coach-explanation">
                            <strong>Why this may help:</strong>{" "}
                            {recommendation.why_relevant}
                          </p>
                          {section.category ===
                            "sustainable_alternative" && (
                            <p className="coach-explanation">
                              <strong>Environmental impact:</strong>{" "}
                              {recommendation.environmental_impact_explanation}
                            </p>
                          )}
                        </article>
                      ))
                    ) : (
                      <p className="coach-no-forecast">
                        No recommendation was returned for this section.
                      </p>
                    )}
                  </section>
                );
              })}
            </div>
          ) : (
            <div className="coach-empty" role="status">
              <p>
                No recommendations were returned. You can try requesting them
                again.
              </p>
              <button
                type="button"
                className="secondary-button"
                onClick={() => void requestRecommendations()}
                disabled={coachLoading}
              >
                <RefreshCw size={15} aria-hidden="true" /> Retry
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

// -------------------- SHARED AI COMPANION --------------------

const COMPANION_TABS = [
  { id: "ask", label: "Ask BreatheBetter", mode: "ask" },
  { id: "scenario", label: "What-if", mode: "scenario" },
  { id: "pollutant", label: "Pollutants", mode: "pollutant" },
  { id: "briefing", label: "Daily brief", mode: "briefing" },
  { id: "family", label: "Family routine", mode: "family" }
] as const;

const COMPANION_PROMPTS = [
  "Is it a good time to exercise outdoors?",
  "What does today's AQI mean?",
  "Which pollutant contributes most to the current AQI?",
  "How should I adjust activities based on the forecast?"
];

const POLLUTANT_OPTIONS: Array<{
  key: PollutantKey;
  label: string;
  unit: string;
}> = [
  { key: "pm2_5", label: "PM2.5", unit: "µg/m³" },
  { key: "pm10", label: "PM10", unit: "µg/m³" },
  { key: "carbon_monoxide", label: "CO", unit: "µg/m³" },
  { key: "nitrogen_dioxide", label: "NO₂", unit: "µg/m³" },
  { key: "sulphur_dioxide", label: "SO₂", unit: "µg/m³" },
  { key: "ozone", label: "O₃", unit: "µg/m³" }
];

function AICompanionPanel({
  coordinates,
  familyContext,
  mode,
  requestInProgress,
  aiRequestBusy,
  setAIRequestBusy
}: {
  coordinates: Coordinates;
  familyContext: FamilyRoutineContext;
  mode: CompanionMode;
  requestInProgress: MutableRefObject<boolean>;
  aiRequestBusy: boolean;
  setAIRequestBusy: Dispatch<SetStateAction<boolean>>;
}) {
  const [question, setQuestion] = useState("");
  const [scenario, setScenario] = useState("outdoor_vs_indoor");
  const [pollutant, setPollutant] = useState<PollutantKey>("pm2_5");
  const [result, setResult] = useState<AICompanionResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const activeController = useRef<AbortController | null>(null);
  const isMounted = useRef(true);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
      activeController.current?.abort();
    };
  }, []);

  async function submitRequest() {
    if (requestInProgress.current) return;
    if (mode === "ask" && !question.trim()) {
      setError("Enter a question or choose one of the suggestions.");
      return;
    }

    requestInProgress.current = true;
    setAIRequestBusy(true);
    setLoading(true);
    setError("");
    setResult(null);

    const controller = new AbortController();
    activeController.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 30000);
    const payload = {
      ...coordinates,
      mode,
      ...(mode === "ask" ? { question: question.trim() } : {}),
      ...(mode === "scenario" ? { scenario } : {}),
      ...(mode === "pollutant" ? { pollutant } : {}),
      family_context: familyContext
    };

    try {
      const response = await fetch(API_ENDPOINTS.aiCompanion, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      let payloadResult: unknown = null;
      try {
        payloadResult = await response.json();
      } catch {
        payloadResult = null;
      }

      if (!response.ok) {
        throw new Error(
          `The AI Companion returned HTTP ${response.status}. Please retry.`
        );
      }
      if (!isAICompanionResponse(payloadResult) || payloadResult.mode !== mode) {
        throw new Error(
          "The AI Companion returned an unexpected response. Please retry."
        );
      }
      if (isMounted.current) setResult(payloadResult);
    } catch (requestError) {
      if (!isMounted.current) return;
      if (controller.signal.aborted) {
        setError("The request timed out. Check your connection and retry.");
      } else if (requestError instanceof TypeError) {
        setError("Could not reach the AI service. Check your connection and retry.");
      } else {
        setError(
          requestError instanceof Error
            ? requestError.message
            : "The request failed. Please retry."
        );
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (activeController.current === controller) {
        activeController.current = null;
      }
      requestInProgress.current = false;
      setAIRequestBusy(false);
      if (isMounted.current) setLoading(false);
    }
  }

  const current = result?.air_quality_context?.current;
  const selectedPollutant = POLLUTANT_OPTIONS.find(
    (option) => option.key === pollutant
  );
  const selectedReading =
    current && selectedPollutant
      ? current.current_pollutants[selectedPollutant.key]
      : null;
  const selectedSubIndex =
    current && selectedPollutant
      ? current.sub_indices[selectedPollutant.key]
      : undefined;

  return (
    <div className="ai-companion-panel">
      {mode === "ask" && (
        <form
          className="companion-form"
          onSubmit={(event) => {
            event.preventDefault();
            void submitRequest();
          }}
        >
          <label htmlFor="companion-question">Ask about your air-quality plans</label>
          <textarea
            id="companion-question"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            maxLength={500}
            rows={3}
            placeholder="For example: What can we do indoors when outdoor air quality is poor?"
            disabled={loading || aiRequestBusy}
          />
          <p>
            Do not include names, precise addresses, diagnoses, or other
            identifying or sensitive details in your question.
          </p>
          <div className="companion-suggestions" aria-label="Suggested questions">
            {COMPANION_PROMPTS.map((prompt) => (
              <button
                type="button"
                key={prompt}
                onClick={() => setQuestion(prompt)}
                disabled={loading}
              >
                {prompt}
              </button>
            ))}
          </div>
          <button
            type="submit"
            className="primary-button"
            disabled={loading || aiRequestBusy}
          >
            {loading ? (
              <RefreshCw size={17} className="coach-spinner" aria-hidden="true" />
            ) : (
              <Send size={17} aria-hidden="true" />
            )}
            {loading ? "Preparing an answer..." : "Ask BreatheBetter"}
          </button>
        </form>
      )}

      {mode === "scenario" && (
        <form
          className="companion-form companion-compact-form"
          onSubmit={(event) => {
            event.preventDefault();
            void submitRequest();
          }}
        >
          <label htmlFor="companion-scenario">Choose a comparison</label>
          <select
            id="companion-scenario"
            value={scenario}
            onChange={(event) => setScenario(event.target.value)}
            disabled={loading || aiRequestBusy}
          >
            <option value="outdoor_vs_indoor">Outdoor exercise vs indoor exercise</option>
            <option value="now_vs_later">Travel now vs a later forecast period</option>
            <option value="walking_vs_transit">Walking vs public transport</option>
            <option value="outdoor_vs_indoor_family">Outdoor family activity vs indoor alternative</option>
          </select>
          <p>
            This compares available general AQI context only—not routes,
            exposure quantities, or travel times.
          </p>
          <button
            type="submit"
            className="primary-button"
            disabled={loading || aiRequestBusy}
          >
            {loading ? "Comparing available context..." : "Compare scenarios"}
          </button>
        </form>
      )}

      {mode === "pollutant" && (
        <form
          className="companion-form companion-compact-form"
          onSubmit={(event) => {
            event.preventDefault();
            void submitRequest();
          }}
        >
          <label htmlFor="companion-pollutant">Choose a pollutant to explain</label>
          <select
            id="companion-pollutant"
            value={pollutant}
            onChange={(event) => {
              const selected = POLLUTANT_OPTIONS.find(
                (option) => option.key === event.target.value
              );
              if (selected) setPollutant(selected.key);
            }}
            disabled={loading || aiRequestBusy}
          >
            {POLLUTANT_OPTIONS.map((option) => (
              <option value={option.key} key={option.key}>
                {option.label}
              </option>
            ))}
          </select>
          <p>
            Gemini explains the pollutant; provider-backed readings and
            sub-indices are shown separately below.
          </p>
          <button
            type="submit"
            className="primary-button"
            disabled={loading || aiRequestBusy}
          >
            {loading ? "Preparing explanation..." : "Explain pollutant"}
          </button>
        </form>
      )}

      {mode === "briefing" && (
        <div className="companion-form">
          <p>
            Generate a concise brief from current AQI, available pollutant
            context, and returned forecast estimates. Nothing is generated until
            you request it.
          </p>
          <button
            type="button"
            className="primary-button"
            onClick={() => void submitRequest()}
            disabled={loading || aiRequestBusy}
          >
            {loading ? "Preparing today's brief..." : "Generate daily brief"}
          </button>
        </div>
      )}

      {loading && (
        <p className="companion-status" role="status" aria-live="polite">
          Loading provider-backed air-quality context and preparing guidance...
        </p>
      )}
      {error && (
        <div className="companion-error" role="alert">
          <p>{error}</p>
          <button
            type="button"
            className="secondary-button"
            onClick={() => void submitRequest()}
            disabled={loading}
          >
            <RefreshCw size={15} aria-hidden="true" /> Retry
          </button>
        </div>
      )}
      {!loading && !error && !result && (
        <div className="companion-empty" role="status">
          <Bot size={20} aria-hidden="true" />
          <p>
            Choose a question, comparison, pollutant, or daily brief. The
            assistant responds only when requested.
          </p>
        </div>
      )}

      {result && (
        <div className="companion-results" aria-live="polite">
          <div
            className={`companion-result-banner ${
              result.status === "personalized" ? "is-personalized" : "is-general"
            }`}
          >
            <strong>
              {result.status === "personalized"
                ? "Personalized Gemini response"
                : "General fallback guidance"}
            </strong>
            <p>
              {result.status === "personalized"
                ? "Gemini generated this explanation from the supplied data and selected context."
                : "Gemini was unavailable or its output could not be validated. This is deterministic general guidance."}
            </p>
            {result.fallback_reason && (
              <p>{fallbackReasonDescription(result.fallback_reason)}</p>
            )}
          </div>

          <section className="companion-data" aria-label="Provider air-quality data">
            <div className="companion-data-heading">
              <div>
                <h4>Backend AQI and forecast data</h4>
                <span>{result.air_quality_context?.source ?? "Provider data unavailable"}</span>
              </div>
              <span>{result.data_status} data</span>
            </div>
            {current ? (
              <>
                <div className="companion-current-data">
                  <p>
                    <strong>Current AQI estimate:</strong>{" "}
                    {current.aqi_estimate.aqi ??
                      current.aqi_estimate.aqi_display}
                    {current.aqi_estimate.category
                      ? ` · ${current.aqi_estimate.category}`
                      : ""}
                  </p>
                  <p>
                    <strong>Dominant pollutant:</strong>{" "}
                    {current.aqi_estimate.dominant_pollutant ??
                      "Not available"}
                  </p>
                  {mode === "pollutant" && selectedPollutant && (
                    <p>
                      <strong>
                        {selectedPollutant.label} current model estimate:
                      </strong>{" "}
                      {typeof selectedReading === "number"
                        ? `${selectedReading} ${selectedPollutant.unit}`
                        : "Not available"}
                      {selectedSubIndex
                        ? ` · AQI sub-index ${selectedSubIndex.sub_index} (${selectedSubIndex.category})`
                        : ""}
                    </p>
                  )}
                  {current.timestamp && (
                    <p>
                      <strong>Provider timestamp:</strong>{" "}
                      {formatCoachTimestamp(current.timestamp)}
                    </p>
                  )}
                </div>
                {result.mode === "briefing" && (
                  <div className="companion-brief-sections">
                    <section>
                      <h5>Today's summary</h5>
                      <p>{result.answer}</p>
                    </section>
                    <section>
                      <h5>Forecast changes</h5>
                      <p>{result.explanation}</p>
                      <p>{result.forecast_note}</p>
                    </section>
                  </div>
                )}
              </>
            ) : (
              <p>Current provider data is unavailable; no value is inferred.</p>
            )}

            {result.air_quality_context?.forecast.length ? (
              <div className="companion-forecast">
                <h5>Returned forecast estimates</h5>
                <div className="companion-forecast-list">
                  {result.air_quality_context.forecast.map((item, index) => (
                    <div
                      className="companion-forecast-item"
                      key={`${item.timestamp}-${index}`}
                    >
                      <span>{formatCoachTimestamp(item.timestamp)}</span>
                      <strong>
                        {item.aqi_estimate.aqi ??
                          item.aqi_estimate.aqi_display}
                      </strong>
                      <small>
                        {item.aqi_estimate.category ?? "Category unavailable"}
                      </small>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p>No forecast estimates are available.</p>
            )}
            <p className="companion-disclosure">{result.data_limitations}</p>
          </section>

          {result.mode !== "briefing" && (
            <section className="companion-answer">
              <h4>{result.mode === "pollutant" ? "Educational explanation" : "AI guidance"}</h4>
              <p>{result.answer}</p>
              <p className="companion-why">
                <strong>Why this is relevant:</strong> {result.explanation}
              </p>
            </section>
          )}
          <section className="companion-actions">
            <h4>
              {result.mode === "briefing"
                ? "Recommended daily actions"
                : "Practical considerations"}
            </h4>
            <ul>
              {result.practical_actions.map((action, index) => {
                const briefingHeadings = [
                  "Outdoor timing",
                  "Indoor precaution",
                  "Family action"
                ];
                return (
                  <li key={`${index}-${action}`}>
                    {result.mode === "briefing" && (
                      <strong>{briefingHeadings[index] ?? "Action"}: </strong>
                    )}
                    {action}
                  </li>
                );
              })}
            </ul>
            <p>{result.forecast_note}</p>
            <p className="companion-disclosure">{result.limitations}</p>
          </section>
        </div>
      )}
    </div>
  );
}

function AIAssistant({ coordinates }: { coordinates: Coordinates }) {
  const [activeTab, setActiveTab] = useState<(typeof COMPANION_TABS)[number]["id"]>(
    "ask"
  );
  const [aiRequestBusy, setAIRequestBusy] = useState(false);
  const requestInProgress = useRef(false);
  const [familyContext, setFamilyContext] = useState<FamilyRoutineContext>({
    age_groups: [],
    regular_activities: [],
    preferred_outdoor_periods: [],
    usual_travel_modes: []
  });

  return (
    <section className="section-block panel ai-studio" id="assistant">
      <div className="section-heading">
        <div>
          <h3>
            <MessageCircle size={19} /> Ask BreatheBetter
          </h3>
          <p>One AI workspace for questions, scenarios, pollutants, and daily planning</p>
        </div>
        <span className="ai-tag">AI COMPANION</span>
      </div>

      <p className="coach-intro">
        Gemini explains provider-backed data; it does not supply or change AQI
        values. Answers are informational, not medical advice.
      </p>

      <details className="ai-family-preferences">
        <summary>Optional family preferences</summary>
        <p>
          Only broad categories are sent with your request. Family profile
          names and routines saved in this browser are not shared.
        </p>
        <div className="coach-context-grid">
          <FamilyContextField
            title="Age groups"
            values={FAMILY_CONTEXT_OPTIONS.age_groups}
            selected={familyContext.age_groups}
            disabled={aiRequestBusy}
            onChange={(value) =>
              setFamilyContext((current) => ({
                ...current,
                age_groups: toggleSelectedValue(current.age_groups, value)
              }))
            }
          />
          <FamilyContextField
            title="Regular activities"
            values={FAMILY_CONTEXT_OPTIONS.regular_activities}
            selected={familyContext.regular_activities}
            disabled={aiRequestBusy}
            onChange={(value) =>
              setFamilyContext((current) => ({
                ...current,
                regular_activities: toggleSelectedValue(
                  current.regular_activities,
                  value
                )
              }))
            }
          />
          <FamilyContextField
            title="Preferred outdoor times"
            values={FAMILY_CONTEXT_OPTIONS.preferred_outdoor_periods}
            selected={familyContext.preferred_outdoor_periods}
            disabled={aiRequestBusy}
            onChange={(value) =>
              setFamilyContext((current) => ({
                ...current,
                preferred_outdoor_periods: toggleSelectedValue(
                  current.preferred_outdoor_periods,
                  value
                )
              }))
            }
          />
          <FamilyContextField
            title="Usual travel modes"
            values={FAMILY_CONTEXT_OPTIONS.usual_travel_modes}
            selected={familyContext.usual_travel_modes}
            disabled={aiRequestBusy}
            onChange={(value) =>
              setFamilyContext((current) => ({
                ...current,
                usual_travel_modes: toggleSelectedValue(
                  current.usual_travel_modes,
                  value
                )
              }))
            }
          />
        </div>
      </details>

      <div className="ai-companion-tabs" role="tablist" aria-label="AI Companion tools">
        {COMPANION_TABS.map((tab) => (
          <button
            type="button"
            role="tab"
            key={tab.id}
            id={`ai-tab-${tab.id}`}
            aria-selected={activeTab === tab.id}
            aria-controls={`ai-panel-${tab.id}`}
            tabIndex={0}
            disabled={aiRequestBusy}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div
        id="ai-panel-ask"
        role="tabpanel"
        aria-labelledby="ai-tab-ask"
        hidden={activeTab !== "ask"}
      >
        <AICompanionPanel
          coordinates={coordinates}
          familyContext={familyContext}
          mode="ask"
          requestInProgress={requestInProgress}
          aiRequestBusy={aiRequestBusy}
          setAIRequestBusy={setAIRequestBusy}
        />
      </div>
      <div
        id="ai-panel-scenario"
        role="tabpanel"
        aria-labelledby="ai-tab-scenario"
        hidden={activeTab !== "scenario"}
      >
        <AICompanionPanel
          coordinates={coordinates}
          familyContext={familyContext}
          mode="scenario"
          requestInProgress={requestInProgress}
          aiRequestBusy={aiRequestBusy}
          setAIRequestBusy={setAIRequestBusy}
        />
      </div>
      <div
        id="ai-panel-pollutant"
        role="tabpanel"
        aria-labelledby="ai-tab-pollutant"
        hidden={activeTab !== "pollutant"}
      >
        <AICompanionPanel
          coordinates={coordinates}
          familyContext={familyContext}
          mode="pollutant"
          requestInProgress={requestInProgress}
          aiRequestBusy={aiRequestBusy}
          setAIRequestBusy={setAIRequestBusy}
        />
      </div>
      <div
        id="ai-panel-briefing"
        role="tabpanel"
        aria-labelledby="ai-tab-briefing"
        hidden={activeTab !== "briefing"}
      >
        <AICompanionPanel
          coordinates={coordinates}
          familyContext={familyContext}
          mode="briefing"
          requestInProgress={requestInProgress}
          aiRequestBusy={aiRequestBusy}
          setAIRequestBusy={setAIRequestBusy}
        />
      </div>
      <div
        id="ai-panel-family"
        role="tabpanel"
        aria-labelledby="ai-tab-family"
        hidden={activeTab !== "family"}
      >
        <FamilyRoutineCoach
          coordinates={coordinates}
          familyContext={familyContext}
          requestInProgress={requestInProgress}
          setAIRequestBusy={setAIRequestBusy}
        />
      </div>
    </section>
  );
}

function FamilyContextField<T extends string>({
  title,
  values,
  selected,
  onChange,
  disabled
}: {
  title: string;
  values: ReadonlyArray<{ value: T; label: string }>;
  selected: T[];
  onChange: (value: T) => void;
  disabled: boolean;
}) {
  const id = `family-context-${title.toLowerCase().replace(/[^a-z]+/g, "-")}`;

  return (
    <fieldset className="coach-context-group" disabled={disabled}>
      <legend>{title} (optional)</legend>
      <div className="coach-options">
        {values.map((option) => (
          <label key={option.value} className="coach-option">
            <input
              type="checkbox"
              id={`${id}-${option.value}`}
              checked={selected.includes(option.value)}
              onChange={() => onChange(option.value)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}


export default AIAssistant;
