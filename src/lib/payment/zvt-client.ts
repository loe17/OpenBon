import net from 'net';

/**
 * ZVT-Protokoll (ZVT 700-Serie) via TCP/IP, Standardports 20007 / 20002 / 40007.
 *
 * Aufbau einer ZVT-APDU: [CCRC] [APRC] [LEN] [DATA...]
 *   06 00  Registrierung
 *   06 01  Autorisierung (Zahlung mit Betrag)
 *   06 50  Kassenschnitt (End-of-Day)
 *   06 0F  Abschluss (Completion)
 *   04 0F  Status-Information (enthaelt Transaktionsdaten, Auth-Code, Belegnr.)
 *   04 FF  Zwischenstatus (Display-Meldung waehrend Kartenvorgang)
 *   80 00  Positive Quittung (ACK)
 *   84 xx  Negative Quittung / Abbruch (NACK)
 */
export const ZVT_CONTROL = {
  REGISTRATION: [0x06, 0x00],
  AUTHORISATION: [0x06, 0x01],
  END_OF_DAY: [0x06, 0x50],
  STATUS_ENQUIRY: [0x05, 0x01],
  COMPLETION: [0x06, 0x0f],
  STATUS_INFO: [0x04, 0x0f],
  INTERMEDIATE_STATUS: [0x04, 0xff],
  ACK: [0x80, 0x00],
  NACK: [0x84, 0x00],
} as const;

export function toBcd(value: number, byteLength: number): Buffer {
  const digits = String(Math.round(value)).padStart(byteLength * 2, '0');
  if (digits.length > byteLength * 2) {
    throw new Error(`Wert ${value} passt nicht in ${byteLength} BCD-Bytes`);
  }
  const out = Buffer.alloc(byteLength);
  for (let i = 0; i < byteLength; i++) {
    const hi = Number(digits[i * 2]);
    const lo = Number(digits[i * 2 + 1]);
    out[i] = (hi << 4) | lo;
  }
  return out;
}

export function fromBcd(buf: Buffer): number {
  let s = '';
  for (const byte of buf) {
    s += ((byte >> 4) & 0x0f).toString();
    s += (byte & 0x0f).toString();
  }
  return Number(s);
}

export function buildApdu(control: readonly number[], data: Buffer = Buffer.alloc(0)): Buffer {
  if (data.length > 254) {
    const header = Buffer.from([
      control[0],
      control[1],
      0xff,
      data.length & 0xff,
      (data.length >> 8) & 0xff,
    ]);
    return Buffer.concat([header, data]);
  }
  const header = Buffer.from([control[0], control[1], data.length]);
  return Buffer.concat([header, data]);
}

export function buildRegistration(password = '000000', configByte = 0xde): Buffer {
  const cleanPw = /^\d{1,6}$/.test(password) ? password : '000000';
  const data = Buffer.concat([
    toBcd(Number(cleanPw), 3),
    Buffer.from([configByte]),
    Buffer.from([0x09, 0x78]),
  ]);
  return buildApdu(ZVT_CONTROL.REGISTRATION, data);
}

export function buildAuthorisation(amountCents: number, receiptNumber?: number): Buffer {
  if (!Number.isFinite(amountCents) || amountCents <= 0) {
    throw new Error('ZVT-Autorisierung benötigt einen positiven Betrag in Cent');
  }
  const parts: Buffer[] = [Buffer.from([0x04]), toBcd(amountCents, 6)];
  parts.push(Buffer.from([0x49]), Buffer.from([0x09, 0x78]));
  if (receiptNumber !== undefined) {
    parts.push(Buffer.from([0x87]), toBcd(receiptNumber % 10000, 2));
  }
  return buildApdu(ZVT_CONTROL.AUTHORISATION, Buffer.concat(parts));
}

/** 06 50 Kassenschnitt (End-of-Day) mit 3-Byte BCD-Passwort */
export function buildEndOfDay(password = '000000'): Buffer {
  const cleanPw = /^\d{1,6}$/.test(password) ? password : '000000';
  return buildApdu(ZVT_CONTROL.END_OF_DAY, toBcd(Number(cleanPw), 3));
}

export function buildAck(): Buffer {
  return buildApdu(ZVT_CONTROL.ACK);
}

export interface ZvtFrame {
  control: [number, number];
  data: Buffer;
  totalLength: number;
}

export function parseFrames(buffer: Buffer): ZvtFrame[] {
  const frames: ZvtFrame[] = [];
  let offset = 0;
  while (offset + 3 <= buffer.length) {
    const control: [number, number] = [buffer[offset], buffer[offset + 1]];
    let len = buffer[offset + 2];
    let headerLen = 3;
    if (len === 0xff) {
      if (offset + 5 > buffer.length) break;
      len = buffer[offset + 3] | (buffer[offset + 4] << 8);
      headerLen = 5;
    }
    if (offset + headerLen + len > buffer.length) break;
    frames.push({
      control,
      data: buffer.subarray(offset + headerLen, offset + headerLen + len),
      totalLength: headerLen + len,
    });
    offset += headerLen + len;
  }
  return frames;
}

export function isControl(frame: ZvtFrame, control: readonly number[]): boolean {
  return frame.control[0] === control[0] && frame.control[1] === control[1];
}

export interface ZvtStatusInfoParsed {
  resultCode?: number;
  amountCents?: number;
  traceNumber?: string;
  receiptNumber?: string;
  terminalId?: string;
  authCode?: string;
}

/**
 * Parst die wichtigsten ZVT-BMP-Felder aus einer 04 0F Status-Information-APDU.
 */
export function parseStatusInfo(data: Buffer): ZvtStatusInfoParsed {
  const out: ZvtStatusInfoParsed = {};
  let i = 0;
  while (i < data.length) {
    const bmp = data[i++];
    if (bmp === 0x27 && i < data.length) {
      out.resultCode = data[i++];
    } else if (bmp === 0x04 && i + 6 <= data.length) {
      out.amountCents = fromBcd(data.subarray(i, i + 6));
      i += 6;
    } else if (bmp === 0x0b && i + 3 <= data.length) {
      out.traceNumber = String(fromBcd(data.subarray(i, i + 3))).padStart(6, '0');
      i += 3;
    } else if (bmp === 0x87 && i + 2 <= data.length) {
      out.receiptNumber = String(fromBcd(data.subarray(i, i + 2))).padStart(4, '0');
      i += 2;
    } else if (bmp === 0x29 && i + 4 <= data.length) {
      out.terminalId = String(fromBcd(data.subarray(i, i + 4))).padStart(8, '0');
      i += 4;
    } else if (bmp === 0x60 && i + 3 <= data.length) {
      out.authCode = String(fromBcd(data.subarray(i, i + 3))).padStart(6, '0');
      i += 3;
    } else if (bmp === 0x3b && i + 8 <= data.length) {
      out.authCode = data.subarray(i, i + 8).toString('ascii').replace(/\0/g, '').trim() || out.authCode;
      i += 8;
    } else if (bmp === 0x06 && i + 1 <= data.length) {
      // TLV-Container oder variable Laenge ueberspringen
      break;
    } else {
      // Unbekanntes BMP-Feld -> Fallback-Scan abbrechen
      break;
    }
  }
  if (!out.authCode) {
    out.authCode = extractAuthCode(data) ?? undefined;
  }
  return out;
}

/** Fallback: liest den Autorisierungscode (Tag 0x60, 3 Byte BCD) aus einem ZVT-Datenblock. */
export function extractAuthCode(data: Buffer): string | null {
  const idx = data.indexOf(0x60);
  if (idx === -1 || idx + 4 > data.length) return null;
  return String(fromBcd(data.subarray(idx + 1, idx + 4))).padStart(6, '0');
}

export interface ZvtTerminalConfig {
  host: string;
  port: number;
  password?: string;
  timeoutMs?: number;
}

export interface ZvtPaymentResult {
  success: boolean;
  authCode?: string;
  traceNumber?: string;
  receiptNumber?: string;
  terminalId?: string;
  amountCents?: number;
  error?: string;
  trace: string[];
}

export async function runZvtPayment(
  config: ZvtTerminalConfig,
  amountCents: number,
  receiptNumber?: number
): Promise<ZvtPaymentResult> {
  const trace: string[] = [];
  const timeoutMs = config.timeoutMs ?? 120000;

  return new Promise<ZvtPaymentResult>((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    let rx = Buffer.alloc(0);
    let authorisationSent = false;
    let lastStatusInfo: ZvtStatusInfoParsed = {};

    const finish = (result: ZvtPaymentResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(overallTimer);
      socket.destroy();
      resolve({ ...result, trace });
    };

    const overallTimer = setTimeout(() => {
      finish({ success: false, error: 'Zeitüberschreitung am Kartenterminal', trace });
    }, timeoutMs);
    overallTimer.unref?.();

    socket.setTimeout(timeoutMs);

    socket.connect(config.port, config.host, () => {
      trace.push(`Verbunden mit ${config.host}:${config.port}`);
      socket.write(buildRegistration(config.password ?? '000000'));
      trace.push('06 00 Registrierung gesendet');
    });

    socket.on('data', (chunk) => {
      rx = Buffer.concat([rx, chunk]);
      const frames = parseFrames(rx);
      let consumed = 0;
      for (const frame of frames) {
        consumed += frame.totalLength;
        const hex = `${frame.control[0].toString(16).padStart(2, '0')} ${frame.control[1]
          .toString(16)
          .padStart(2, '0')}`;

        if (isControl(frame, ZVT_CONTROL.ACK)) {
          trace.push(`${hex} ACK`);
          if (!authorisationSent) {
            authorisationSent = true;
            socket.write(buildAuthorisation(amountCents, receiptNumber));
            trace.push(`06 01 Autorisierung über ${(amountCents / 100).toFixed(2)} EUR gesendet`);
          }
          continue;
        }

        if (isControl(frame, ZVT_CONTROL.INTERMEDIATE_STATUS)) {
          trace.push(`${hex} Zwischenstatus`);
          socket.write(buildAck());
          continue;
        }

        if (isControl(frame, ZVT_CONTROL.STATUS_INFO)) {
          lastStatusInfo = { ...lastStatusInfo, ...parseStatusInfo(frame.data) };
          trace.push(
            `${hex} Status-Info (Auth=${lastStatusInfo.authCode || '-'}, Trace=${lastStatusInfo.traceNumber || '-'})`
          );
          socket.write(buildAck());
          continue;
        }

        if (isControl(frame, ZVT_CONTROL.COMPLETION)) {
          trace.push(`${hex} Zahlung erfolgt`);
          socket.write(buildAck());
          finish({
            success: true,
            authCode: lastStatusInfo.authCode || extractAuthCode(frame.data) || lastStatusInfo.traceNumber,
            traceNumber: lastStatusInfo.traceNumber,
            receiptNumber: lastStatusInfo.receiptNumber,
            terminalId: lastStatusInfo.terminalId,
            amountCents: lastStatusInfo.amountCents ?? amountCents,
            trace,
          });
          return;
        }

        if (frame.control[0] === 0x84) {
          trace.push(`${hex} Negative Quittung / Abbruch`);
          finish({ success: false, error: 'Zahlung am Terminal abgebrochen', trace });
          return;
        }

        trace.push(`${hex} (bestätigt)`);
        socket.write(buildAck());
      }
      rx = rx.subarray(consumed);
    });

    socket.on('timeout', () => {
      finish({ success: false, error: 'Terminal antwortet nicht (Timeout)', trace });
    });

    socket.on('error', (err: Error) => {
      finish({ success: false, error: err instanceof Error ? err.message : String(err), trace });
    });

    socket.on('close', () => {
      if (!settled) {
        finish({ success: false, error: 'Verbindung zum Kartenterminal unerwartet getrennt', trace });
      }
    });
  });
}

/** Fuehrt den taeglichen ZVT-Kassenschnitt (06 50) aus. */
export async function runZvtEndOfDay(
  config: ZvtTerminalConfig
): Promise<{ success: boolean; error?: string; trace: string[] }> {
  const trace: string[] = [];
  const timeoutMs = config.timeoutMs ?? 60000;

  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    let rx = Buffer.alloc(0);
    let eodSent = false;

    const finish = (res: { success: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      resolve({ ...res, trace });
    };

    const timer = setTimeout(() => {
      finish({ success: false, error: 'Zeitüberschreitung beim ZVT-Kassenschnitt' });
    }, timeoutMs);
    timer.unref?.();

    socket.setTimeout(timeoutMs);
    socket.connect(config.port, config.host, () => {
      trace.push(`Verbunden mit ${config.host}:${config.port}`);
      socket.write(buildRegistration(config.password ?? '000000'));
      trace.push('06 00 Registrierung gesendet');
    });

    socket.on('data', (chunk) => {
      rx = Buffer.concat([rx, chunk]);
      const frames = parseFrames(rx);
      let consumed = 0;
      for (const frame of frames) {
        consumed += frame.totalLength;
        const hex = `${frame.control[0].toString(16).padStart(2, '0')} ${frame.control[1]
          .toString(16)
          .padStart(2, '0')}`;

        if (isControl(frame, ZVT_CONTROL.ACK)) {
          trace.push(`${hex} ACK`);
          if (!eodSent) {
            eodSent = true;
            socket.write(buildEndOfDay(config.password ?? '000000'));
            trace.push('06 50 Kassenschnitt gesendet');
          }
          continue;
        }
        if (isControl(frame, ZVT_CONTROL.COMPLETION)) {
          trace.push(`${hex} Kassenschnitt abgeschlossen`);
          socket.write(buildAck());
          finish({ success: true });
          return;
        }
        if (frame.control[0] === 0x84) {
          trace.push(`${hex} Kassenschnitt abgelehnt`);
          finish({ success: false, error: 'Terminal hat den Kassenschnitt abgelehnt' });
          return;
        }
        trace.push(`${hex} (bestätigt)`);
        socket.write(buildAck());
      }
      rx = rx.subarray(consumed);
    });

    socket.on('timeout', () => finish({ success: false, error: 'Terminal antwortet nicht (Timeout)' }));
    socket.on('error', (err) => finish({ success: false, error: err.message }));
    socket.on('close', () => {
      if (!settled) finish({ success: false, error: 'Verbindung zum Terminal getrennt' });
    });
  });
}

export async function probeZvtTerminal(config: ZvtTerminalConfig): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(config.timeoutMs ?? 2500);
    const done = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.connect(config.port, config.host, () => done(true));
    socket.on('error', () => done(false));
    socket.on('timeout', () => done(false));
  });
}
