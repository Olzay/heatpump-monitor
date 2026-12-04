/**
 * Stateless proxy for Daikin API requests.
 * 
 * This proxy:
 * - Forwards requests to Daikin API to avoid CORS issues
 * - Does NOT store any credentials or data
 * - Does NOT log sensitive information
 * 
 * In production, this could be deployed as a Cloudflare Worker
 * or similar edge function for better performance and lower cost.
 */

import { NextRequest, NextResponse } from 'next/server';

interface ProxyRequest {
  url: string;
  method: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
}

// Allowed URL patterns for security
const ALLOWED_PATTERNS = [
  /^https:\/\/idp\.onecta\.daikineurope\.com\//,
  /^https:\/\/api\.onecta\.daikineurope\.com\//,
];

export async function POST(request: NextRequest) {
  try {
    const proxyRequest: ProxyRequest = await request.json();
    
    // Validate URL
    const isAllowed = ALLOWED_PATTERNS.some(pattern => pattern.test(proxyRequest.url));
    if (!isAllowed) {
      return NextResponse.json(
        { error: 'URL not allowed' },
        { status: 403 }
      );
    }

    // Forward the request
    const fetchOptions: RequestInit = {
      method: proxyRequest.method,
      headers: proxyRequest.headers,
    };

    if (proxyRequest.body && proxyRequest.method === 'POST') {
      fetchOptions.body = proxyRequest.body;
    }

    const response = await fetch(proxyRequest.url, fetchOptions);
    
    // Get response data
    let data: unknown;
    const contentType = response.headers.get('content-type');
    if (contentType?.includes('application/json')) {
      data = await response.json();
    } else {
      data = await response.text();
    }

    // Extract relevant headers
    const relevantHeaders: Record<string, string> = {};
    for (const [key, value] of response.headers) {
      if (key.toLowerCase().startsWith('x-ratelimit') || key.toLowerCase() === 'retry-after') {
        relevantHeaders[key] = value;
      }
    }

    return NextResponse.json({
      status: response.status,
      data,
      headers: relevantHeaders,
    });

  } catch (error) {
    console.error('Proxy error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Proxy request failed' },
      { status: 500 }
    );
  }
}
