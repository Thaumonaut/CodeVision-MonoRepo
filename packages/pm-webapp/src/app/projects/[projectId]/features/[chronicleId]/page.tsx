import { redirect } from 'next/navigation';
import Link from 'next/link';
import { getUser } from '@/lib/auth';
import { createServerClient } from '@/lib/supabase/server';
import { loadFeatureArtifacts } from '@/lib/features/loadFeatureArtifacts';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { EngineeringStatusPanel } from '@/components/workspace/EngineeringStatusPanel';
import { SendToEngineeringButton } from './_components/SendToEngineeringButton';
import { DeleteFeatureButton } from './_components/DeleteFeatureButton';

interface PageProps {
  params: { projectId: string; chronicleId: string };
}

interface StageCardProps {
  stage: string;
  title: string | null;
  status: string | null;
  openHref?: string | undefined;
  missing?: boolean | undefined;
  updatedAt?: string | null | undefined;
}

function StageCard({ stage, title, status, openHref, missing, updatedAt }: StageCardProps) {
  return (
    <div
      className={`bg-[#1e1e1e] border border-white/10 rounded-xl p-4 flex items-center gap-4 ${missing ? 'opacity-50' : ''}`}
    >
      <div className="flex-1 min-w-0">
        <div className="text-xs text-white/40 uppercase tracking-widest mb-1">{stage}</div>
        {title ? (
          <div className="text-sm font-medium text-white truncate">{title}</div>
        ) : (
          <div className="text-sm text-white/30 italic">Not created yet</div>
        )}
        {updatedAt && (
          <div className="text-xs text-white/20 mt-1">
            Updated {new Date(updatedAt).toLocaleDateString()}
          </div>
        )}
      </div>
      <div className="flex items-center gap-3 flex-shrink-0">
        {status && <StatusBadge status={status} />}
        {openHref && !missing && (
          <a
            href={openHref}
            className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white/5 border border-white/10 text-white/60 hover:bg-white/10 hover:text-white/80 transition-colors"
          >
            Open
          </a>
        )}
      </div>
    </div>
  );
}

export default async function FeatureDetailPage({ params }: PageProps) {
  const { projectId, chronicleId } = params;
  const supabase = createServerClient();

  const user = await getUser();
  if (!user) redirect('/login');

  // Load the full artifact tree via the canonical shared loader
  const artifacts = await loadFeatureArtifacts(projectId, chronicleId);
  if (!artifacts) redirect(`/projects/${projectId}`);

  const { chronicle, prd, erd, specs, tasks, softClaims: claimsData, latestHandoff } = artifacts;
  const { total: tasksTotal, done: tasksDone } = tasks;

  // Verify org membership
  const { data: membership } = await supabase
    .from('team_members')
    .select('id')
    .eq('user_id', user.id)
    .eq('org_id', chronicle.org_id)
    .maybeSingle();

  if (!membership) redirect('/');

  // Fetch project name
  const { data: project } = await supabase
    .from('projects')
    .select('name')
    .eq('id', projectId)
    .maybeSingle();

  const ACTIVE_HANDOFF_STATUSES = new Set(['queued', 'activating', 'active', 'reconciling']);
  const hasActiveHandoff = !!latestHandoff && ACTIVE_HANDOFF_STATUSES.has(latestHandoff.status);

  const canSendToEngineering =
    chronicle.status === 'approved' &&
    prd?.status === 'approved' &&
    !hasActiveHandoff;

  return (
    <div className="min-h-screen bg-[#1e1e1e]">
      {/* Top bar */}
      <div className="border-b border-white/10 bg-[#161616] px-6 py-3 flex items-center gap-3">
        <Link
          href={`/projects/${projectId}`}
          className="text-xs text-white/40 hover:text-white/70 transition-colors"
        >
          ← {project?.name ?? 'Project'}
        </Link>
        <span className="text-white/20">/</span>
        <span className="text-sm text-white font-medium truncate">{chronicle.title}</span>
        <StatusBadge status={hasActiveHandoff ? 'in_engineering' : chronicle.status} />
      </div>

      {/* Body */}
      <div className="max-w-2xl mx-auto px-6 py-8 space-y-8">

        {/* Artifact Pipeline */}
        <section className="space-y-3">
          <h2 className="text-xs font-semibold text-white/40 uppercase tracking-widest">
            Artifact Pipeline
          </h2>

          <StageCard
            stage="Chronicle"
            title={chronicle.title}
            status={chronicle.status}
            openHref={`/projects/${projectId}/chronicles/${chronicleId}`}
            updatedAt={chronicle.updated_at}
          />

          <StageCard
            stage="PRD"
            title={prd?.title ?? null}
            status={prd?.status ?? null}
            openHref={prd ? `/projects/${projectId}/prds/${prd.id}` : undefined}
            missing={!prd}
            updatedAt={prd?.updated_at ?? null}
          />

          <StageCard
            stage="ERD"
            title={erd?.title ?? null}
            status={erd?.status ?? null}
            openHref={erd ? `/projects/${projectId}/features/${chronicleId}/erd` : undefined}
            missing={!erd}
            updatedAt={erd?.updated_at ?? null}
          />

          {specs.length > 0 ? (
            specs.map(spec => (
              <StageCard
                key={spec.id}
                stage="Spec"
                title={spec.title}
                status={spec.status}
                openHref={`/projects/${projectId}/features/${chronicleId}/spec/${spec.id}`}
                updatedAt={spec.updated_at}
              />
            ))
          ) : (
            <StageCard
              stage="Spec"
              title={null}
              status={null}
              missing
            />
          )}

          {/* Tasks */}
          <div className="bg-[#1e1e1e] border border-white/10 rounded-xl p-4">
            <div className="text-xs text-white/40 uppercase tracking-widest mb-2">Tasks</div>
            {tasksTotal > 0 ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-white/70">
                    {tasksDone} of {tasksTotal} complete
                  </span>
                  <a
                    href={`/projects/${projectId}/features/${chronicleId}/spec`}
                    className="text-xs text-white/40 hover:text-white/70 transition-colors"
                  >
                    View all →
                  </a>
                </div>
                <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-purple-500 rounded-full transition-all"
                    style={{ width: `${Math.round((tasksDone / tasksTotal) * 100)}%` }}
                  />
                </div>
              </div>
            ) : (
              <p className="text-sm text-white/30 italic">No tasks yet</p>
            )}
          </div>
        </section>

        {/* Engineering Status */}
        {latestHandoff && hasActiveHandoff && (
          <section className="space-y-3">
            <h2 className="text-xs font-semibold text-white/40 uppercase tracking-widest">
              Engineering Status
            </h2>
            <div className="bg-[#1e1e1e] border border-white/10 rounded-xl p-4">
              {latestHandoff.version && (
                <p className="text-xs text-white/40 mb-3">
                  Version: {latestHandoff.version}
                  {latestHandoff.sequence && ` · ${latestHandoff.sequence}`}
                </p>
              )}
              {claimsData && claimsData.length > 0 && (
                <div className="flex gap-1.5 mb-3">
                  {claimsData.map(claim => (
                    <span
                      key={claim.engineer_id}
                      title={claim.engineer_name}
                      className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-purple-900/60 text-purple-300 text-[10px] font-bold"
                    >
                      {claim.engineer_name.split(' ').map((w: string) => w[0] ?? '').join('').toUpperCase().slice(0, 2)}
                    </span>
                  ))}
                </div>
              )}
              <EngineeringStatusPanel
                handoffId={latestHandoff.id}
                chronicleId={chronicleId}
                orgId={chronicle.org_id}
                projectId={projectId}
                initialHandoffStatus={latestHandoff.status}
                initialErdApproved={erd?.status === 'approved'}
                initialImplementationStarted={tasksDone > 0}
                initialTasksTotal={tasksTotal}
                initialTasksDone={tasksDone}
                initialFeatureComplete={tasksTotal > 0 && tasksDone === tasksTotal}
              />
            </div>
          </section>
        )}

        {/* Actions */}
        <section className="flex items-center gap-4">
          {canSendToEngineering && (
            <SendToEngineeringButton projectId={projectId} chronicleId={chronicleId} />
          )}
          <DeleteFeatureButton
            projectId={projectId}
            chronicleId={chronicleId}
            hasActiveHandoff={hasActiveHandoff}
            artifactSummary={{
              chronicleTitle: chronicle.title,
              hasPrd: !!prd,
              hasErd: !!erd,
              specCount: specs.length,
              taskCount: tasksTotal,
              handoffCount: latestHandoff ? 1 : 0,
            }}
          />
        </section>
      </div>
    </div>
  );
}
