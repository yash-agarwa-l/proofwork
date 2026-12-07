"use client";

import { useState } from "react";
import { Button, Field, Input, Notice, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { Sector, Stage, type Goals } from "@/lib/contracts";
import { SECTOR_LABEL, STAGE_LABEL } from "@/lib/labels";

const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

function Checks<T extends string>({ legend, options, labels, value, onChange }: { legend: string; options: readonly T[]; labels: Record<T, string>; value: T[]; onChange: (v: T[]) => void }) {
  return (
    <fieldset className="grid gap-2">
      <legend className="text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {options.map((o) => (
          <label key={o} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={value.includes(o)} onChange={(e) => onChange(e.target.checked ? [...value, o] : value.filter((x) => x !== o))} className="size-4" />
            {labels[o]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function GoalsForm({ initial, onSaved }: { initial: Goals; onSaved?: () => void }) {
  const [roles, setRoles] = useState(initial.roles.join(", "));
  const [cities, setCities] = useState(initial.cities.join(", "));
  const [stages, setStages] = useState(initial.stages);
  const [domains, setDomains] = useState(initial.domains);
  const [remoteOk, setRemoteOk] = useState(initial.remoteOk);
  const [stipend, setStipend] = useState(initial.stipendFloorInr?.toString() ?? "");
  const [learn, setLearn] = useState(initial.wantToLearn);
  const [state, setState] = useState<{ kind: "idle" | "saving" | "saved" | "error"; message?: string }>({ kind: "idle" });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setState({ kind: "saving" });
    const floor = stipend.trim() === "" ? undefined : Number(stipend);
    if (floor !== undefined && (!Number.isInteger(floor) || floor < 0)) return setState({ kind: "error", message: "Enter the stipend as a whole number of rupees, or leave it empty." });
    try {
      await api("/api/profile/goals", { method: "PUT", body: { roles: list(roles), stages, cities: list(cities), remoteOk, stipendFloorInr: floor, domains, wantToLearn: learn } });
      setState({ kind: "saved" });
      onSaved?.();
    } catch (err) { setState({ kind: "error", message: (err as Error).message }); }
  }

  return (
    <form onSubmit={save} className="grid gap-5 sm:max-w-xl">
      <Field id="roles" label="Roles you want" help="Separate with commas. For example: backend intern, SDE 1."><Input id="roles" value={roles} onChange={(e) => setRoles(e.target.value)} /></Field>
      <Checks legend="Startup stage (none means any)" options={Stage.options} labels={STAGE_LABEL} value={stages} onChange={setStages} />
      <Checks legend="Areas you like (none means any)" options={Sector.options} labels={SECTOR_LABEL} value={domains} onChange={setDomains} />
      <Field id="cities" label="Cities" help="Separate with commas. Empty means any city."><Input id="cities" value={cities} onChange={(e) => setCities(e.target.value)} /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={remoteOk} onChange={(e) => setRemoteOk(e.target.checked)} className="size-4" /> Remote is fine</label>
      <Field id="stipend" label="Lowest stipend per month, in rupees" help="Optional."><Input id="stipend" inputMode="numeric" value={stipend} onChange={(e) => setStipend(e.target.value)} /></Field>
      <Field id="learn" label="What do you want to learn?"><Textarea id="learn" value={learn} onChange={(e) => setLearn(e.target.value)} maxLength={500} /></Field>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={state.kind === "saving"}>{state.kind === "saving" ? "Saving" : "Save goals"}</Button>
        {state.kind === "saved" && <span role="status" className="text-sm text-verified">Saved</span>}
      </div>
      {state.kind === "error" && <Notice tone="flag">{state.message}</Notice>}
    </form>
  );
}
