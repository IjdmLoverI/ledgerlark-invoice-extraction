import { NextResponse } from "next/server";
import { db } from "@/server/db";
import { organization } from "@/server/db/schema";

export const dynamic = "force-dynamic";

/** Liveness for container health checks: the server answers and its database can be read. */
export async function GET() {
  try {
    await db().select({ id: organization.id }).from(organization).limit(1);
    return NextResponse.json({ status: "ok" });
  } catch (error) {
    console.error("[healthz] database check failed", error);
    return NextResponse.json({ status: "unavailable" }, { status: 503 });
  }
}
