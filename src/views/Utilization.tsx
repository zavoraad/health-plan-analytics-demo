import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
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

export default function Utilization() {
  const { data, loading, error } = useApi(api.utilization);
  const err = error ? "Failed to load" : null;

  const byCategory = [...(data?.byCategory ?? [])].sort(
    (a, b) => b.claims - a.claims
  );

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <ChartCard
        title="Claims per 1,000 Members"
        subtitle="Monthly trend by care setting"
        className="lg:col-span-2"
        loading={loading}
        error={err}
      >
        <ResponsiveContainer width="100%" height={300}>
          <LineChart data={data?.trend}>
            <CartesianGrid strokeDasharray="3 3" stroke="#EEEDE9" />
            <XAxis dataKey="month" tick={axis} />
            <YAxis tick={axis} />
            <Tooltip />
            <Legend />
            <Line
              type="monotone"
              dataKey="professional"
              name="Professional"
              stroke="#0E7C86"
              strokeWidth={2}
            />
            <Line
              type="monotone"
              dataKey="outpatient"
              name="Outpatient"
              stroke="#F2A93B"
              strokeWidth={2}
            />
            <Line
              type="monotone"
              dataKey="inpatient"
              name="Inpatient"
              stroke="#FF3621"
              strokeWidth={2}
            />
          </LineChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard
        title="Top Clinical Categories by Volume"
        subtitle="Claims by primary diagnosis category (current period)"
        className="lg:col-span-2"
        loading={loading}
        error={err}
      >
        <ResponsiveContainer width="100%" height={320}>
          <BarChart data={byCategory} layout="vertical">
            <CartesianGrid strokeDasharray="3 3" stroke="#EEEDE9" />
            <XAxis
              type="number"
              tick={axis}
              tickFormatter={(v) => `${(v / 1_000_000).toFixed(1)}M`}
            />
            <YAxis type="category" dataKey="category" tick={axis} width={150} />
            <Tooltip formatter={(v: number) => v.toLocaleString() + " claims"} />
            <Bar dataKey="claims" fill="#0B2026" radius={[0, 4, 4, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>
    </div>
  );
}
