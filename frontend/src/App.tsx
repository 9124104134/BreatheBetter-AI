
import {
  Component,
  lazy,
  Suspense,
  useState,
  useEffect,
  useRef,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  Activity,
  Wind,
  MapPin,
  LayoutDashboard,
  Users,
  CalendarDays,
  Home,
  Map,
  MessageCircle,
  Settings,
  Bell,
  ArrowUpRight,
  Sun,
  Cloud,
  Droplets,
  ShieldCheck,
  Clock,
  Sparkles,
  Menu,
  X,
  Plus,
  Heart,
  Navigation,
  CheckCircle2,
  RefreshCw,
  Trophy,
  Leaf,
} from "lucide-react";
import { API_ENDPOINTS } from "./api";

const LazyTrendChart = lazy(() => import("./ForecastChart"));
const LazyAIAssistant = lazy(() => import("./AIWorkspace"));

class LazySectionErrorBoundary extends Component<
  {
    anchorId: string;
    className: string;
    label: string;
    children: ReactNode;
  },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;

    return (
      <section
        id={this.props.anchorId}
        className={this.props.className}
        role="alert"
      >
        <p>{this.props.label} could not be loaded.</p>
        <button
          type="button"
          className="secondary-button"
          onClick={() => window.location.reload()}
        >
          Retry loading
        </button>
      </section>
    );
  }
}

// -------------------- API CONFIGURATION --------------------

const CHENNAI_COORDINATES = {
  latitude: 13.0827,
  longitude: 80.2707
};

const CHENNAI_COORDINATE_QUERY = new URLSearchParams({
  latitude: String(CHENNAI_COORDINATES.latitude),
  longitude: String(CHENNAI_COORDINATES.longitude)
}).toString();

const AIR_QUALITY_API_URL =
  `${API_ENDPOINTS.airQuality}?${CHENNAI_COORDINATE_QUERY}`;
const AIR_QUALITY_FORECAST_API_URL =
  `${API_ENDPOINTS.forecast}?${CHENNAI_COORDINATE_QUERY}`;

const FAMILY_PROFILE_STORAGE_KEY = "breathebetter-family-profiles-v1";
const CLEAN_AIR_CHALLENGE_STORAGE_KEY =
  "breathebetter-clean-air-challenges-v1";

// -------------------- API TYPES --------------------

type PollutantKey =
  | "pm2_5"
  | "pm10"
  | "carbon_monoxide"
  | "nitrogen_dioxide"
  | "sulphur_dioxide"
  | "ozone";

type AirQualityResponse = {
  location?: string;
  latitude: number;
  longitude: number;
  timestamp: string;
  data_type: string;
  source: string;
  current_pollutants: Partial<
    Record<PollutantKey, number | null>
  >;
  pollutant_averages: Partial<
    Record<PollutantKey, number | null>
  >;
  sub_indices: Partial<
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
  aqi_estimate: {
    aqi: number | null;
    aqi_display: string;
    category: string | null;
    dominant_pollutant: string | null;
    valid_pollutant_count: number;
    minimum_pollutants_required: number;
  };
  data_coverage?: Record<
    string,
    {
      valid_hours?: number;
      required_hours?: number;
      sufficient?: boolean;
    }
  >;
  notes?: string[];
};

type ForecastItem = {
  timestamp: string;
  aqi_estimate: {
    aqi: number | null;
    aqi_display: string;
    category: string | null;
    dominant_pollutant: string | null;
    valid_pollutant_count: number;
    minimum_pollutants_required: number;
  };
  pollutant_averages: Partial<
    Record<PollutantKey, number | null>
  >;
  sub_indices: Partial<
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
};

type AirQualityForecastResponse = {
  location: string;
  latitude: number;
  longitude: number;
  data_type: string;
  source: string;
  attribution: string;
  forecast_period: string;
  averaging_method: string;
  notes: string[];
  forecast: ForecastItem[];
};

type FamilyMember = {
  id: number;
  group: "Adult" | "Child" | "Senior";
  activity: string;
};

type FamilyProfileLoadResult = {
  members: FamilyMember[];
  storageAvailable: boolean;
  warning: string;
};

type NotificationItem = {
  id: number;
  title: string;
  message: string;
  time: string;
  unread: boolean;
};

type CleanAirChallengeState = {
  completed_by_date: Record<string, string[]>;
  storage_available: boolean;
  warning: string;
};

// -------------------- NAVIGATION --------------------

const navigation = [
  { name: "Overview", icon: LayoutDashboard, href: "#overview" },
  { name: "Air Quality", icon: Wind, href: "#air-quality" },
  { name: "Family Profiles", icon: Users, href: "#family" },
  { name: "Daily Planner", icon: CalendarDays, href: "#planner-details" },
  { name: "Indoor Air", icon: Home, href: "#indoor-details" },
  { name: "Route Planner", icon: Map, href: "#routes" },
  { name: "AI Companion", icon: MessageCircle, href: "#assistant" },
  { name: "Clean-Air Challenge", icon: Trophy, href: "#clean-air-challenge" }
];

// -------------------- POLLUTANT CONFIGURATION --------------------

const pollutantConfig = [
  { key: "pm2_5", name: "PM2.5", unit: "µg/m³", icon: Wind },
  { key: "pm10", name: "PM10", unit: "µg/m³", icon: Activity },
  {
    key: "nitrogen_dioxide",
    name: "NO₂",
    unit: "µg/m³",
    icon: Cloud
  },
  { key: "ozone", name: "O₃", unit: "µg/m³", icon: Sun },
  {
    key: "carbon_monoxide",
    name: "CO",
    unit: "µg/m³",
    icon: Activity
  },
  {
    key: "sulphur_dioxide",
    name: "SO₂",
    unit: "µg/m³",
    icon: Wind
  }
] as const;

// -------------------- HELPERS --------------------

function formatForecastTime(timestamp: string) {
  const date = new Date(`${timestamp}:00+05:30`);

  return date.toLocaleTimeString("en-IN", {
    hour: "numeric",
    hour12: true,
    timeZone: "Asia/Kolkata"
  });
}

function lowestForecastEstimate(
  forecast: ForecastItem[]
): ForecastItem | null {
  return forecast.reduce<ForecastItem | null>((lowest, item) => {
    const aqi = item.aqi_estimate.aqi;
    if (aqi === null) return lowest;
    return lowest === null || aqi < (lowest.aqi_estimate.aqi ?? Infinity)
      ? item
      : lowest;
  }, null);
}

function useNearViewport(anchorId: string) {
  const [isNearViewport, setIsNearViewport] = useState(false);
  const targetRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const target = targetRef.current;
    if (!target) return;

    if (
      typeof IntersectionObserver === "undefined" ||
      window.location.hash === `#${anchorId}`
    ) {
      setIsNearViewport(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsNearViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: "320px" }
    );
    observer.observe(target);

    return () => observer.disconnect();
  }, [anchorId]);

  return { isNearViewport, targetRef };
}

function DeferredTrendChart({
  forecast,
  loading,
  error,
  onRetry
}: {
  forecast: ForecastItem[];
  loading: boolean;
  error: string;
  onRetry: () => void;
}) {
  const { isNearViewport, targetRef } = useNearViewport("trends");

  if (isNearViewport) {
    return (
      <LazySectionErrorBoundary
        anchorId="trends"
        className="panel trend-panel"
        label="Forecast chart"
      >
        <Suspense
          fallback={
            <section
              className="panel trend-panel"
              id="trends"
              aria-busy="true"
            >
              <p className="chart-area" role="status">
                Loading forecast chart…
              </p>
            </section>
          }
        >
          <LazyTrendChart
            forecast={forecast}
            formatForecastTime={formatForecastTime}
            loading={loading}
            error={error}
            onRetry={onRetry}
          />
        </Suspense>
      </LazySectionErrorBoundary>
    );
  }

  return (
    <section
      className="panel trend-panel"
      id="trends"
      ref={targetRef}
      aria-busy="true"
    >
      <div className="section-heading">
        <div>
          <h3>24-Hour Air Quality Forecast</h3>
          <p>Expected AQI changes throughout the next 24 hours</p>
        </div>
        <span className="chart-period">Next 24 Hours</span>
      </div>
      <div className="chart-area" role="status" aria-live="polite">
        <p>The forecast chart loads when this section comes into view.</p>
      </div>
      <p className="chart-note">
        Forecast source: Open-Meteo Air Quality API (CAMS). Model-based
        estimates, not official CPCB station forecasts. Each point represents
        a forecast averaging window.
      </p>
    </section>
  );
}

function DeferredAIAssistant() {
  const { isNearViewport, targetRef } = useNearViewport("assistant");

  if (isNearViewport) {
    return (
      <LazySectionErrorBoundary
        anchorId="assistant"
        className="section-block panel ai-studio"
        label="AI Companion"
      >
        <Suspense
          fallback={
            <section
              className="section-block panel ai-studio"
              id="assistant"
              aria-busy="true"
            >
              <p role="status" aria-live="polite">
                Loading AI Companion…
              </p>
            </section>
          }
        >
          <LazyAIAssistant coordinates={CHENNAI_COORDINATES} />
        </Suspense>
      </LazySectionErrorBoundary>
    );
  }

  return (
    <section
      className="section-block panel ai-studio"
      id="assistant"
      ref={targetRef}
      aria-busy="true"
    >
      <div className="section-heading">
        <h3>Ask BreatheBetter</h3>
        <span className="ai-tag">AI COMPANION</span>
      </div>
      <p role="status" aria-live="polite">
        AI tools load when this section comes into view.
      </p>
    </section>
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isFamilyMember(value: unknown): value is FamilyMember {
  return (
    isRecord(value) &&
    typeof value.id === "number" &&
    Number.isSafeInteger(value.id) &&
    value.id > 0 &&
    (value.group === "Adult" ||
      value.group === "Child" ||
      value.group === "Senior") &&
    typeof value.activity === "string" &&
    value.activity.length <= 120
  );
}

function isFamilyMemberList(value: unknown): value is FamilyMember[] {
  return (
    Array.isArray(value) &&
    value.every(isFamilyMember) &&
    new Set(value.map((member) => member.id)).size === value.length
  );
}

function loadFamilyProfiles(): FamilyProfileLoadResult {
  try {
    const savedProfiles = window.localStorage.getItem(
      FAMILY_PROFILE_STORAGE_KEY
    );
    if (savedProfiles === null) {
      return {
        members: [],
        storageAvailable: true,
        warning: ""
      };
    }

    const parsedProfiles: unknown = JSON.parse(savedProfiles);
    if (isFamilyMemberList(parsedProfiles)) {
      return {
        members: parsedProfiles.map(({ id, group, activity }) => ({
          id,
          group,
          activity
        })),
        storageAvailable: true,
        warning: ""
      };
    }

    return {
      members: [],
      storageAvailable: true,
      warning: "Saved profiles were invalid and were cleared."
    };
  } catch {
    return {
      members: [],
      storageAvailable: false,
      warning:
        "Local browser storage is unavailable. Profile edits will last only until you leave this page."
    };
  }
}

function getLocalDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isValidChallengeHistory(value: unknown): value is Record<string, string[]> {
  return (
    isRecord(value) &&
    Object.entries(value).every(
      ([date, completed]) =>
        /^\d{4}-\d{2}-\d{2}$/.test(date) &&
        Array.isArray(completed) &&
        completed.every((id) =>
          ["vehicle-trip", "shared-travel", "suitable-walk", "indoor-source"]
            .includes(id)
        )
    )
  );
}

function loadCleanAirChallengeState(): CleanAirChallengeState {
  try {
    const saved = window.localStorage.getItem(
      CLEAN_AIR_CHALLENGE_STORAGE_KEY
    );
    if (saved === null) {
      return {
        completed_by_date: {},
        storage_available: true,
        warning: ""
      };
    }

    const parsed: unknown = JSON.parse(saved);
    if (isValidChallengeHistory(parsed)) {
      return {
        completed_by_date: parsed,
        storage_available: true,
        warning: ""
      };
    }
    return {
      completed_by_date: {},
      storage_available: true,
      warning: "Saved challenge progress was invalid and has been reset."
    };
  } catch {
    return {
      completed_by_date: {},
      storage_available: false,
      warning: "Progress cannot be saved in this browser."
    };
  }
}

// -------------------- SIDEBAR --------------------

function Sidebar() {
  const [active, setActive] = useState("Overview");
  const [mobileOpen, setMobileOpen] = useState(false);

  function closeMobileMenu() {
    setMobileOpen(false);
  }

  return (
    <>
      <button
        type="button"
        className="mobile-menu"
        onClick={() => setMobileOpen((previous) => !previous)}
        aria-label="Toggle navigation"
        aria-expanded={mobileOpen}
      >
        {mobileOpen ? <X size={23} /> : <Menu size={23} />}
      </button>

      {mobileOpen && (
        <div
          className="mobile-overlay"
          onClick={closeMobileMenu}
          aria-hidden="true"
        />
      )}

      <aside className={`sidebar ${mobileOpen ? "sidebar-open" : ""}`}>
        <a
          className="brand"
          href="#overview"
          onClick={() => {
            setActive("Overview");
            closeMobileMenu();
          }}
        >
          <div className="brand-icon">
            <Wind size={23} />
          </div>
          <div>
            <h2>
              BreatheBetter<span>AI</span>
            </h2>
            <p>SMART AIR. HEALTHY LIFE.</p>
          </div>
        </a>

        <div className="nav-label">WORKSPACE</div>

        <nav className="navigation">
          {navigation.map((item) => {
            const Icon = item.icon;

            return (
              <a
                key={item.name}
                href={item.href}
                className={`nav-item ${
                  active === item.name ? "active" : ""
                }`}
                onClick={() => {
                  setActive(item.name);
                  closeMobileMenu();
                }}
              >
                <Icon size={19} />
                <span>{item.name}</span>
              </a>
            );
          })}
        </nav>

        <div className="sidebar-bottom">
          <div className="upgrade-card">
            <Sparkles size={20} />
            <h4>Your air, understood.</h4>
            <p>
              Get personalized insights for a healthier everyday.
            </p>
          </div>

          <a
            href="#settings"
            className={`nav-item ${
              active === "Settings" ? "active" : ""
            }`}
            onClick={() => {
              setActive("Settings");
              closeMobileMenu();
            }}
          >
            <Settings size={19} />
            <span>Settings</span>
          </a>

          <a
            href="#family"
            className="profile-mini profile-link"
            onClick={() => {
              setActive("Family Profiles");
              closeMobileMenu();
            }}
          >
            <div className="avatar">S</div>
            <div>
              <strong>My Family</strong>
              <p>Open family profile</p>
            </div>
            <ArrowUpRight size={16} />
          </a>
        </div>
      </aside>
    </>
  );
}

// -------------------- HEADER + NOTIFICATIONS --------------------

function Header({
  airQuality
}: {
  airQuality: AirQualityResponse | null;
}) {
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] =
    useState<NotificationItem[]>([]);
  const seenAQIUpdates = useRef(new Set<string>());

  useEffect(() => {
    const estimate = airQuality?.aqi_estimate;
    const category = estimate?.category?.toLowerCase();
    if (
      !airQuality ||
      !estimate ||
      !category ||
      !["poor", "very poor", "severe"].includes(category)
    ) {
      return;
    }

    const observedDate = airQuality.timestamp.slice(0, 10) || "current";
    const updateKey = `${observedDate}:${category}`;
    if (seenAQIUpdates.current.has(updateKey)) return;

    seenAQIUpdates.current.add(updateKey);
    setNotifications((current) => [
      {
        id: Date.now(),
        title: "Elevated model-based AQI estimate",
        message:
          `The current estimate is categorized as ${estimate.category} ` +
          `(AQI ${estimate.aqi ?? estimate.aqi_display}). Review official ` +
          "local advisories; this is not a monitoring-station measurement.",
        time: new Date().toLocaleTimeString(),
        unread: true
      },
      ...current
    ]);
  }, [airQuality]);

  const unreadCount = notifications.filter(
    (notification) => notification.unread
  ).length;

  function markAllAsRead() {
    setNotifications((current) =>
      current.map((notification) => ({
        ...notification,
        unread: false
      }))
    );
  }

  function markAsRead(id: number) {
    setNotifications((current) =>
      current.map((notification) =>
        notification.id === id
          ? { ...notification, unread: false }
          : notification
      )
    );
  }

  function clearNotifications() {
    setNotifications([]);
  }

  return (
    <header className="topbar">
      <div className="breadcrumb">
        <span>Workspace</span>
        <span>/</span>
        <strong>BreatheBetter AI</strong>
      </div>

      <div className="header-actions">
        <div
          className="location-box"
          role="group"
          title="Current and forecast AQI requests use the Chennai default coordinates."
          aria-label="AQI data location: Chennai, India, fixed default"
        >
          <MapPin size={17} aria-hidden="true" />
          <span>Chennai, India</span>
          <small>default</small>
        </div>

        <div className="notification-wrapper">
          <button
            type="button"
            className="icon-button notification-button"
            aria-label={`Notifications${
              unreadCount > 0 ? `, ${unreadCount} unread` : ""
            }`}
            aria-expanded={notificationsOpen}
            onClick={() =>
              setNotificationsOpen((previous) => !previous)
            }
          >
            <Bell size={19} />

            {unreadCount > 0 && (
              <span className="notification-dot" />
            )}
          </button>

          {notificationsOpen && (
            <div className="notification-panel">
              <div className="notification-header">
                <div>
                  <h3>Notifications</h3>
                  <p>
                    {unreadCount > 0
                      ? `${unreadCount} unread notifications`
                      : "You're all caught up"}
                  </p>
                  <small>In-app updates only; browser push is not enabled.</small>
                </div>

                <button
                  type="button"
                  className="notification-close"
                  onClick={() => setNotificationsOpen(false)}
                  aria-label="Close notifications"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="notification-actions">
                <button
                  type="button"
                  onClick={markAllAsRead}
                  disabled={unreadCount === 0}
                >
                  Mark all as read
                </button>

                <button
                  type="button"
                  onClick={clearNotifications}
                  disabled={notifications.length === 0}
                >
                  Clear all
                </button>
              </div>

              <div className="notification-list">
                {notifications.length === 0 ? (
                  <div className="notification-empty">
                    <Bell size={25} />
                    <strong>No notifications</strong>
                    <p>You're all caught up!</p>
                  </div>
                ) : (
                  notifications.map((notification) => (
                    <button
                      type="button"
                      key={notification.id}
                      className={`notification-item ${
                        notification.unread ? "unread" : ""
                      }`}
                      onClick={() => markAsRead(notification.id)}
                    >
                      <span className="notification-icon">
                        <Bell size={17} />
                      </span>

                      <span className="notification-content">
                        <strong>{notification.title}</strong>
                        <span>{notification.message}</span>
                        <small>{notification.time}</small>
                      </span>

                      {notification.unread && (
                        <span className="unread-indicator" />
                      )}
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        <a
          href="#family"
          className="avatar profile-avatar"
          aria-label="Open my family profile"
          title="Open My Family"
        >
          S
        </a>
      </div>
    </header>
  );
}

// -------------------- AQI OVERVIEW --------------------

function AQICard({
  data,
  loading,
  error,
  onRefresh
}: {
  data: AirQualityResponse | null;
  loading: boolean;
  error: string;
  onRefresh: () => void;
}) {
  const aqi = data?.aqi_estimate;
  const aqiValue = aqi?.aqi_display ?? "—";
  const category = aqi?.category ?? "Unavailable";

  const timestamp = data?.timestamp
    ? `${data.timestamp.replace("T", " ")} (IST)`
    : "Not available";

  return (
    <section className="aqi-card" id="overview">
      <div className="aqi-card-content">
        <div className="live-label" aria-live="polite">
          <span className="live-dot" />
          {loading
            ? "FETCHING AIR QUALITY"
            : error
              ? "DATA UNAVAILABLE"
              : "LIVE MODEL DATA"}
        </div>

        <button
          type="button"
          className="primary-button"
          onClick={onRefresh}
          disabled={loading}
        >
          <RefreshCw
            size={16}
            className={loading ? "refresh-spinning" : ""}
          />
          {loading ? "Refreshing..." : "Refresh Air Quality"}
        </button>

        <h3>Current Air Quality</h3>

        <p className="aqi-description">
          Your air quality overview for Chennai
        </p>

        <div className="aqi-score">
          <span>{loading ? "..." : aqiValue}</span>

          <div>
            <span className="aqi-status">{category}</span>
            <p>
              {data
                ? "Estimated AQI value"
                : loading
                  ? "Fetching data..."
                  : "AQI unavailable"}
            </p>
          </div>
        </div>

        <p className="aqi-message">
          {loading
            ? "Fetching the latest available pollutant information."
            : error
              ? "Air-quality data could not be retrieved. Please try again."
              : !aqi || aqi.aqi === null
                ? "There is insufficient pollutant data to calculate an AQI estimate."
                : `The dominant pollutant is ${
                    aqi.dominant_pollutant ?? "not available"
                  }. Use this estimate to inform your outdoor activity planning.`}
        </p>

        {error && (
          <p className="form-message" role="alert">
            {error}
          </p>
        )}

        <div className="aqi-footer">
          <span>
            <MapPin size={15} /> Chennai, India
          </span>

          <span>
            <Clock size={15} /> {timestamp}
          </span>
        </div>

        <p className="chart-note">
          Source: {data?.source ?? "Open-Meteo Air Quality API"}.
          This is a model-based estimate, not an official CPCB
          monitoring-station reading.
        </p>
      </div>

      <div className="aqi-visual">
        <div className="aqi-ring">
          <div className="ring-inner">
            <Wind size={39} />
            <strong>{loading ? "..." : aqiValue}</strong>
            <span>AQI</span>
          </div>
        </div>

        <p>Air Quality Index</p>

        <span className="sample-tag">
          MODEL-BASED ESTIMATE
        </span>
      </div>
    </section>
  );
}

// -------------------- POLLUTANTS --------------------

function PollutantSection({
  data,
  loading
}: {
  data: AirQualityResponse | null;
  loading: boolean;
}) {
  return (
    <section className="section-block" id="air-quality">
      <div className="section-heading">
        <div>
          <h3>Pollutant Overview</h3>
          <p>
            Current pollutant concentrations from Open-Meteo
          </p>
        </div>

        <span className="ai-tag">MODEL DATA</span>
      </div>

      <div className="pollutant-grid">
        {pollutantConfig.map((pollutant) => {
          const Icon = pollutant.icon;

          const value =
            data?.current_pollutants?.[pollutant.key];

          const status =
            data?.sub_indices?.[pollutant.key]?.category ??
            "Unavailable";

          return (
            <div className="pollutant-card" key={pollutant.key}>
              <div className="pollutant-top">
                <div className="pollutant-icon">
                  <Icon size={19} />
                </div>

                <span
                  className={`status status-${status
                    .toLowerCase()
                    .replace(/\s+/g, "-")}`}
                >
                  {loading ? "Loading" : status}
                </span>
              </div>

              <h4>{pollutant.name}</h4>

              <div className="pollutant-value">
                {loading
                  ? "..."
                  : value !== null && value !== undefined
                    ? Number(value.toFixed(2))
                    : "—"}

                <span>{pollutant.unit}</span>
              </div>
            </div>
          );
        })}
      </div>

      <p className="chart-note">
        These are current model-based pollutant concentrations.
        The displayed status is based on the corresponding
        calculated sub-index, where sufficient historical data
        is available.
      </p>
    </section>
  );
}

// -------------------- 24-HOUR FORECAST --------------------

// -------------------- RECOMMENDATIONS --------------------

function Recommendations() {
  return (
    <section className="panel recommendations" id="planner">
      <div className="section-heading">
        <div>
          <h3>
            <Sparkles size={19} /> Daily Air-Quality Ideas
          </h3>
          <p>Static examples; request personalized guidance in the AI Companion</p>
        </div>

        <span className="ai-tag">SAMPLE IDEAS</span>
      </div>

      <a href="#planner-details" className="recommendation-item">
        <div className="recommendation-icon green">
          <Sun size={19} />
        </div>
        <div>
          <strong>Morning activity</strong>
          <p>Check the latest AQI before planning outdoor exercise.</p>
        </div>
        <ArrowUpRight size={16} />
      </a>

      <a href="#family" className="recommendation-item">
        <div className="recommendation-icon orange">
          <ShieldCheck size={19} />
        </div>
        <div>
          <strong>Family protection</strong>
          <p>Explore air-quality planning for your family.</p>
        </div>
        <ArrowUpRight size={16} />
      </a>

      <a href="#indoor-details" className="recommendation-item">
        <div className="recommendation-icon blue">
          <Droplets size={19} />
        </div>
        <div>
          <strong>Indoor air care</strong>
          <p>Explore practical ways to improve indoor air.</p>
        </div>
        <ArrowUpRight size={16} />
      </a>

      <a href="#assistant" className="ai-button">
        <Sparkles size={17} />
        Explore AI recommendations
        <ArrowUpRight size={16} />
      </a>
    </section>
  );
}

// -------------------- DAILY PLANNER --------------------

function DailyPlanner({
  forecast,
  loading,
  error,
  currentAirQuality,
  currentLoading,
  onRetryForecast
}: {
  forecast: ForecastItem[];
  loading: boolean;
  error: string;
  currentAirQuality: AirQualityResponse | null;
  currentLoading: boolean;
  onRetryForecast: () => void;
}) {
  const lowestForecast = lowestForecastEstimate(forecast);

  return (
    <section className="section-block panel" id="planner-details">
      <div className="section-heading">
        <div>
          <h3>
            <CalendarDays size={19} /> Daily Activity Planner
          </h3>
          <p>Sample routine ideas, alongside available forecast context</p>
        </div>

        <span className="ai-tag">SAMPLE ROUTINE</span>
      </div>

      <div className="routine-grid">
        <div className="routine-card">
          <Sun size={22} />
          <span>Morning</span>
          <strong>Check local AQI</strong>
          <p>Review current air quality before outdoor activities.</p>
        </div>

        <div className="routine-card">
          <Cloud size={22} />
          <span>Afternoon</span>
          <strong>Choose indoor options</strong>
          <p>Consider an indoor alternative when conditions are less suitable for outdoor plans.</p>
        </div>

        <div className="routine-card">
          <Clock size={22} />
          <span>Evening</span>
          <strong>Review your routine</strong>
          <p>Check air quality again before planning tomorrow.</p>
        </div>
      </div>

      <div className="planner-forecast-reference" aria-live="polite">
        <strong>Available air-quality context</strong>
        {currentLoading ? (
          <p>Loading current air-quality estimate…</p>
        ) : currentAirQuality ? (
          <p>
            Current Chennai estimate: AQI{" "}
            {currentAirQuality.aqi_estimate.aqi ??
              currentAirQuality.aqi_estimate.aqi_display}
            {currentAirQuality.aqi_estimate.category
              ? ` · ${currentAirQuality.aqi_estimate.category}`
              : ""}
            .
          </p>
        ) : (
          <p>Current AQI is unavailable; no value is inferred.</p>
        )}
        {loading ? (
          <p>Loading available forecast estimates…</p>
        ) : error ? (
          <div className="planner-error" role="alert">
            <p>
              The forecast is unavailable. The routine ideas above are static
              examples.
            </p>
            <button
              type="button"
              className="secondary-button"
              onClick={onRetryForecast}
              disabled={loading}
            >
              <RefreshCw size={15} aria-hidden="true" /> Retry forecast
            </button>
          </div>
        ) : lowestForecast ? (
          <>
            <p>
              Lowest AQI estimate in the returned forecast:{" "}
              <strong>
                {lowestForecast.aqi_estimate.aqi ??
                  lowestForecast.aqi_estimate.aqi_display}
              </strong>{" "}
              at {formatForecastTime(lowestForecast.timestamp)}
              {lowestForecast.aqi_estimate.category
                ? ` · ${lowestForecast.aqi_estimate.category}`
                : ""}
              .
            </p>
            <p>
              This is a CAMS model estimate, not a guarantee of conditions or
              exposure. Check current data and official local advisories.
            </p>
          </>
        ) : (
          <p>No valid AQI estimates were returned in the forecast.</p>
        )}
      </div>

      <a href="#assistant" className="planner-ai-link">
        <Sparkles size={17} aria-hidden="true" />
        Open the AI Companion for planning help
        <ArrowUpRight size={16} aria-hidden="true" />
      </a>
    </section>
  );
}

// -------------------- QUICK TIPS --------------------

function QuickTips() {
  return (
    <section className="quick-tips" id="indoor">
      <div className="tips-heading">
        <div>
          <h3>Small Changes, Cleaner Air</h3>
          <p>Simple habits to help improve your indoor environment</p>
        </div>
        <ShieldCheck size={25} />
      </div>

      <div className="tips-grid">
        <div className="tip-item">
          <div className="tip-icon">
            <Home size={21} />
          </div>
          <strong>Reduce indoor smoke</strong>
          <p>Use kitchen exhaust ventilation while cooking.</p>
        </div>

        <div className="tip-item">
          <div className="tip-icon">
            <Wind size={21} />
          </div>
          <strong>Filter your air</strong>
          <p>Consider a suitable HEPA air purifier.</p>
        </div>

        <div className="tip-item">
          <div className="tip-icon">
            <Activity size={21} />
          </div>
          <strong>Check air quality</strong>
          <p>Review local pollution levels before opening windows.</p>
        </div>
      </div>
    </section>
  );
}

// -------------------- FAMILY PROFILES --------------------

function FamilyProfiles() {
  const [profileState, setProfileState] = useState(loadFamilyProfiles);
  const { members } = profileState;
  const [editingMemberId, setEditingMemberId] = useState<number | null>(null);
  const [newGroup, setNewGroup] =
    useState<FamilyMember["group"]>("Adult");
  const [newActivity, setNewActivity] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!profileState.storageAvailable) return;

    try {
      window.localStorage.setItem(
        FAMILY_PROFILE_STORAGE_KEY,
        JSON.stringify(profileState.members)
      );
      if (profileState.warning) {
        setProfileState((current) =>
          current.warning ? { ...current, warning: "" } : current
        );
      }
    } catch {
      setProfileState((current) => ({
        ...current,
        storageAvailable: false,
        warning:
          "Local browser storage is unavailable. Profile edits will last only until you leave this page."
      }));
    }
  }, [profileState]);

  function updateMembers(update: (current: FamilyMember[]) => FamilyMember[]) {
    setProfileState((current) => ({
      ...current,
      members: update(current.members)
    }));
  }

  function resetForm() {
    setEditingMemberId(null);
    setNewGroup("Adult");
    setNewActivity("");
  }

  function editMember(member: FamilyMember) {
    setEditingMemberId(member.id);
    setNewGroup(member.group);
    setNewActivity(member.activity);
    setMessage(`Editing ${member.group.toLowerCase()} profile.`);
  }

  function deleteMember(member: FamilyMember) {
    updateMembers((current) =>
      current.filter((item) => item.id !== member.id)
    );
    if (editingMemberId === member.id) resetForm();
    setMessage(`${member.group} profile removed from this browser.`);
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    if (newActivity.trim().length > 120) {
      setMessage("Keep the routine under 120 characters.");
      return;
    }

    const activity = newActivity.trim() || "Daily activities";

    if (editingMemberId === null) {
      updateMembers((current) => [
        ...current,
        {
          id: Date.now(),
          group: newGroup,
          activity
        }
      ]);
      setMessage("Profile added.");
    } else {
      updateMembers((current) =>
        current.map((member) =>
          member.id === editingMemberId
            ? { ...member, group: newGroup, activity }
            : member
        )
      );
      setMessage("Profile updated.");
    }
    resetForm();
  }

  return (
    <section className="section-block" id="family">
      <div className="section-heading">
        <div>
          <h3>
            <Users size={19} /> Family Profiles
          </h3>
          <p>Optional household profiles for local planning</p>
        </div>

        <span className="ai-tag">SAVED ON THIS DEVICE</span>
      </div>

      {members.length > 0 ? (
        <div className="family-grid">
          {members.map((member, index) => (
            <article className="family-card" key={member.id}>
              <div className="family-avatar">
                <Heart size={20} aria-hidden="true" />
              </div>
              <div className="family-card-content">
                <strong>{member.group} profile</strong>
                <span>Age group: {member.group}</span>
                <p>{member.activity}</p>
              </div>
              <div className="family-card-actions">
                <button
                  type="button"
                  onClick={() => editMember(member)}
                  aria-label={`Edit family profile ${index + 1}`}
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => deleteMember(member)}
                  aria-label={`Delete family profile ${index + 1}`}
                >
                  Delete
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <p className="family-empty" role="status">
          No family profiles yet. Add one below, or continue without profiles.
        </p>
      )}

      <form className="add-member-form" onSubmit={handleSubmit}>
        <label className="family-field">
          Age group
          <select
            value={newGroup}
            onChange={(e) => {
              const value = e.target.value;
              if (value === "Adult" || value === "Child" || value === "Senior") {
                setNewGroup(value);
              }
            }}
            aria-label="Select age group"
          >
            <option value="Adult">Adult</option>
            <option value="Child">Child</option>
            <option value="Senior">Senior</option>
          </select>
        </label>

        <label className="family-field">
          Typical routine (optional)
          <input
            value={newActivity}
            onChange={(e) => setNewActivity(e.target.value)}
            placeholder="e.g. school, work, outdoor activities"
            aria-label="Typical routine, optional"
            maxLength={120}
          />
        </label>

        <div className="family-form-actions">
          <button className="primary-button" type="submit">
            {editingMemberId === null ? (
              <>
                <Plus size={17} aria-hidden="true" /> Add profile
              </>
            ) : (
              "Save profile"
            )}
          </button>
          {editingMemberId !== null && (
            <button
              className="secondary-button"
              type="button"
              onClick={() => {
                resetForm();
                setMessage("Edit cancelled.");
              }}
            >
              Cancel
            </button>
          )}
        </div>
      </form>

      {message && (
        <p className="form-message" role="status" aria-live="polite">
          {message}
        </p>
      )}
      {profileState.warning && (
        <p className="family-storage-warning" role="status">
          {profileState.warning}
        </p>
      )}

      <p className="chart-note">
        Profiles are stored only in this browser's local storage on this
        device. Names and these free-text routines are not sent to the backend;
        use broad routine details and avoid sensitive or medical information.
      </p>
    </section>
  );
}

// -------------------- INDOOR AIR --------------------

function IndoorAir() {
  const tips = [
    {
      icon: Home,
      title: "Reduce indoor smoke",
      description:
        "Use a kitchen exhaust fan while cooking and avoid indoor smoking."
    },
    {
      icon: Wind,
      title: "Improve filtration",
      description:
        "If you use an air cleaner, match it to the room and follow its filter-maintenance guidance; filtration does not address every pollutant."
    },
    {
      icon: Droplets,
      title: "Control dust",
      description:
        "Damp-dust surfaces and clean regularly to reduce resuspended household dust."
    },
    {
      icon: Cloud,
      title: "Ventilate thoughtfully",
      description:
        "Check current outdoor AQI before opening windows; ventilate when outdoor conditions are better and practical."
    }
  ];

  return (
    <section className="section-block" id="indoor-details">
      <div className="section-heading">
        <div>
          <h3>
            <Home size={19} /> Indoor Air Optimization
          </h3>
          <p>Practical ways to support a cleaner indoor environment</p>
        </div>

        <span className="ai-tag">HOME GUIDE</span>
      </div>

      <div className="indoor-grid">
        {tips.map((tip) => {
          const Icon = tip.icon;

          return (
            <div className="indoor-card" key={tip.title}>
              <div className="tip-icon">
                <Icon size={22} />
              </div>
              <h4>{tip.title}</h4>
              <p>{tip.description}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
}

// -------------------- ROUTE PLANNER --------------------

function RoutePlanner({
  airQuality,
  forecast,
  forecastLoading,
  forecastError
}: {
  airQuality: AirQualityResponse | null;
  forecast: ForecastItem[];
  forecastLoading: boolean;
  forecastError: string;
}) {
  const [start, setStart] = useState("Chennai");
  const [destination, setDestination] = useState("");
  const [message, setMessage] = useState("");
  const lowestForecast = lowestForecastEstimate(forecast);
  const currentEstimate = airQuality?.aqi_estimate;
  const elevatedCategories = ["poor", "very poor", "severe"];
  const includesElevatedEstimate = [
    currentEstimate?.category,
    ...forecast.map((item) => item.aqi_estimate.category)
  ].some(
    (category) =>
      category !== null &&
      category !== undefined &&
      elevatedCategories.includes(category.toLowerCase())
  );

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    if (!start.trim() || !destination.trim()) {
      setMessage(
        "Please enter both your starting point and destination."
      );
      return;
    }

    setMessage(
      `Planning preview for ${start.trim()} to ${destination.trim()}: no route, distance, travel time, or route-specific pollution comparison is available.`
    );
  }

  return (
    <section className="section-block panel" id="routes">
      <div className="section-heading">
        <div>
          <h3>
            <Map size={19} /> Low-Exposure Route Planner
          </h3>
          <p>Use general Chennai AQI context when considering flexible plans</p>
        </div>

        <span className="ai-tag">PLANNING PREVIEW</span>
      </div>

      <div className="route-intro">
        <div className="route-icon">
          <Navigation size={25} />
        </div>
        <div>
          <strong>Plan a more informed journey</strong>
          <p>Use broad area names; no routing service is connected.</p>
        </div>
      </div>

      <div className="route-data-reference" aria-live="polite">
        <strong>Chennai air-quality context (not route-specific)</strong>
        {currentEstimate ? (
          <p>
            Current estimate: AQI{" "}
            {currentEstimate.aqi ?? currentEstimate.aqi_display}
            {currentEstimate.category
              ? ` · ${currentEstimate.category}`
              : ""}
            {airQuality?.source ? ` · ${airQuality.source}` : ""}
          </p>
        ) : (
          <p>Current AQI data is not available; no value is inferred.</p>
        )}
        {forecastLoading ? (
          <p>Loading forecast estimates…</p>
        ) : forecastError ? (
          <p>Forecast data is unavailable.</p>
        ) : lowestForecast ? (
          <p>
            Lowest returned forecast estimate: AQI{" "}
            {lowestForecast.aqi_estimate.aqi ??
              lowestForecast.aqi_estimate.aqi_display}{" "}
            at {formatForecastTime(lowestForecast.timestamp)}
            {lowestForecast.aqi_estimate.category
              ? ` · ${lowestForecast.aqi_estimate.category}`
              : ""}
            .
          </p>
        ) : (
          <p>No valid forecast estimates are available.</p>
        )}
        <p>
          {includesElevatedEstimate
            ? "Some returned estimates are categorized Poor, Very Poor, or Severe. For flexible plans, consider public/shared transport or an indoor alternative when practical; follow official local advisories."
            : "When timing is flexible, compare the returned forecast windows and consider a lower-estimate period. Forecast values are uncertain and are not a route-specific exposure or safety assessment."}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="route-form">
        <label>
          Starting area
          <input
            value={start}
            onChange={(e) => setStart(e.target.value)}
            placeholder="Neighborhood or broad area"
            maxLength={80}
          />
        </label>

        <label>
          Destination area
          <input
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
            placeholder="Neighborhood or broad area"
            maxLength={80}
          />
        </label>

        <button type="submit" className="primary-button">
          <MapPin size={17} /> Review planning context
        </button>
      </form>

      {message && (
        <div className="route-message" role="status" aria-live="polite">
          <CheckCircle2 size={19} />
          <p>{message}</p>
        </div>
      )}

      <p className="chart-note">
        Starting and destination areas stay in this page and are not sent to
        the AQI service. The AQI displayed is for Chennai's default coordinates,
        not the entered areas.
      </p>
    </section>
  );
}

// -------------------- DAILY CLEAN-AIR CHALLENGE --------------------

const CLEAN_AIR_CHALLENGES = [
  {
    id: "vehicle-trip",
    title: "Skip an unnecessary vehicle trip",
    description:
      "Combine errands or choose a remote option when it suits your plans."
  },
  {
    id: "shared-travel",
    title: "Consider shared travel",
    description:
      "Try public transport or carpooling when it is practical for the trip."
  },
  {
    id: "suitable-walk",
    title: "Choose active travel when suitable",
    description:
      "Walk for a short journey only when local air quality and the route make it suitable."
  },
  {
    id: "indoor-source",
    title: "Reduce an indoor pollution source",
    description:
      "Use kitchen exhaust ventilation while cooking and avoid indoor smoking."
  }
];

function getCompletedDayStreak(completedByDate: Record<string, string[]>) {
  let streak = 0;
  const date = new Date();
  while (completedByDate[getLocalDateKey(date)]?.length) {
    streak += 1;
    date.setDate(date.getDate() - 1);
  }
  return streak;
}

function CleanAirChallenge() {
  const [state, setState] = useState(loadCleanAirChallengeState);
  const today = getLocalDateKey();
  const completed = state.completed_by_date[today] ?? [];
  const streak = getCompletedDayStreak(state.completed_by_date);

  useEffect(() => {
    if (!state.storage_available) return;
    try {
      window.localStorage.setItem(
        CLEAN_AIR_CHALLENGE_STORAGE_KEY,
        JSON.stringify(state.completed_by_date)
      );
    } catch {
      setState((current) => ({
        ...current,
        storage_available: false,
        warning: "Progress could not be saved in this browser."
      }));
    }
  }, [state.completed_by_date, state.storage_available]);

  function toggleChallenge(id: string) {
    setState((current) => {
      const todaysChallenges = current.completed_by_date[today] ?? [];
      const next = todaysChallenges.includes(id)
        ? todaysChallenges.filter((completedId) => completedId !== id)
        : [...todaysChallenges, id];
      return {
        ...current,
        completed_by_date: {
          ...current.completed_by_date,
          [today]: next
        }
      };
    });
  }

  return (
    <section className="section-block panel clean-air-challenge" id="clean-air-challenge">
      <div className="section-heading">
        <div>
          <h3>
            <Trophy size={19} /> Clean-Air Challenge
          </h3>
          <p>Small, practical actions—with progress saved on this device</p>
        </div>
        <span className="ai-tag">DAILY ACTIONS</span>
      </div>

      <div className="challenge-progress">
        <div>
          <strong>Today's progress</strong>
          <span>
            {completed.length} of {CLEAN_AIR_CHALLENGES.length} actions completed
          </span>
        </div>
        <div
          className="challenge-progress-track"
          role="progressbar"
          aria-label="Today's clean-air challenge progress"
          aria-valuemin={0}
          aria-valuemax={CLEAN_AIR_CHALLENGES.length}
          aria-valuenow={completed.length}
        >
          <span
            style={{
              width: `${(completed.length / CLEAN_AIR_CHALLENGES.length) * 100}%`
            }}
          />
        </div>
      </div>

      <div className="challenge-grid">
        {CLEAN_AIR_CHALLENGES.map((challenge) => {
          const isComplete = completed.includes(challenge.id);
          return (
            <article
              className={`challenge-card ${isComplete ? "is-complete" : ""}`}
              key={challenge.id}
            >
              <div className="challenge-card-icon">
                {isComplete ? (
                  <CheckCircle2 size={20} aria-hidden="true" />
                ) : (
                  <Leaf size={20} aria-hidden="true" />
                )}
              </div>
              <h4>{challenge.title}</h4>
              <p>{challenge.description}</p>
              <button
                type="button"
                className="secondary-button"
                aria-pressed={isComplete}
                onClick={() => toggleChallenge(challenge.id)}
              >
                {isComplete ? "Completed today" : "Mark complete"}
              </button>
            </article>
          );
        })}
      </div>

      <div className="challenge-badges" aria-live="polite">
        <span className={completed.length ? "earned" : ""}>
          <Trophy size={15} aria-hidden="true" />
          {completed.length ? "Today's first step" : "Complete an action to earn your first badge"}
        </span>
        <span className={streak >= 3 ? "earned" : ""}>
          <Trophy size={15} aria-hidden="true" />
          {streak >= 3 ? "Three-day practice streak" : `Current consecutive-day streak: ${streak}`}
        </span>
      </div>

      {state.warning && (
        <p className="challenge-storage-warning" role="status">
          {state.warning}
        </p>
      )}
      <p className="chart-note">
        Challenges are suggestions, not measured pollution or carbon savings.
        Walking is conditional on suitable local conditions and route safety.
        Progress is stored locally in this browser.
      </p>
    </section>
  );
}

// -------------------- SETTINGS --------------------

function SettingsSection() {
  return (
    <section className="section-block panel" id="settings">
      <div className="section-heading">
        <div>
          <h3>
            <Settings size={19} /> Settings
          </h3>
          <p>Application information and preferences</p>
        </div>
      </div>

      <div className="settings-content">
        <p>
          <CheckCircle2 size={17} /> BreatheBetter AI frontend is active.
        </p>
        <p>
          <CheckCircle2 size={17} /> Live model-based air-quality data is enabled.
        </p>
        <p>
          <Clock size={17} /> Historical trends and other integrations are planned.
        </p>
      </div>
    </section>
  );
}

// -------------------- MAIN APP --------------------

function App() {
  const [airQuality, setAirQuality] =
    useState<AirQualityResponse | null>(null);

  const [airQualityLoading, setAirQualityLoading] =
    useState(true);

  const [airQualityError, setAirQualityError] =
    useState("");

  const [refreshKey, setRefreshKey] = useState(0);
  const [forecastRefreshKey, setForecastRefreshKey] = useState(0);

  const [forecast, setForecast] =
    useState<ForecastItem[]>([]);

  const [forecastLoading, setForecastLoading] =
    useState(true);

  const [forecastError, setForecastError] =
    useState("");

  // -------------------- CURRENT AQI FETCH --------------------

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    const timeoutId = window.setTimeout(() => {
      controller.abort();
    }, 15000);

    async function fetchAirQuality() {
      setAirQualityLoading(true);
      setAirQualityError("");
      setAirQuality(null);

      try {
        const response = await fetch(AIR_QUALITY_API_URL, {
          signal: controller.signal
        });

        if (!response.ok) {
          throw new Error(
            `Air-quality API returned HTTP ${response.status}`
          );
        }

        const result =
          (await response.json()) as AirQualityResponse;

        if (!result.aqi_estimate || !result.current_pollutants) {
          throw new Error(
            "The API returned an unexpected response."
          );
        }

        if (active) {
          setAirQuality(result);
          setAirQualityError("");
        }
      } catch (error) {
        if (!active) return;

        if (controller.signal.aborted) {
          setAirQualityError(
            "Air-quality request timed out. Please try refreshing."
          );
        } else {
          setAirQualityError(
            error instanceof TypeError
              ? "Could not reach the air-quality service. Check your connection and try again."
              : error instanceof Error
                ? error.message
                : "Unable to fetch air-quality data. Please try again."
          );
        }
      } finally {
        window.clearTimeout(timeoutId);

        if (active) {
          setAirQualityLoading(false);
        }
      }
    }

    fetchAirQuality();

    return () => {
      active = false;
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [refreshKey]);

  // -------------------- 24-HOUR FORECAST FETCH --------------------

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    const timeoutId = window.setTimeout(() => {
      controller.abort();
    }, 15000);

    async function fetchForecast() {
      setForecastLoading(true);
      setForecastError("");
      setForecast([]);

      try {
        const response = await fetch(
          AIR_QUALITY_FORECAST_API_URL,
          {
            signal: controller.signal
          }
        );

        if (!response.ok) {
          throw new Error(
            `Forecast API returned HTTP ${response.status}`
          );
        }

        const result =
          (await response.json()) as AirQualityForecastResponse;

        if (!Array.isArray(result.forecast)) {
          throw new Error(
            "The forecast API returned an unexpected response."
          );
        }

        if (active) {
          setForecast(result.forecast);
          setForecastError("");
        }
      } catch (error) {
        if (!active) return;

        if (controller.signal.aborted) {
          setForecastError(
            "Forecast request timed out. Please reload the dashboard."
          );
        } else {
          setForecastError(
            error instanceof TypeError
              ? "Could not reach the forecast service. Check your connection and try again."
              : error instanceof Error
                ? error.message
                : "Unable to fetch the air-quality forecast."
          );
        }
      } finally {
        window.clearTimeout(timeoutId);

        if (active) {
          setForecastLoading(false);
        }
      }
    }

    fetchForecast();

    return () => {
      active = false;
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [forecastRefreshKey]);

  // -------------------- DASHBOARD --------------------

  return (
    <div className="app-layout">
      <Sidebar />

      <main className="main-content">
        <Header airQuality={airQuality} />

        <div className="dashboard-container">
          <div className="welcome-section">
            <div>
              <span className="eyebrow">
                YOUR PERSONAL AIR COMPANION
              </span>
              <h1>
                Breathe better, live better. <span>🌿</span>
              </h1>
              <p>
                Understand your environment. Make healthier everyday choices.
              </p>
            </div>

            <div className="weather-pill">
              <Sun size={19} />
              <div>
                <strong>Weather</strong>
                <span>Live weather connection coming soon</span>
              </div>
            </div>
          </div>

          <AQICard
            data={airQuality}
            loading={airQualityLoading}
            error={airQualityError}
            onRefresh={() =>
              setRefreshKey((current) => current + 1)
            }
          />

          <PollutantSection
            data={airQuality}
            loading={airQualityLoading}
          />

          <div className="insights-grid">
            <DeferredTrendChart
              forecast={forecast}
              loading={forecastLoading}
              error={forecastError}
              onRetry={() =>
                setForecastRefreshKey((current) => current + 1)
              }
            />

            <Recommendations />
          </div>

          <DailyPlanner
            forecast={forecast}
            loading={forecastLoading}
            error={forecastError}
            currentAirQuality={airQuality}
            currentLoading={airQualityLoading}
            onRetryForecast={() =>
              setForecastRefreshKey((current) => current + 1)
            }
          />

          <CleanAirChallenge />

          <FamilyProfiles />

          <QuickTips />

          <IndoorAir />

          <RoutePlanner
            airQuality={airQuality}
            forecast={forecast}
            forecastLoading={forecastLoading}
            forecastError={forecastError}
          />

          <DeferredAIAssistant />

          <SettingsSection />

          <footer className="footer">
            <span>© 2026 BreatheBetter AI</span>
            <span>
              Built for healthier urban living <Wind size={14} />
            </span>
          </footer>
        </div>
      </main>
    </div>
  );
}

export default App;
