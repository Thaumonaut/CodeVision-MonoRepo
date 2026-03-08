'use client';

import { useEffect, useRef, useState } from 'react';
import { createBrowserClient } from '@/lib/supabase/browser';

interface EngineeringStatusPanelProps {
  handoffId: string;
  chronicleId: string;
  orgId: string;
  projectId: string;
  initialHandoffStatus: string;
  initialErdApproved: boolean;
  initialImplementationStarted: boolean;
  initialTasksTotal: number;
  initialTasksDone: number;
  initialFeatureComplete: boolean;
}

interface MilestoneRowProps {
  label: string;
  state: 'done' | 'active' | 'pending';
  detail?: string;
}

function MilestoneRow({ label, state, detail }: MilestoneRowProps) {
  const color =
    state === 'done' ? '#7dcc7d' : state === 'active' ? '#4a9eff' : '#555';
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '3px 0' }}>
      <span style={{ fontSize: 10, color, lineHeight: 1 }}>●</span>
      <span style={{ fontSize: 12, color: state === 'pending' ? '#555' : '#ccc' }}>
        {label}
        {detail && <span style={{ color: '#666', marginLeft: 4 }}>{detail}</span>}
      </span>
    </div>
  );
}

export function EngineeringStatusPanel({
  handoffId,
  chronicleId,
  orgId,
  projectId,
  initialHandoffStatus,
  initialErdApproved,
  initialImplementationStarted,
  initialTasksTotal,
  initialTasksDone,
  initialFeatureComplete,
}: EngineeringStatusPanelProps) {
  const [handoffStatus, setHandoffStatus] = useState(initialHandoffStatus);
  const [erdApproved, setErdApproved] = useState(initialErdApproved);
  const [implementationStarted, setImplementationStarted] = useState(initialImplementationStarted);
  const [tasksTotal, setTasksTotal] = useState(initialTasksTotal);
  const [tasksDone, setTasksDone] = useState(initialTasksDone);
  const [featureComplete, setFeatureComplete] = useState(initialFeatureComplete);
  const [isOpen, setIsOpen] = useState(true);
  const refetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function refetchTaskCounts() {
    try {
      const res = await fetch(
        `/api/projects/${projectId}/features/${chronicleId}/task-counts`,
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        total: number;
        done: number;
        inProgress: number;
        featureComplete: boolean;
      };
      setTasksTotal(data.total);
      setTasksDone(data.done);
      setFeatureComplete(data.featureComplete);
      setImplementationStarted(data.inProgress > 0 || data.done > 0);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    const supabase = createBrowserClient();

    const handoffChannel = supabase
      .channel(`handoff-status-${handoffId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'handoff_packages',
          filter: `id=eq.${handoffId}`,
        },
        (payload) => {
          const newStatus = (payload.new as { status?: string }).status;
          if (newStatus) setHandoffStatus(newStatus);
        },
      )
      .subscribe();

    const erdsChannel = supabase
      .channel(`erds-status-${handoffId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'erds',
          filter: `handoff_id=eq.${handoffId}`,
        },
        (payload) => {
          const newStatus = (payload.new as { status?: string }).status;
          if (newStatus === 'approved') setErdApproved(true);
        },
      )
      .subscribe();

    const tasksChannel = supabase
      .channel(`tasks-org-${orgId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'tasks',
          filter: `org_id=eq.${orgId}`,
        },
        () => {
          if (refetchTimerRef.current) clearTimeout(refetchTimerRef.current);
          refetchTimerRef.current = setTimeout(() => {
            void refetchTaskCounts();
          }, 300);
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(handoffChannel);
      void supabase.removeChannel(erdsChannel);
      void supabase.removeChannel(tasksChannel);
      if (refetchTimerRef.current) clearTimeout(refetchTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handoffId, orgId]);

  const isActivated = handoffStatus === 'active';

  return (
    <div className="border-t border-white/10 pt-3 mt-1">
      <button
        onClick={() => setIsOpen(v => !v)}
        className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-widest text-white/40 hover:text-white/60 transition-colors mb-2"
      >
        <span>{isOpen ? '▾' : '▸'}</span>
        Engineering Status
      </button>
      {isOpen && (
        <div className="space-y-0.5 pl-1">
          <MilestoneRow
            label="Handoff Activated"
            state={isActivated ? 'done' : 'pending'}
          />
          <MilestoneRow
            label="ERD Approved"
            state={erdApproved ? 'done' : isActivated ? 'active' : 'pending'}
          />
          <MilestoneRow
            label="Implementation Started"
            state={implementationStarted ? 'done' : erdApproved ? 'active' : 'pending'}
          />
          <MilestoneRow
            label="Tasks"
            state={
              featureComplete
                ? 'done'
                : implementationStarted
                ? 'active'
                : 'pending'
            }
            detail={`${tasksDone} of ${tasksTotal} complete`}
          />
          <MilestoneRow
            label="Feature Complete"
            state={featureComplete ? 'done' : 'pending'}
          />
        </div>
      )}
    </div>
  );
}
