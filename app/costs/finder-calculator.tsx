"use client";

import { useState } from "react";
import { Card, Field, Input } from "@/components/ui";
import { finderCost, formatInr, type FinderInputs } from "@/lib/costs";

const FIELDS: [keyof FinderInputs, string][] = [
  ["founders", "Founders"], ["candidatesPerFounder", "Addresses tried per founder"], ["secondsPerProbe", "Seconds per check"],
  ["parallelHosts", "Mail servers checked at once"], ["vpsInrPerMonth", "Server cost per month (₹)"],
];

export function FinderCalculator({ defaultVpsInr }: { defaultVpsInr: number }) {
  const [inputs, setInputs] = useState<FinderInputs>({ founders: 1000, candidatesPerFounder: 4, secondsPerProbe: 3, parallelHosts: 1, vpsInrPerMonth: defaultVpsInr });
  const cost = finderCost(inputs);
  return (
    <Card>
      <h3 className="font-semibold">Our own checker</h3>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {FIELDS.map(([name, label]) => (
          <Field key={name} id={name} label={label}>
            <Input id={name} type="number" min={0} value={inputs[name]} onChange={(e) => setInputs({ ...inputs, [name]: Math.max(0, Number(e.target.value)) })} />
          </Field>
        ))}
      </div>
      <p className="mt-5 border-t pt-4" aria-live="polite">
        <strong className="text-2xl">{formatInr(cost.per1000Inr)}</strong> per 1,000 founders
        <span className="block text-sm text-muted">{cost.probes.toLocaleString("en-IN")} checks in about {cost.hours.toFixed(1)} hours. A whole month of the server costs {formatInr(inputs.vpsInrPerMonth)}.</span>
      </p>
    </Card>
  );
}
