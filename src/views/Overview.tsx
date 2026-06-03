import {
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import ChartCard from "../components/ChartCard";
import MlrCard from "../components/MlrCard";
import { api } from "../lib/api";
import { useApi } from "../lib/useApi";

const axis = { fontSize: 12, fill: "#5A7682" };

export default function Overview() {
  const { data, loading, error } = useApi(api.overview);
  const err = error ? "Failed to load" : null;

  // Average monthly total PMPM across the displayed window = medical cost PMPM.
  const trend = data?.pmpmTrend ?? [];
  const costPmpm = trend.length
    ? trend.reduce((s, d) => s + d.total, 0) / trend.length
    : 0;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <MlrCard costPmpm={costPmpm} loading={loading} />

      <ChartCard
        title="Total PMPM Trend"
        subtitle="All-in allowed cost per member per month"
        loading={loading}
        error={err}
        height={260}
      >
        <ResponsiveContainer width="100%" height={260}>
          <LineChart data={data?.pmpmTrend}>
            <CartesianGrid strokeDasharray="3 3" stroke="#EEEDE9" />
            <XAxis dataKey="month" tick={axis} />
            <YAxis tick={axis} tickFormatter={(v) => `$${v}`} />
            <Tooltip formatter={(v: number) => `$${v}`} />
            <Line
              type="monotone"
              dataKey="total"
              name="Total PMPM"
              stroke="#FF3621"
              strokeWidth={2.5}
              dot={{ r: 3 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard
        title="Cost Mix"
        subtitle="Share of allowed spend by setting"
        loading={loading}
        error={err}
        height={260}
      >
        <ResponsiveContainer width="100%" height={260}>
          <PieChart>
            <Pie
              data={data?.costMix}
              dataKey="value"
              nameKey="name"
              innerRadius={55}
              outerRadius={90}
              paddingAngle={2}
            >
              {(data?.costMix ?? []).map((d) => (
                <Cell key={d.name} fill={d.color} />
              ))}
            </Pie>
            <Tooltip formatter={(v: number) => `$${v} PMPM`} />
          </PieChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard
        title="Inpatient Admissions per 1,000"
        subtitle="Monthly inpatient claims per 1,000 members"
        loading={loading}
        error={err}
        height={260}
      >
        <ResponsiveContainer width="100%" height={260}>
          <LineChart data={data?.inpatientTrend}>
            <CartesianGrid strokeDasharray="3 3" stroke="#EEEDE9" />
            <XAxis dataKey="month" tick={axis} />
            <YAxis tick={axis} />
            <Tooltip />
            <Line
              type="monotone"
              dataKey="per1000"
              name="IP / 1,000"
              stroke="#0E7C86"
              strokeWidth={2.5}
              dot={{ r: 3 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard
        title="30-Day Readmission Rate"
        subtitle="Inpatient readmissions within 30 days"
        loading={loading}
        error={err}
        height={260}
      >
        <ResponsiveContainer width="100%" height={260}>
          <LineChart data={data?.readmitTrend}>
            <CartesianGrid strokeDasharray="3 3" stroke="#EEEDE9" />
            <XAxis dataKey="month" tick={axis} />
            <YAxis tick={axis} tickFormatter={(v) => `${v}%`} />
            <Tooltip formatter={(v: number) => `${v}%`} />
            <Line
              type="monotone"
              dataKey="rate"
              name="Readmit %"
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
