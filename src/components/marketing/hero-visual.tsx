/** A drawn (not screenshotted) picture of the review screen: an invoice with source boxes and the fields read from it. */
export function HeroVisual() {
  return (
    <div className="relative mx-auto w-full max-w-xl" aria-hidden="true">
      <div className="absolute -inset-4 -z-10 sm:-inset-6 rounded-[2rem] bg-[radial-gradient(circle_at_30%_20%,#e3f0ed,transparent_60%),radial-gradient(circle_at_80%_80%,#fdf1dc,transparent_55%)]" />
      <div className="rotate-[-1.5deg] rounded-xl border border-line bg-surface p-5 pb-28 shadow-pop">
        <div className="flex items-start justify-between">
          <div>
            <div className="relative inline-block">
              <p className="font-semibold text-ink">Kestrelpoint Logistik GmbH</p>
              <span className="absolute -inset-1 rounded border-2 border-lark bg-lark/10" />
            </div>
            <p className="mt-1 text-[11px] text-muted">Hafenstraße 12 · 20457 Hamburg</p>
          </div>
          <p className="font-display text-lg font-semibold text-brand">INVOICE</p>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2 text-[11px]">
          <div className="text-muted">Invoice No.</div>
          <div className="relative justify-self-end font-medium text-ink">
            KL-48213
            <span className="absolute -inset-1 rounded border-2 border-brand/70 bg-brand/5" />
          </div>
          <div className="text-muted">Invoice date</div>
          <div className="justify-self-end text-ink">02.10.2026</div>
        </div>
        <div className="mt-4 rounded-md bg-sunken px-2 py-1.5 text-[11px] font-semibold text-ink">
          Description · Qty · Amount
        </div>
        {[
          ["Pallet transport", "6", "855,00"],
          ["Warehouse storage", "24", "187,20"],
          ["Fuel surcharge", "1", "96,40"],
        ].map(([d, q, a]) => (
          <div key={d} className="flex justify-between border-b border-line px-2 py-1.5 text-[11px]">
            <span>{d}</span>
            <span className="tabular text-muted">
              {q} · {a}
            </span>
          </div>
        ))}
        <div className="mt-3 flex justify-end text-xs">
          <div className="relative font-semibold text-ink">
            Total due EUR 1.354,93
            <span className="absolute -inset-1 rounded border-2 border-lark bg-lark/10" />
          </div>
        </div>
        <p className="mt-6 text-[10px] text-muted">IBAN DE58 1234 5678 0123 4567 89 · Please pay within 14 days.</p>
      </div>

      <div className="absolute -bottom-6 right-2 w-60 rotate-[1.5deg] rounded-xl border border-line bg-surface p-4 shadow-pop sm:-right-6">
        <p className="text-[11px] font-semibold tracking-wide text-muted uppercase">Extracted</p>
        <dl className="mt-2 space-y-1.5 text-xs">
          {[
            ["Vendor", "Kestrelpoint Logistik", "98%"],
            ["Invoice no.", "KL-48213", "97%"],
            ["Total", "1,354.93 EUR", "99%"],
          ].map(([k, v, c]) => (
            <div key={k} className="flex items-center justify-between gap-2">
              <dt className="text-muted">{k}</dt>
              <dd className="flex items-center gap-1.5 font-medium text-ink">
                {v}
                <span className="rounded-full bg-ok-soft px-1.5 text-[10px] text-ok">{c}</span>
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 flex items-center gap-1.5 rounded-md bg-ok-soft px-2 py-1 text-[11px] text-ok">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-ok" /> Line items add up · tax checks out
        </p>
      </div>
    </div>
  );
}
