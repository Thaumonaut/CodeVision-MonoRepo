import { redirect } from "next/navigation";
import { getUserOrgs } from "@/lib/auth/index";
import { createServerClient, createServiceRoleClient } from "@/lib/supabase/server";
import type { DocumentRow, FeatureHandoffStatus, HandoffPackage } from "@/lib/types";
import { WorkspaceSidebar } from "@/components/workspace/WorkspaceSidebar";
import { DocumentList } from "@/components/workspace/DocumentList";
import { FeatureList } from "@/components/workspace/FeatureList";
import { createDocument } from "./actions";

interface PageProps {
  params: { projectId: string };
  searchParams: { section?: string };
}

export default async function ProjectWorkspacePage({
  params,
  searchParams,
}: PageProps) {
  const { projectId } = params;
  const supabase = createServerClient();
  const serviceSupabase = createServiceRoleClient();

  // Verify the project exists
  const { data: project } = await supabase
    .from("projects")
    .select("id, org_id, name")
    .eq("id", projectId)
    .single();

  if (!project) redirect("/");

  // Verify user has access to this org
  const orgs = await getUserOrgs();
  const hasAccess = orgs.some((o) => o.org_id === project.org_id);
  if (!hasAccess) redirect("/");

  // Fetch chronicles, PRDs, and handoff packages in parallel
  const [chroniclesResult, prdsResult, handoffsResult] = await Promise.all([
    supabase
      .from("chronicles")
      .select("id, title, status, author_id, updated_at")
      .eq("project_id", projectId)
      .order("updated_at", { ascending: false }),
    supabase
      .from("prds")
      .select("id, title, status, author_id, updated_at, chronicle_id, version")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false }),
    serviceSupabase
      .from("handoff_packages")
      .select("id, chronicle_id, prd_id, project_id, org_id, status, version, sequence, created_at")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false }),
  ]);

  const chronicles = (chroniclesResult.data ?? []) as DocumentRow[];
  const prds = (prdsResult.data ?? []) as (DocumentRow & { chronicle_id: string | null; version: string | null })[];
  const handoffs = (handoffsResult.data ?? []) as HandoffPackage[];

  // Build a map of latest PRD per chronicle
  const prdByChronicle = new Map<string, typeof prds[number]>();
  for (const prd of prds) {
    if (prd.chronicle_id && !prdByChronicle.has(prd.chronicle_id)) {
      prdByChronicle.set(prd.chronicle_id, prd);
    }
  }

  // Build a map of latest handoff per chronicle
  const handoffByChronicle = new Map<string, HandoffPackage>();
  for (const h of handoffs) {
    if (!handoffByChronicle.has(h.chronicle_id)) {
      handoffByChronicle.set(h.chronicle_id, h);
    }
  }

  // For chronicles with active handoffs, fetch ERD/task status
  const activeHandoffIds = [...handoffByChronicle.values()]
    .filter(h => ['queued', 'activating', 'active', 'reconciling'].includes(h.status))
    .map(h => h.id);

  // Fetch ERD statuses for active handoffs
  const erdStatusMap = new Map<string, boolean>(); // handoffId → approved
  const taskCountMap = new Map<string, { total: number; done: number; inProgress: number }>(); // handoffId → counts

  if (activeHandoffIds.length > 0) {
    const [erdsResult] = await Promise.all([
      serviceSupabase
        .from("erds")
        .select("id, handoff_id, status")
        .in("handoff_id", activeHandoffIds),
    ]);

    const erds = erdsResult.data ?? [];
    for (const erd of erds) {
      if ((erd as { status: string }).status === 'approved') {
        erdStatusMap.set((erd as { handoff_id: string }).handoff_id, true);
      }
    }

    // Fetch task counts via spec chain: erds → specs → tasks
    const erdIds = erds.map(e => (e as { id: string }).id);
    if (erdIds.length > 0) {
      const { data: specs } = await serviceSupabase
        .from("specs")
        .select("id, erd_id")
        .in("erd_id", erdIds);

      const specIds = (specs ?? []).map(s => (s as { id: string }).id);
      if (specIds.length > 0) {
        const { data: tasks } = await serviceSupabase
          .from("tasks")
          .select("id, spec_id, status")
          .in("spec_id", specIds);

        // Map spec → erd → handoff
        const specToErd = new Map((specs ?? []).map(s => [(s as { id: string; erd_id: string }).id, (s as { erd_id: string }).erd_id]));
        const erdToHandoff = new Map(erds.map(e => [(e as { id: string }).id, (e as { handoff_id: string }).handoff_id]));

        for (const task of tasks ?? []) {
          const t = task as { spec_id: string; status: string };
          const erdId = specToErd.get(t.spec_id);
          if (!erdId) continue;
          const handoffId = erdToHandoff.get(erdId);
          if (!handoffId) continue;

          const current = taskCountMap.get(handoffId) ?? { total: 0, done: 0, inProgress: 0 };
          current.total += 1;
          if (t.status === 'done') current.done += 1;
          if (t.status === 'in_progress') current.inProgress += 1;
          taskCountMap.set(handoffId, current);
        }
      }
    }
  }

  // Build feature map
  const features: FeatureHandoffStatus[] = chronicles.map(chronicle => {
    const prd = prdByChronicle.get(chronicle.id) ?? null;
    const latestHandoff = handoffByChronicle.get(chronicle.id) ?? null;
    const taskCounts = latestHandoff ? (taskCountMap.get(latestHandoff.id) ?? { total: 0, done: 0, inProgress: 0 }) : { total: 0, done: 0, inProgress: 0 };
    const erdApproved = latestHandoff ? (erdStatusMap.get(latestHandoff.id) ?? false) : false;
    const implementationStarted = taskCounts.inProgress > 0 || taskCounts.done > 0;
    const featureComplete = taskCounts.total > 0 && taskCounts.done === taskCounts.total;

    return {
      chronicleId: chronicle.id,
      chronicleTitle: chronicle.title,
      prdId: prd?.id ?? null,
      prdTitle: prd?.title ?? null,
      prdVersion: prd?.version ?? null,
      chronicleStatus: chronicle.status,
      prdStatus: prd?.status ?? 'none',
      latestHandoff,
      erdApproved,
      implementationStarted,
      tasksTotal: taskCounts.total,
      tasksDone: taskCounts.done,
      featureComplete,
      softClaims: [],
      erdId: null,
      erdStatus: null,
      specCount: 0,
    };
  });

  const activeSection =
    searchParams.section === "prds" ? "prds" : "chronicles";

  async function handleCreateDocument(formData: FormData) {
    "use server";
    const type = formData.get("type") as "chronicle" | "prd";
    const chronicleId = formData.get("chronicleId") as string | null;
    await createDocument(projectId, type, chronicleId ?? undefined);
  }

  return (
    <div className="flex h-screen bg-[#1e1e1e]">
      <WorkspaceSidebar
        projectName={project.name}
        projectId={projectId}
        chronicleCount={chronicles.length}
        prdCount={prds.length}
        activeSection={activeSection}
      />
      <div className="flex-1 overflow-auto">
        {activeSection === "chronicles" ? (
          <FeatureList
            features={features}
            projectId={projectId}
            orgId={project.org_id}
          />
        ) : (
          <DocumentList
            documents={prds}
            type="prd"
            projectId={projectId}
            onCreateDocument={handleCreateDocument}
            chronicles={chronicles.map((c) => ({ id: c.id, title: c.title }))}
          />
        )}
      </div>
    </div>
  );
}
