'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { DashboardStats, FeatureHandoffStatus, NeedsAttentionItem } from '@/lib/types';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { NewFeatureModal } from '@/components/editor/NewFeatureModal';
import { DeleteFeatureDialog } from '@/components/editor/DeleteFeatureDialog';

interface FeatureDashboardProps {
  features: FeatureHandoffStatus[];
  stats: DashboardStats;
  attentionItems: NeedsAttentionItem[];
  projectId: string;
  orgId: string;
}

type FilterKey = 'planning' | 'inEngineering' | 'complete' | 'needsAttention' | null;

const ACTIVE_HANDOFF_STATUSES = new Set(['queued', 'activating', 'active', 'reconciling']);

function getPipelineStageIcon(status: string | null | undefined): '✓' | '⏳' | '—' {
  if (!status || status === 'none' || status === 'not_created') return '—';
  if (status === 'approved' || status === 'completed' || status === 'done') return '✓';
  return '⏳';
}

function getPipelineStageColor(icon: '✓' | '⏳' | '—'): string {
  if (icon === '✓') return 'text-green-400';
  if (icon === '⏳') return 'text-purple-400';
  return 'text-white/20';
}

export function FeatureDashboard({
  features,
  stats,
  attentionItems,
  projectId,
  orgId,
}: FeatureDashboardProps) {
  const [activeFilter, setActiveFilter] = useState<FilterKey>(null);
  const [showWizard, setShowWizard] = useState(false);
  const [deletingChronicleId, setDeletingChronicleId] = useState<string | null>(null);
  const [featureStates, setFeatureStates] = useState<FeatureHandoffStatus[]>(features);

  function toggleFilter(key: Exclude<FilterKey, null>) {
    setActiveFilter(prev => (prev === key ? null : key));
  }

  const displayedFeatures = featureStates.filter(f => {
    if (activeFilter === null) return true;
    const handoffActive = f.latestHandoff && ACTIVE_HANDOFF_STATUSES.has(f.latestHandoff.status);
    if (activeFilter === 'planning') {
      return (f.chronicleStatus !== 'approved' || f.prdStatus !== 'approved') && !handoffActive;
    }
    if (activeFilter === 'inEngineering') {
      return !!handoffActive;
    }
    if (activeFilter === 'complete') {
      return f.featureComplete;
    }
    if (activeFilter === 'needsAttention') {
      return (
        f.chronicleStatus === 'returned' ||
        f.prdStatus === 'returned' ||
        f.latestHandoff?.status === 'reconciling' ||
        f.blockedTaskCount > 0
      );
    }
    return true;
  });

  const statCards: Array<{ key: Exclude<FilterKey, null>; label: string; count: number; color: string }> = [
    { key: 'planning', label: 'Planning', count: stats.planning, color: 'border-gray-500' },
    { key: 'inEngineering', label: 'In Engineering', count: stats.inEngineering, color: 'border-purple-500' },
    { key: 'complete', label: 'Complete', count: stats.complete, color: 'border-green-500' },
    { key: 'needsAttention', label: 'Needs Attention', count: stats.needsAttention, color: 'border-amber-500' },
  ];

  const deletingFeature = featureStates.find(f => f.chronicleId === deletingChronicleId) ?? null;

  return (
    <div className="p-6 space-y-6">
      {/* Stat cards */}
      <div className="grid grid-cols-4 gap-3">
        {statCards.map(card => {
          const isActive = activeFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => toggleFilter(card.key)}
              className={`bg-[#1e1e1e] border rounded-xl p-4 text-left transition-colors hover:bg-white/5 ${
                isActive ? card.color : 'border-white/10'
              }`}
            >
              <div className="text-2xl font-bold text-white">{card.count}</div>
              <div className="text-xs text-white/40 mt-1">{card.label}</div>
            </button>
          );
        })}
      </div>

      {/* Needs Attention panel */}
      {attentionItems.length > 0 && (
        <div className="bg-amber-950/30 border border-amber-700/30 rounded-xl p-4 space-y-2">
          <h3 className="text-xs font-semibold text-amber-400 uppercase tracking-widest mb-3">
            Needs Attention
          </h3>
          {attentionItems.map((item, i) => (
            <div key={i} className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="text-sm text-white/80 truncate block">{item.chronicleTitle}</span>
                <span className="text-xs text-amber-400/70">{item.reason}</span>
              </div>
              <Link
                href={item.resolveHref}
                className="text-xs text-amber-400 hover:text-amber-300 flex-shrink-0 transition-colors"
              >
                Resolve →
              </Link>
            </div>
          ))}
        </div>
      )}

      {/* Feature list header */}
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-white/60 uppercase tracking-widest">
          Features
          {activeFilter && (
            <span className="ml-2 text-white/30 normal-case tracking-normal font-normal">
              — {statCards.find(c => c.key === activeFilter)?.label}
            </span>
          )}
        </h2>
        <button
          type="button"
          onClick={() => setShowWizard(true)}
          className="px-3 py-1.5 text-xs font-medium rounded-lg bg-purple-900/40 border border-purple-600 text-purple-300 hover:bg-purple-800/50 transition-colors"
        >
          + New Feature
        </button>
      </div>

      {/* Empty state */}
      {featureStates.length === 0 && (
        <div className="text-center py-16 space-y-4">
          <p className="text-white/30 text-sm">No features yet.</p>
          <p className="text-white/20 text-xs">Create a feature to get started.</p>
          <button
            type="button"
            onClick={() => setShowWizard(true)}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-purple-900/40 border border-purple-600 text-purple-300 hover:bg-purple-800/50 transition-colors"
          >
            + New Feature
          </button>
        </div>
      )}

      {/* Feature rows */}
      <div className="space-y-2">
        {displayedFeatures.map(f => {
          const handoffActive = f.latestHandoff && ACTIVE_HANDOFF_STATUSES.has(f.latestHandoff.status);

          const chronicleIcon = getPipelineStageIcon(f.chronicleStatus);
          const prdIcon = getPipelineStageIcon(f.prdId ? f.prdStatus : null);
          const erdIcon = getPipelineStageIcon(f.erdStatus ?? (f.erdId ? 'draft' : null));
          const specIcon = getPipelineStageIcon(f.specCount > 0 ? 'draft' : null);
          const tasksLabel = f.tasksTotal > 0 ? `${f.tasksDone}/${f.tasksTotal}` : '—';

          let overallStatus = f.chronicleStatus;
          if (handoffActive) overallStatus = 'in_engineering';
          else if (f.featureComplete) overallStatus = 'done';

          return (
            <div
              key={f.chronicleId}
              className="bg-[#1e1e1e] border border-white/10 rounded-xl p-4 flex items-center gap-4 group"
            >
              <Link
                href={`/projects/${projectId}/features/${f.chronicleId}`}
                className="flex-1 min-w-0 flex items-center gap-4"
              >
                {/* Feature name */}
                <span className="text-sm font-semibold text-white group-hover:text-white/80 truncate min-w-0 flex-shrink">
                  {f.chronicleTitle}
                </span>

                {/* Pipeline indicator */}
                <div className="flex items-center gap-1.5 text-xs flex-shrink-0">
                  <span title="Chronicle" className={getPipelineStageColor(chronicleIcon)}>
                    Chr {chronicleIcon}
                  </span>
                  <span className="text-white/20">→</span>
                  <span title="PRD" className={getPipelineStageColor(prdIcon)}>
                    PRD {prdIcon}
                  </span>
                  <span className="text-white/20">→</span>
                  <span title="ERD" className={getPipelineStageColor(erdIcon)}>
                    ERD {erdIcon}
                  </span>
                  <span className="text-white/20">→</span>
                  <span title="Spec" className={getPipelineStageColor(specIcon)}>
                    Spec {specIcon}
                  </span>
                  <span className="text-white/20">→</span>
                  <span
                    title="Tasks"
                    className={tasksLabel === '—' ? 'text-white/20' : 'text-white/60'}
                  >
                    Tasks {tasksLabel}
                  </span>
                </div>

                {/* Status badge */}
                <StatusBadge status={overallStatus} />
              </Link>

              {/* Delete button */}
              <button
                type="button"
                onClick={e => {
                  e.preventDefault();
                  setDeletingChronicleId(f.chronicleId);
                }}
                className="text-xs text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded px-2 py-1 transition-colors opacity-0 group-hover:opacity-100 flex-shrink-0"
              >
                Delete
              </button>
            </div>
          );
        })}

        {displayedFeatures.length === 0 && featureStates.length > 0 && (
          <p className="text-sm text-white/30 text-center py-8">
            No features match the selected filter.
          </p>
        )}
      </div>

      {/* Modals */}
      {showWizard && (
        <NewFeatureModal
          projectId={projectId}
          orgId={orgId}
          onClose={() => setShowWizard(false)}
        />
      )}

      {deletingChronicleId && deletingFeature && (
        <DeleteFeatureDialog
          projectId={projectId}
          chronicleId={deletingChronicleId}
          hasActiveHandoff={
            !!deletingFeature.latestHandoff &&
            ACTIVE_HANDOFF_STATUSES.has(deletingFeature.latestHandoff.status)
          }
          artifactSummary={{
            chronicleTitle: deletingFeature.chronicleTitle,
            hasPrd: !!deletingFeature.prdId,
            hasErd: !!deletingFeature.erdId,
            specCount: deletingFeature.specCount,
            taskCount: deletingFeature.tasksTotal,
            handoffCount: deletingFeature.latestHandoff ? 1 : 0,
          }}
          onClose={() => setDeletingChronicleId(null)}
          onDeleted={() => {
            setFeatureStates(prev => prev.filter(f => f.chronicleId !== deletingChronicleId));
            setDeletingChronicleId(null);
          }}
        />
      )}
    </div>
  );
}
