import { redirect } from "next/navigation";
import { getUserOrgs } from "@/lib/auth/index";
import { createServerClient, createServiceRoleClient } from "@/lib/supabase/server";
import type { DashboardStats, FeatureHandoffStatus, HandoffPackage, NeedsAttentionItem } from "@/lib/types";
import { WorkspaceSidebar } from "@/components/workspace/WorkspaceSidebar";
import { FeatureDashboard } from "@/components/workspace/FeatureDashboard";

interface PageProps {
  params: { projectId: string };
}

export default async function ProjectWorkspacePage({ params }: PageProps) {
  const { projectId } = params;
  const supabase = createServerClient();
  const serviceSupabase = createServiceRoleClient();

  // Verify the project exists
  const { data: project } = await supabase
    .from("projects")
    .select("id, org_id, name")
    .eq("id", projectId)
    .is("archived_at", null)
    .single();

  if (!project) redirect("/");

  // Verify user has access to this org
  const orgs = await getUserOrgs();
  const hasAccess = orgs.some((o) => o.org_id === project.org_id);
  if (!hasAccess) redirect("/");

  // Stale wizard cleanup: delete wizard chronicles older than 24h for this user (fire-and-forget)
  const { getUser } = await import("@/lib/auth");
  const currentUser = await getUser();
  if (currentUser?.id) {
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: staleWizards } = await serviceSupabase
      .from("chronicles")
      .select("id")
      .eq("project_id", projectId)
      .eq("author_id", currentUser.id)
      .eq("status", "wizard")
      .lt("created_at", twentyFourHoursAgo);
    if (staleWizards?.length) {
      Promise.allSettled(
        staleWizards.map((row) =>
          serviceSupabase.rpc("delete_feature_by_chronicle", { p_chronicle_id: row.id }),
        ),
      ).catch(() => {});
    }
  }

  // Fetch chronicles, PRDs, and handoff packages in parallel
  const [chroniclesResult, prdsResult, handoffsResult] = await Promise.all([
    supabase
      .from("chronicles")
      .select("id, title, status, author_id, updated_at")
      .eq("project_id", projectId)
      .is("archived_at", null)
      .neq("status", "wizard")
      .order("updated_at", { ascending: false }),
    supabase
      .from("prds")
      .select("id, title, status, author_id, updated_at, chronicle_id, version")
      .eq("project_id", projectId)
      .is("archived_at", null)
      .order("created_at", { ascending: false }),
    serviceSupabase
      .from("handoff_packages")
      .select("id, chronicle_id, prd_id, project_id, org_id, status, version, sequence, created_at")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false }),
  ]);

  type DocumentRow = { id: string; title: string; status: string; author_id: string; updated_at: string };
  type PrdRow = DocumentRow & { chronicle_id: string | null; version: string | null };

  const chronicles = (chroniclesResult.data ?? []) as DocumentRow[];
  const prds = (prdsResult.data ?? []) as PrdRow[];
  const handoffs = (handoffsResult.data ?? []) as HandoffPackage[];

  // Build a map of latest PRD per chronicle
  const prdByChronicle = new Map<string, PrdRow>();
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

  const taskCountMap = new Map<string, { total: number; done: number; inProgress: number; blocked: number }>();

  if (activeHandoffIds.length > 0) {
    const { data: activeHandoffErds } = await serviceSupabase
      .from("erds")
      .select("id, handoff_id, status")
      .in("handoff_id", activeHandoffIds);

    const activeErds = activeHandoffErds ?? [];
    const activeErdIds = activeErds.map(e => (e as { id: string }).id);

    if (activeErdIds.length > 0) {
      const { data: specs } = await serviceSupabase
        .from("specs")
        .select("id, erd_id")
        .in("erd_id", activeErdIds);

      const specIds = (specs ?? []).map(s => (s as { id: string }).id);
      if (specIds.length > 0) {
        const { data: tasks } = await serviceSupabase
          .from("tasks")
          .select("id, spec_id, status")
          .in("spec_id", specIds);

        const specToErd = new Map((specs ?? []).map(s => [(s as { id: string; erd_id: string }).id, (s as { erd_id: string }).erd_id]));
        const erdToHandoff = new Map(activeErds.map(e => [(e as { id: string }).id, (e as { handoff_id: string }).handoff_id]));

        for (const task of tasks ?? []) {
          const t = task as { spec_id: string; status: string };
          const erdId = specToErd.get(t.spec_id);
          if (!erdId) continue;
          const handoffId = erdToHandoff.get(erdId);
          if (!handoffId) continue;

          const current = taskCountMap.get(handoffId) ?? { total: 0, done: 0, inProgress: 0, blocked: 0 };
          current.total += 1;
          if (t.status === 'done') current.done += 1;
          if (t.status === 'in_progress') current.inProgress += 1;
          if (t.status === 'blocked' || t.status === 'needs_reconciliation') current.blocked += 1;
          taskCountMap.set(handoffId, current);
        }
      }
    }
  }

  // Fetch all ERDs for all chronicles (both via direct chronicle_id and via any handoff)
  // to populate pipeline display fields: erdId, erdStatus, specCount
  const allChronicleIds = chronicles.map(c => c.id);
  const allHandoffIds = handoffs.map(h => h.id);

  type ErdDisplayRow = { id: string; status: string };
  const chronicleErdMap = new Map<string, ErdDisplayRow>();
  const chronicleSpecCountMap = new Map<string, number>();

  if (allChronicleIds.length > 0) {
    // Fetch ERDs with direct chronicle_id link
    const [directErdsResult, handoffErdsResult] = await Promise.all([
      serviceSupabase
        .from("erds")
        .select("id, chronicle_id, status")
        .in("chronicle_id", allChronicleIds),
      allHandoffIds.length > 0
        ? serviceSupabase
            .from("erds")
            .select("id, handoff_id, status")
            .in("handoff_id", allHandoffIds)
        : Promise.resolve({ data: [] }),
    ]);

    // Populate from handoff-linked ERDs first (lower priority)
    const handoffToChronicle = new Map(handoffs.map(h => [h.id, h.chronicle_id]));
    for (const erd of (handoffErdsResult.data ?? []) as { id: string; handoff_id: string; status: string }[]) {
      const cId = handoffToChronicle.get(erd.handoff_id);
      if (cId && !chronicleErdMap.has(cId)) {
        chronicleErdMap.set(cId, { id: erd.id, status: erd.status });
      }
    }

    // Direct chronicle_id links overwrite (higher priority)
    for (const erd of (directErdsResult.data ?? []) as { id: string; chronicle_id: string; status: string }[]) {
      if (erd.chronicle_id) {
        chronicleErdMap.set(erd.chronicle_id, { id: erd.id, status: erd.status });
      }
    }

    // Fetch spec counts for all ERDs we found
    const allErdIdsForDisplay = [...chronicleErdMap.values()].map(e => e.id);
    if (allErdIdsForDisplay.length > 0) {
      const { data: specsForDisplay } = await serviceSupabase
        .from("specs")
        .select("id, erd_id")
        .in("erd_id", allErdIdsForDisplay);

      const erdToChronicle = new Map<string, string>();
      for (const [cId, erd] of chronicleErdMap.entries()) {
        erdToChronicle.set(erd.id, cId);
      }

      for (const spec of (specsForDisplay ?? []) as { id: string; erd_id: string }[]) {
        const cId = erdToChronicle.get(spec.erd_id);
        if (cId) {
          chronicleSpecCountMap.set(cId, (chronicleSpecCountMap.get(cId) ?? 0) + 1);
        }
      }
    }
  }

  // Build feature array
  const features: FeatureHandoffStatus[] = chronicles.map(chronicle => {
    const prd = prdByChronicle.get(chronicle.id) ?? null;
    const latestHandoff = handoffByChronicle.get(chronicle.id) ?? null;
    const taskCounts = latestHandoff ? (taskCountMap.get(latestHandoff.id) ?? { total: 0, done: 0, inProgress: 0, blocked: 0 }) : { total: 0, done: 0, inProgress: 0, blocked: 0 };
    const chronicleErd = chronicleErdMap.get(chronicle.id) ?? null;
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
      erdApproved: chronicleErd?.status === 'approved',
      implementationStarted,
      tasksTotal: taskCounts.total,
      tasksDone: taskCounts.done,
      featureComplete,
      softClaims: [],
      erdId: chronicleErd?.id ?? null,
      erdStatus: chronicleErd?.status ?? null,
      specCount: chronicleSpecCountMap.get(chronicle.id) ?? 0,
      blockedTaskCount: taskCounts.blocked,
    };
  });

  // Compute dashboard stats from existing features array (no new DB queries)
  const ACTIVE_STATUSES = new Set(['queued', 'activating', 'active', 'reconciling']);

  const stats: DashboardStats = {
    planning: features.filter(f => {
      const handoffActive = f.latestHandoff && ACTIVE_STATUSES.has(f.latestHandoff.status);
      return (f.chronicleStatus !== 'approved' || f.prdStatus !== 'approved') && !handoffActive;
    }).length,
    inEngineering: features.filter(f =>
      f.latestHandoff && ACTIVE_STATUSES.has(f.latestHandoff.status),
    ).length,
    complete: features.filter(f => f.featureComplete).length,
    needsAttention: features.filter(f =>
      f.chronicleStatus === 'returned' ||
      f.prdStatus === 'returned' ||
      f.latestHandoff?.status === 'reconciling' ||
      f.blockedTaskCount > 0,
    ).length,
  };

  const attentionItems: NeedsAttentionItem[] = [];
  for (const f of features) {
    if (f.chronicleStatus === 'returned') {
      attentionItems.push({
        chronicleId: f.chronicleId,
        chronicleTitle: f.chronicleTitle,
        reason: 'Chronicle returned',
        resolveHref: `/projects/${projectId}/chronicles/${f.chronicleId}`,
      });
    } else if (f.prdStatus === 'returned' && f.prdId) {
      attentionItems.push({
        chronicleId: f.chronicleId,
        chronicleTitle: f.chronicleTitle,
        reason: 'PRD returned',
        resolveHref: `/projects/${projectId}/prds/${f.prdId}`,
      });
    } else if (f.latestHandoff?.status === 'reconciling') {
      attentionItems.push({
        chronicleId: f.chronicleId,
        chronicleTitle: f.chronicleTitle,
        reason: 'Handoff reconciling',
        resolveHref: `/projects/${projectId}/features/${f.chronicleId}`,
      });
    } else if (f.blockedTaskCount > 0) {
      attentionItems.push({
        chronicleId: f.chronicleId,
        chronicleTitle: f.chronicleTitle,
        reason: `${f.blockedTaskCount} blocked task${f.blockedTaskCount > 1 ? 's' : ''}`,
        resolveHref: `/projects/${projectId}/features/${f.chronicleId}`,
      });
    }
  }

  return (
    <div className="flex h-screen bg-[#1e1e1e]">
      <WorkspaceSidebar
        projectName={project.name}
        projectId={projectId}
      />
      <div className="flex-1 overflow-auto">
        <FeatureDashboard
          features={features}
          stats={stats}
          attentionItems={attentionItems}
          projectId={projectId}
          orgId={project.org_id}
        />
      </div>
    </div>
  );
}
