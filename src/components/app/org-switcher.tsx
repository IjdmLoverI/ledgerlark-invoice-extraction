"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { switchOrganizationAction } from "@/app/app/actions";
import { inputClass } from "@/components/ui/field";
import { cn } from "@/lib/cn";

export function OrgSwitcher({
  current,
  options,
}: {
  current: string;
  options: { id: string; name: string; role: string }[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  if (options.length < 2) {
    return (
      <p className="truncate px-1 text-sm font-semibold text-ink">{options.find((o) => o.id === current)?.name}</p>
    );
  }
  return (
    <div>
      <label htmlFor="org-switcher" className="sr-only">
        Workspace
      </label>
      <select
        id="org-switcher"
        value={current}
        disabled={pending}
        onChange={(e) => {
          const id = e.target.value;
          startTransition(async () => {
            await switchOrganizationAction(id);
            router.push("/app");
            router.refresh();
          });
        }}
        className={cn(inputClass, "font-semibold")}
      >
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name} ({o.role})
          </option>
        ))}
      </select>
    </div>
  );
}
