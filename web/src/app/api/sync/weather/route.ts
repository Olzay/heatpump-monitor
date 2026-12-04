import { NextResponse } from 'next/server';
import { exec } from 'child_process';
import { promisify } from 'util';
import path from 'path';

const execAsync = promisify(exec);

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST() {
  try {
    const projectRoot = path.join(process.cwd(), '..');
    
    const { stdout, stderr } = await execAsync(
      'node --env-file=.env daikin.mjs weather',
      { 
        cwd: projectRoot,
        timeout: 30000,
      }
    );
    
    return NextResponse.json({
      success: true,
      message: 'Weather sync completed successfully',
      output: stdout,
      warnings: stderr || undefined,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('Weather sync error:', message);
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}
