import { NextResponse } from 'next/server';
import { poll } from '@/lib/daikin';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST() {
  try {
    const result = await poll();

    if (result.success) {
      return NextResponse.json({
        success: true,
        message: 'Poll completed successfully',
        summary: result.summary,
        warnings: result.warnings,
      });
    } else {
      return NextResponse.json(
        { success: false, error: result.error },
        { status: 500 }
      );
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('Poll error:', message);
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}
