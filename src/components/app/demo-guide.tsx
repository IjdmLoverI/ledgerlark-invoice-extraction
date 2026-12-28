import { Download } from "lucide-react";
import { ButtonLink, buttonClass } from "@/components/ui/button";

/** The three things worth trying first, shown on the dashboard of a public demo. */
export function DemoGuide({ scanId, approved }: { scanId: string | null; approved: number }) {
  const steps = [
    {
      title: "Check a scanned invoice",
      body: scanId
        ? "A crooked, noisy scan next to the fields read from it. Click a field to see where it came from."
        : "The sample scan is approved. The documents list has more to review.",
      action: (
        <ButtonLink href={scanId ? `/app/documents/${scanId}` : "/app/documents?status=needs_review"}>
          {scanId ? "Open the scan" : "Open the review list"}
        </ButtonLink>
      ),
    },
    {
      title: "Correct and approve it",
      body: "Change a total and watch the arithmetic check react. Ctrl+Enter approves and opens the next one.",
    },
    {
      title: "Take it to Excel",
      body: `${approved} approved document${approved === 1 ? "" : "s"} in one workbook: a sheet of invoices and a sheet of line items.`,
      action: (
        <a
          href="/api/documents/export?format=xlsx&status=approved"
          download
          className={buttonClass({ variant: "secondary" })}
        >
          <Download className="h-4 w-4" aria-hidden="true" /> Export to Excel
        </a>
      ),
    },
  ];
  return (
    <section aria-label="Try the demo" className="rounded-xl border border-brand/30 bg-brand-soft/50 p-5 shadow-card">
      <ol className="grid gap-6 md:grid-cols-3">
        {steps.map((step, i) => (
          <li key={step.title} className="flex flex-col items-start">
            <h2 className="font-semibold">
              <span className="mr-2 font-mono text-sm text-brand">{i + 1}</span>
              {step.title}
            </h2>
            <p className="mt-1 mb-3 text-sm text-body">{step.body}</p>
            {step.action ? <div className="mt-auto">{step.action}</div> : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
