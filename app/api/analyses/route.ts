import { auth } from "@clerk/nextjs/server";
import { NextRequest, NextResponse } from "next/server";
import { env } from "@/lib/env";
import { createPipelineWriter, githubRepository, RepositoryUrlError, scheduleAnalysisRun } from "@/lib/pipeline";

export async function POST(request: NextRequest) {
  const { orgId } = await auth.protect();
  if (!orgId) return NextResponse.json({ error: "Select an organization first." }, { status: 403 });
  const origin = request.headers.get("origin");
  // A self-hosted Next server can see its internal bind address in nextUrl.
  if (origin && origin !== (env.appOrigin || request.nextUrl.origin)) return NextResponse.json({ error: "Origin does not match this application." }, { status: 403 });
  let body: unknown;
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "Expected JSON with a repositoryUrl field." }, { status: 400 }); }
  if (!body || typeof body !== "object" || !("repositoryUrl" in body) || typeof body.repositoryUrl !== "string") {
    return NextResponse.json({ error: "Expected a repositoryUrl string." }, { status: 400 });
  }
  try {
    const repository = githubRepository(body.repositoryUrl);
    // Organization comes from the verified session, never the request body.
    const writer = createPipelineWriter(orgId);
    const reservation = await writer.reserve(repository);
    if (reservation.started) {
      await scheduleAnalysisRun(repository, writer.forAnalysis(reservation.id, reservation.runId));
    }
    return NextResponse.json({ analysisId: reservation.id, runId: reservation.runId, created: reservation.created }, { status: reservation.started ? 202 : 200 });
  } catch (error) {
    if (error instanceof RepositoryUrlError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("Could not start analysis:", error);
    return NextResponse.json({ error: "Could not start the analysis. Check the server log." }, { status: 500 });
  }
}
