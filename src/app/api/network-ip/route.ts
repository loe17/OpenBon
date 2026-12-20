import { NextResponse } from 'next/server';
import os from 'os';
import { requireApiAuth } from '@/lib/api-guard';

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, ['ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const interfaces = os.networkInterfaces();
    const port = process.env.PORT || '3000';
    let localIp = '127.0.0.1';

    const candidates: string[] = [];
    for (const name of Object.keys(interfaces)) {
      const ifaceList = interfaces[name];
      if (!ifaceList) continue;
      for (const iface of ifaceList) {
        if (!iface.internal && iface.family === 'IPv4') {
          candidates.push(iface.address);
        }
      }
    }
    localIp =
      candidates.find((ip) => ip.startsWith('192.168.') || ip.startsWith('10.')) ||
      candidates[0] ||
      '127.0.0.1';

    const httpsPort = process.env.HTTPS_PORT || '3443';
    const portSuffix = port === '80' ? '' : `:${port}`;
    const httpsPortSuffix = httpsPort === '443' ? '' : `:${httpsPort}`;

    return NextResponse.json({
      ip: localIp,
      port,
      httpsPort,
      ipBaseUrl: `http://${localIp}${portSuffix}`,
      localDomainUrl: `http://openbon.local${portSuffix}`,
      baseUrl: `http://${localIp}${portSuffix}`,
      httpsBaseUrl: `https://${localIp}${httpsPortSuffix}`,
      httpsDomainUrl: `https://openbon.local${httpsPortSuffix}`,
      hostName: os.hostname(),
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
