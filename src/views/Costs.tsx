import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import ChartCard from "../components/ChartCard";
import { api } from "../lib/api";
import { useApi } from "../lib/useApi";

const axis = { fontSize: 12, fill: "#5A7682" };
const money = (v: number) => `$${v}`;

export default function Costs() {
  const { data, loading, error } = useApi(api.costs);
  const err = error ? "Failed to load" : null;
  const maxPmpm = Math.max(1, ...(data?.drivers ?? []).map((d) => d.pmpm));

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
      <ChartCard
        title="PMPM Cost Trend"
        subtitle="Per member per month, stacked by setting"
        className="lg:col-span-2"
        loading={loading}
        error={err}
      >
        <ResponsiveContainer width="100%" height={300}>
          <AreaChart data={data?.trend}>
            <CartesianGrid strokeDasharray="3 3" stroke="#EEEDE9" />
            <XAxis dataKey="month" tick={axis} />
            <YAxis tick={axis} tickFormatter={money} />
            <Tooltip formatter={(v: number) => money(v)} />
            <Legend />
            <Area
              type="monotone"
              dataKey="inpatient"
              name="Inpatient"
              stackId="1"
              stroke="#FF3621"
              fill="#FF3621"
              fillOpacity={0.85}
            />
            <Area
              type="monotone"
              dataKey="outpatient"
              name="Outpatient"
              stackId="1"
              stroke="#0E7C86"
              fill="#0E7C86"
              fillOpacity={0.85}
            />
            <Area
              type="monotone"
              dataKey="professional"
              name="Professional"
              stackId="1"
              stroke="#F2A93B"
              fill="#F2A93B"
              fillOpacity={0.85}
            />
          </AreaChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard
        title="Cost Mix"
        subtitle="Share of PMPM (no pharmacy in source)"
        loading={loading}
        error={err}
      >
        <ResponsiveContainer width="100%" height={300}>
          <PieChart>
            <Pie
              data={data?.mix}
              dataKey="value"
              nameKey="name"
              innerRadius={60}
              outerRadius={95}
              paddingAngle={2}
            >
              {(data?.mix ?? []).map((d) => (
                <Cell key={d.name} fill={d.color} />
              ))}
            </Pie>
            <Tooltip formatter={(v: number) => money(v) + " PMPM"} />
            <Legend />
          </PieChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard
        title="Top Cost Drivers"
        subtitle="Highest-cost clinical categories by PMPM"
        className="lg:col-span-3"
        loading={loading}
        error={err}
        height={260}
      >
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-oat-medium text-left text-slate">
              <th className="py-2 font-medium">Condition</th>
              <th className="py-2 text-right font-medium">PMPM</th>
              <th className="py-2 text-right font-medium">% of Spend</th>
              <th className="py-2 pl-6 font-medium">Relative</th>
            </tr>
          </thead>
          <tbody>
            {(data?.drivers ?? []).map((d) => (
              <tr key={d.condition} className="border-b border-oat-light">
                <td className="py-2.5 font-medium text-navy-900">
                  {d.condition}
                </td>
                <td className="py-2.5 text-right font-mono">${d.pmpm}</td>
                <td className="py-2.5 text-right">{d.share}%</td>
                <td className="py-2.5 pl-6">
                  <div className="h-2 w-full rounded-full bg-oat-medium">
                    <div
                      className="h-2 rounded-full bg-lava"
                      style={{ width: `${(d.pmpm / maxPmpm) * 100}%` }}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ChartCard>
    </div>
  );
}
