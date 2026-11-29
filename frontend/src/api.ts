const BACKEND_BASE_URL = "https://breathebetter-ai.onrender.com";

export const API_ENDPOINTS = {
  health: `${BACKEND_BASE_URL}/health`,
  airQuality: `${BACKEND_BASE_URL}/api/air-quality`,
  forecast: `${BACKEND_BASE_URL}/api/air-quality/forecast`,
  familyRoutineCoach: `${BACKEND_BASE_URL}/api/family-routine-coach`,
  aiCompanion: `${BACKEND_BASE_URL}/api/ai-companion`
} as const;
