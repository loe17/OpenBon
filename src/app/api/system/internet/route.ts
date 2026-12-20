import { NextResponse } from 'next/server';
import { checkInternetConnectivity } from '@/lib/internet-monitor';
import { requireApiAuth } from '@/lib/api-guard';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, ['ADMIN']);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(req.url);
  const force = searchParams.get('force') === 'true';

  const status = await checkInternetConnectivity(force);
  return NextResponse.json(status);
}
