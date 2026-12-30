import { NextResponse } from 'next/server';
import { connection } from 'next/server';
import { checkClinicalCoreHealth } from '@/lib/clinical-core-client';

export async function GET() {
  try {
    await connection();
  } catch {
    // Direct invocation in bun test runs outside Next.js AsyncLocalStorage
  }

  const health = await checkClinicalCoreHealth();
  return NextResponse.json(
    {
      status: health.status,
      dependencies: health.dependencies ?? {},
    },
    { status: 200 }
  );
}
