import { useState } from "react";

// Medical Loss Ratio card. The dataset has no premium, so the premium PMPM is
// an assumption set via a slider ($400–$800). Per the requested definition:
//   MLR% = (Premium − Costs) / Premium × 100
// where Costs is the actual medical cost PMPM from the claims data.
export default function MlrCard({
  costPmpm,
  loading = false,
}: {
  costPmpm: number;
  loading?: boolean;
}) {
  const [premium, setPremium] = useState(550);

  const mlr = ((premium - costPmpm) / premium) * 100; // requested formula
  const costShare = (costPmpm / premium) * 100; // share of premium spent on care
  const costWidth = Math.min(100, Math.max(0, costShare));
  const marginWidth = Math.max(0, 100 - costShare);
  const positive = mlr >= 0;

  return (
    <div className="card flex flex-col lg:col-span-2">
      <div className="mb-4 flex items-start justify-between">
        <div>
          <h3 className="text-base font-semibold text-navy-900">
            Medical Loss Ratio
          </h3>
          <p className="text-sm text-slate">
            (Premium − Costs) ÷ Premium · premium is an assumption (not in source
            data)
          </p>
        </div>
        <div className="text-right">
          <div
            className={`text-3xl font-bold tracking-tight ${
              positive ? "text-green" : "text-lava-700"
            }`}
          >
            {loading ? "—" : `${mlr.toFixed(1)}%`}
          </div>
          <div className="text-xs text-slate">MLR</div>
        </div>
      </div>

      {/* Stacked bar: premium split into medical costs vs. margin */}
      <div className="flex h-6 w-full overflow-hidden rounded-md bg-oat-medium">
        <div
          className="flex items-center justify-center bg-lava text-[11px] font-semibold text-white transition-all"
          style={{ width: `${costWidth}%` }}
          title="Medical costs"
        >
          {costWidth > 14 ? `Costs ${costShare.toFixed(0)}%` : ""}
        </div>
        <div
          className="flex items-center justify-center bg-green text-[11px] font-semibold text-white transition-all"
          style={{ width: `${marginWidth}%` }}
          title="Margin"
        >
          {marginWidth > 14 ? `Margin ${(100 - costShare).toFixed(0)}%` : ""}
        </div>
      </div>

      <div className="mt-2 flex justify-between text-xs text-slate">
        <span>
          Medical costs:{" "}
          <span className="font-mono text-navy-900">${costPmpm.toFixed(0)}</span>{" "}
          PMPM
        </span>
        <span>
          Premium:{" "}
          <span className="font-mono text-navy-900">${premium}</span> PMPM
        </span>
      </div>

      {/* Premium assumption slider */}
      <div className="mt-5">
        <div className="mb-1 flex items-center justify-between text-xs font-medium text-slate">
          <span>Assumed premium PMPM</span>
          <span className="font-mono text-navy-900">${premium}</span>
        </div>
        <input
          type="range"
          min={400}
          max={800}
          step={5}
          value={premium}
          onChange={(e) => setPremium(Number(e.target.value))}
          className="w-full accent-lava"
        />
        <div className="flex justify-between text-[11px] text-slate">
          <span>$400</span>
          <span>$800</span>
        </div>
      </div>
    </div>
  );
}
