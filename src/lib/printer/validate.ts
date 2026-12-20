/**
 * M4.2 Validierung von Drucker-Zieladressen.
 *
 * Raw-TCP-Dispatch (ESC/POS auf Port 9100) und lokale USB-Geraetepfade werden
 * strikt geprueft, um SSRF ins Internet sowie beliebige Dateisystem-Schreibzugriffe
 * (z. B. Path-Traversal `/dev/usb/lp0/../../etc/...` oder arbitrary UNC-Pfade)
 * zu verhindern.
 *
 * Not-Aus fuer Sonderfaelle (z. B. Tunnel-gespiegelte Druckserver):
 *   PRINTERS_ALLOW_ANY_IP=1
 */
const PUBLIC_IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const LOCAL_USB_DEVICE_RE = /^\/dev\/usb\/lp[0-9]{1,2}$/;
const LOCAL_SERIAL_DEVICE_RE = /^\/dev\/(?:tty(?:USB|ACM)[0-9]{1,2}|lp[0-9]{1,2})$/;
const WINDOWS_COM_RE = /^COM([1-9][0-9]?)$/i;
const LOCAL_LAN_HOSTNAME_RE =
  /^(?:localhost|[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.(?:local|lan|home|internal|arpa|fritz\.box))?)$/i;
const SAFE_HOSTNAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,250}[A-Za-z0-9])?$/;

export interface PrinterAddressResult {
  ok: boolean;
  ip: string;
  port: number;
  error?: string;
}

function octetsOf(ip: string): number[] | null {
  const match = PUBLIC_IPV4_RE.exec(ip.trim());
  if (!match) return null;
  const octets = [match[1], match[2], match[3], match[4]].map(Number);
  if (octets.some((o) => o > 255)) return null;
  return octets;
}

export function isPrivateOrLocalIPv4(ip: string): boolean {
  const octets = octetsOf(ip);
  if (!octets) return false;
  const [a, b] = octets;

  if (a === 10 || a === 127) return true; // RFC1918 / Loopback
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  // Link-Local (169.254.0.0/16, insb. Cloud-Metadaten 169.254.169.254) bewusst NICHT freigegeben (SSRF-Schutz)
  return false;
}

export function isAllowedUsbOrSerialPath(pathStr: string): boolean {
  const trimmed = pathStr.trim();
  if (trimmed.includes('..')) return false;
  return (
    LOCAL_USB_DEVICE_RE.test(trimmed) ||
    LOCAL_SERIAL_DEVICE_RE.test(trimmed) ||
    WINDOWS_COM_RE.test(trimmed)
  );
}

export function validatePrinterAddress(
  rawIp: unknown,
  rawPort: unknown,
  fallbackIp = '127.0.0.1'
): PrinterAddressResult {
  let ip = typeof rawIp === 'string' ? rawIp.trim() : '';
  if (!ip) ip = fallbackIp;

  const allowAny = process.env.PRINTERS_ALLOW_ANY_IP === '1';

  // Explizite Relay- / USB-Server-Kennungen
  const upper = ip.toUpperCase();
  if (upper === 'WEB_RELAY' || upper === 'USB_SERVER' || /^RELAY(?:[:_-][A-Z0-9_-]{1,32})?$/.test(upper)) {
    return { ok: true, ip, port: Number(rawPort) || 0 };
  }

  // Strikt validierte lokale USB-/Seriell-Geraetepfade (kein "..", keine UNC-Pfade)
  if (ip.startsWith('/dev/') || /^COM/i.test(ip) || ip.startsWith('\\')) {
    if (!isAllowedUsbOrSerialPath(ip)) {
      return {
        ok: false,
        ip,
        port: Number(rawPort) || 0,
        error:
          'Ungültiger USB-/Gerätepfad. Erlaubt sind ausschließlich /dev/usb/lp0..99, /dev/ttyUSB0..99, /dev/ttyACM0..99, /dev/lp0..99 oder COM1..COM99.',
      };
    }
    return { ok: true, ip, port: Number(rawPort) || 0 };
  }

  const octets = octetsOf(ip);
  if (octets) {
    if (!allowAny && !isPrivateOrLocalIPv4(ip)) {
      return {
        ok: false,
        ip,
        port: Number(rawPort) || 9100,
        error:
          'Öffentliche oder Link-Local IP-Adressen sind als Druckerziel nicht erlaubt. Nur LAN-Bereiche (10.x, 172.16-31.x, 192.168.x), Loopback oder USB (/dev/usb/lp0).',
      };
    }
  } else {
    const validHost = allowAny ? SAFE_HOSTNAME_RE.test(ip) : LOCAL_LAN_HOSTNAME_RE.test(ip);
    if (!validHost) {
      return {
        ok: false,
        ip,
        port: Number(rawPort) || 9100,
        error:
          'Ungültige Druckeradresse. Erlaubt sind private LAN-IPs, lokale mDNS-/LAN-Hostnamen (*.local, *.lan, *.fritz.box, localhost) oder lokale USB-Pfade (/dev/usb/lp0).',
      };
    }
  }

  let port = parseInt(String(rawPort ?? 9100), 10);
  if (!Number.isFinite(port)) port = 9100;
  if (port < 1 || port > 65535) {
    return { ok: false, ip, port, error: 'Drucker-Port muss zwischen 1 und 65535 liegen.' };
  }

  return { ok: true, ip, port };
}

/** Subnetz-Prefix (z. B. "192.168.4") streng validieren. */
export function isValidSubnetPrefix(prefix: string): boolean {
  const parts = String(prefix).split('.');
  if (parts.length !== 3) return false;
  return parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255);
}
