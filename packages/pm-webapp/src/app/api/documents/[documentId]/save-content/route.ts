import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase/server';
import { getUser } from '@/lib/auth';

export async function POST(
  req: NextRequest,
  { params }: { params: { documentId: string } },
) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { documentId } = params;
  const body = await req.json();
  const { artifactType, content } = body as {
    artifactType: 'erd' | 'spec';
    content: string;
  };

  if (artifactType !== 'erd' && artifactType !== 'spec') {
    return NextResponse.json({ error: 'Invalid artifactType' }, { status: 400 });
  }

  const supabase = createServerClient();

  if (artifactType === 'erd') {
    // Fetch ERD and join to project to get org_id for membership check
    const { data: erd, error: erdError } = await supabase
      .from('erds')
      .select('id, project_id, projects(org_id)')
      .eq('id', documentId)
      .maybeSingle();

    if (erdError || !erd) {
      return NextResponse.json({ error: 'ERD not found' }, { status: 404 });
    }

    const orgId = (erd.projects as unknown as { org_id: string } | null)?.org_id;
    if (!orgId) {
      return NextResponse.json({ error: 'Could not resolve org' }, { status: 500 });
    }

    const { data: membership } = await supabase
      .from('team_members')
      .select('org_id')
      .eq('user_id', user.id)
      .eq('org_id', orgId)
      .maybeSingle();

    if (!membership) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { error: updateError } = await supabase
      .from('erds')
      .update({ content_dsv: content })
      .eq('id', documentId);

    if (updateError) {
      return NextResponse.json({ error: updateError.message }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  }

  // artifactType === 'spec'
  const { data: spec, error: specError } = await supabase
    .from('specs')
    .select('id, erd_id, erds(project_id, projects(org_id))')
    .eq('id', documentId)
    .maybeSingle();

  if (specError || !spec) {
    return NextResponse.json({ error: 'Spec not found' }, { status: 404 });
  }

  const erd = spec.erds as unknown as { project_id: string; projects: { org_id: string } | null } | null;
  const orgId = erd?.projects?.org_id;
  if (!orgId) {
    return NextResponse.json({ error: 'Could not resolve org' }, { status: 500 });
  }

  const { data: membership } = await supabase
    .from('team_members')
    .select('org_id')
    .eq('user_id', user.id)
    .eq('org_id', orgId)
    .maybeSingle();

  if (!membership) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { error: updateError } = await supabase
    .from('specs')
    .update({ content_dsv: content })
    .eq('id', documentId);

  if (updateError) {
    return NextResponse.json({ error: updateError.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
