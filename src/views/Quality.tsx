import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import ChartCard from "../components/ChartCard";
import { api } from "../lib/api";
import { useApi } from "../lib/useApi";

const axis = { fontSize: 12, fill: "#5A7682" };

export default function Quality() {
  const { data, loading, error } = useApi(api.quality);
  const err = error ? "Failed to load" : null;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <ChartCard
        title="Top Denial Reasons"
        subtitle="Denied claim lines by reason"
        className="lg:col-span-2"
        loading={loading}
        error={err}
      >
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={data?.denialReasons} layout="vertical">
            <CartesianGrid strokeDasharray="3 3" stroke="#EEEDE9" />
            <XAxis
              type="number"
              tick={axis}
              tickFormatter={(v) => `${(v / 1_000_000).toFixed(1)}M`}
            />
            <YAxis type="category" dataKey="measure" tick={axis} width={170} />
            <Tooltip formatter={(v: number) => v.toLocaleString() + " lines"} />
            <Bar dataKey="n" fill="#FF3621" radius={[0, 4, 4, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard
        title="Claim Denial Rate"
        subtitle="Denied share of claim lines, monthly"
        loading={loading}
        error={err}
      >
        <ResponsiveContainer width="100%" height={300}>
          <LineChart data={data?.denialTrend}>
            <CartesianGrid strokeDasharray="3 3" stroke="#EEEDE9" />
            <XAxis dataKey="month" tick={axis} />
            <YAxis tick={axis} tickFormatter={(v) => `${v}%`} />
            <Tooltip formatter={(v: number) => `${v}%`} />
            <Line
              type="monotone"
              dataKey="denialRate"
              name="Denial %"
              stroke="#F2A93B"
              strokeWidth={2.5}
              dot={{ r: 3 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard
        title="Avg Length of Stay"
        subtitle="Inpatient bed days per admission"
        loading={loading}
        error={err}
      >
        <ResponsiveContainer width="100%" height={300}>
          <LineChart data={data?.alosTrend}>
            <CartesianGrid strokeDasharray="3 3" stroke="#EEEDE9" />
            <XAxis dataKey="month" tick={axis} />
            <YAxis tick={axis} domain={[0, "auto"]} tickFormatter={(v) => `${v}d`} />
            <Tooltip formatter={(v: number) => `${v} days`} />
            <Line
              type="monotone"
              dataKey="alos"
              name="ALOS"
              stroke="#1CA876"
              strokeWidth={2.5}
              dot={{ r: 3 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </ChartCard>
    </div>
  );
}
