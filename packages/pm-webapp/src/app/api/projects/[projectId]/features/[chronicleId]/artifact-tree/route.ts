import { NextRequest, NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { createServerClient } from '@/lib/supabase/server';
import { loadFeatureArtifacts } from '@/lib/features/loadFeatureArtifacts';
import type { SoftClaim } from '@/lib/types';

interface ArtifactTreeResponse {
  chronicle: { id: string; title: string; status: string };
  prd: { id: string; title: string; status: string; version: string | null } | null;
  erd: { id: string; title: string; status: string } | null;
  specs: Array<{ id: string; title: string; status: string }>;
  tasks: { total: number; done: number };
  softClaims: SoftClaim[];
}

export async function GET(
  _req: NextRequest,
  { params }: { params: { projectId: string; chronicleId: string } },
) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { projectId, chronicleId } = params;

  const artifacts = await loadFeatureArtifacts(projectId, chronicleId);
  if (!artifacts) {
    return NextResponse.json({ error: 'Chronicle not found' }, { status: 404 });
  }

  // Verify org membership
  const supabase = createServerClient();
  const { data: membership } = await supabase
    .from('team_members')
    .select('id')
    .eq('user_id', user.id)
    .eq('org_id', artifacts.chronicle.org_id)
    .maybeSingle();

  if (!membership) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const response: ArtifactTreeResponse = {
    chronicle: {
      id: artifacts.chronicle.id,
      title: artifacts.chronicle.title,
      status: artifacts.chronicle.status,
    },
    prd: artifacts.prd
      ? {
          id: artifacts.prd.id,
          title: artifacts.prd.title,
          status: artifacts.prd.status,
          version: artifacts.prd.version ?? null,
        }
      : null,
    erd: artifacts.erd
      ? { id: artifacts.erd.id, title: artifacts.erd.title, status: artifacts.erd.status }
      : null,
    specs: artifacts.specs.map(s => ({ id: s.id, title: s.title, status: s.status })),
    tasks: artifacts.tasks,
    softClaims: artifacts.softClaims,
  };

  return NextResponse.json(response);
}
