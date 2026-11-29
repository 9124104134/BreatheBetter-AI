import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer
} from "recharts";

type ForecastChartItem = {
  timestamp: string;
  aqi_estimate: {
    aqi: number | null;
    category: string | null;
    dominant_pollutant: string | null;
  };
};

export default function TrendChart({
  forecast,
  formatForecastTime,
  loading,
  error,
  onRetry
}: {
  forecast: ForecastChartItem[];
  formatForecastTime: (timestamp: string) => string;
  loading: boolean;
  error: string;
  onRetry: () => void;
}) {
  const chartData = forecast
    .filter((item) => item.aqi_estimate.aqi !== null)
    .map((item) => ({
      time: formatForecastTime(item.timestamp),
      aqi: item.aqi_estimate.aqi as number,
      category: item.aqi_estimate.category ?? "Unavailable",
      dominant: item.aqi_estimate.dominant_pollutant ?? "Unavailable"
    }));

  const validValues = chartData.map((item) => item.aqi);

  const minimumAQI =
    validValues.length > 0
      ? Math.max(0, Math.floor(Math.min(...validValues) - 10))
      : 0;

  const maximumAQI =
    validValues.length > 0
      ? Math.ceil(Math.max(...validValues) + 10)
      : 100;

  return (
    <section className="panel trend-panel" id="trends">
      <div className="section-heading">
        <div>
          <h3>24-Hour Air Quality Forecast</h3>
          <p>Expected AQI changes throughout the next 24 hours</p>
        </div>

        <span className="chart-period">Next 24 Hours</span>
      </div>

      {loading ? (
        <div className="chart-area">
          <p>Loading air-quality forecast...</p>
        </div>
      ) : error ? (
        <div className="chart-area" role="alert">
          <p>{error}</p>
          <button
            type="button"
            className="secondary-button"
            onClick={onRetry}
            disabled={loading}
          >
            Retry forecast
          </button>
        </div>
      ) : chartData.length === 0 ? (
        <div className="chart-area">
          <p>No valid forecast data is currently available.</p>
        </div>
      ) : (
        <>
          <div className="chart-area">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData}>
                <defs>
                  <linearGradient
                    id="aqiGradient"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop
                      offset="0%"
                      stopColor="#269B79"
                      stopOpacity={0.25}
                    />
                    <stop
                      offset="95%"
                      stopColor="#269B79"
                      stopOpacity={0.01}
                    />
                  </linearGradient>
                </defs>

                <CartesianGrid
                  strokeDasharray="4 4"
                  vertical={false}
                  stroke="#E9EFEB"
                />

                <XAxis
                  dataKey="time"
                  axisLine={false}
                  tickLine={false}
                  interval="preserveStartEnd"
                  tick={{ fill: "#89958E", fontSize: 11 }}
                />

                <YAxis
                  domain={[minimumAQI, maximumAQI]}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#89958E", fontSize: 11 }}
                />

                <Tooltip
                  formatter={(value) => [
                    `${value} AQI`,
                    "Forecast AQI"
                  ]}
                  labelFormatter={(label) => `Time: ${label}`}
                />

                <Area
                  type="monotone"
                  dataKey="aqi"
                  stroke="#269B79"
                  strokeWidth={3}
                  fill="url(#aqiGradient)"
                  activeDot={{ r: 6 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className="forecast-summary">
            <div>
              <strong>{chartData[0].aqi}</strong>
              <span>First forecast AQI</span>
            </div>

            <div>
              <strong>{Math.min(...validValues)}</strong>
              <span>Lowest forecast AQI</span>
            </div>

            <div>
              <strong>{Math.max(...validValues)}</strong>
              <span>Highest forecast AQI</span>
            </div>
          </div>
        </>
      )}

      <p className="chart-note">
        Forecast source: Open-Meteo Air Quality API (CAMS).
        Model-based estimates, not official CPCB station forecasts.
        Each point represents a forecast averaging window.
      </p>
    </section>
  );
}
