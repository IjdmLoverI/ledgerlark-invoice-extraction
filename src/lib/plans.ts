export const PLAN_IDS = ["free", "pro", "business"] as const;
export type PlanId = (typeof PLAN_IDS)[number];
export type PaidPlanId = Exclude<PlanId, "free">;

export type Plan = {
  id: PlanId;
  name: string;
  priceMonthly: number;
  pagesPerMonth: number;
  tagline: string;
  features: string[];
};

export const PLANS: Record<PlanId, Plan> = {
  free: {
    id: "free",
    name: "Free",
    priceMonthly: 0,
    pagesPerMonth: 50,
    tagline: "Try the pipeline on real paperwork.",
    features: [
      "50 pages a month",
      "PDF text layer and OCR for scans",
      "Review, approve, export to CSV, XLSX, JSON",
      "REST API and 1 webhook endpoint",
      "Up to 3 team members",
    ],
  },
  pro: {
    id: "pro",
    name: "Pro",
    priceMonthly: 29,
    pagesPerMonth: 1000,
    tagline: "For a finance team closing the month.",
    features: ["1,000 pages a month", "Everything in Free", "5 webhook endpoints", "Unlimited team members"],
  },
  business: {
    id: "business",
    name: "Business",
    priceMonthly: 99,
    pagesPerMonth: 5000,
    tagline: "For AP automation at volume.",
    features: [
      "5,000 pages a month",
      "Everything in Pro",
      "Up to 100 webhook endpoints",
      "Priority in the processing queue",
    ],
  },
};

export const WEBHOOK_ENDPOINT_LIMIT: Record<PlanId, number> = { free: 1, pro: 5, business: 100 };

export function isPaidPlan(plan: PlanId): plan is PaidPlanId {
  return plan !== "free";
}

export function planRank(plan: PlanId): number {
  return PLAN_IDS.indexOf(plan);
}
