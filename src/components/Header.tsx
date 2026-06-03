import { Calendar, Users } from "lucide-react";
import { api } from "../lib/api";
import { useApi } from "../lib/useApi";

export default function Header({ title }: { title: string }) {
  const { data: meta } = useApi(api.meta);

  return (
    <header className="flex items-center justify-between border-b border-oat-medium bg-white px-8 py-4">
      <div>
        <h1 className="text-xl font-bold text-navy-900">{title}</h1>
        <p className="text-sm text-slate">
          {meta ? `${meta.plan} · ${meta.segment}` : "Loading…"}
        </p>
      </div>

      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2 rounded-lg border border-oat-medium px-3 py-1.5 text-sm text-navy-800">
          <Users size={15} className="text-slate" />
          {meta ? `${meta.members.toLocaleString()} members` : "—"}
        </div>
        <div className="flex items-center gap-2 rounded-lg border border-oat-medium px-3 py-1.5 text-sm font-medium text-navy-800">
          <Calendar size={15} className="text-slate" />
          {meta?.asOf ?? "—"}
        </div>
      </div>
    </header>
  );
}
