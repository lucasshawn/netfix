import { NextResponse } from 'next/server';
import { getCollector } from '@/lib/collector/service';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const forceScan = searchParams.get('rescan') === '1';
  const collector = getCollector();
  const snapshot = await collector.collectTick(forceScan);
  return NextResponse.json(snapshot);
}
