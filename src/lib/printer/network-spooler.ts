import net from 'net';
import fs from 'fs';
import { EventEmitter } from 'events';
import { EscPosBuilder } from './escpos-builder';
import { TicketData, VirtualTicketRecord } from './types';
import { isAllowedUsbOrSerialPath } from './validate';
import prisma from '../db';

interface SpoolJob {
  id: string;
  dbJobId?: string;
  printerId: string;
  printGroupId?: string | null;
  printerName: string;
  printerIp: string;
  printerPort: number;
  isVirtual: boolean;
  paperWidth: number;
  ticketData: TicketData;
  retries: number;
  createdAt: Date;
  lengthMm?: number;
  ticketType?: string;
  visitedPrinterIds: Set<string>;
}

/**
 * Maskiert sensible Werte (z. B. Klartext-PINs oder Einmal-Passwoerter auf
 * Login-Zetteln), bevor sie in PrintJob.rawPayload oder dem virtuellen
 * Druckermonitor abgelegt werden.
 */
export function redactSensitivePrintText(text: string): string {
  if (!text) return text;
  return text
    .replace(/(\b(?:PIN|Admin-PIN|Kellner-PIN|Kassen-PIN|Passwort|Password|Token)\s*[:=]\s*)([A-Za-z0-9._-]{3,})/gi, '$1••••')
    .replace(/(\bpin=)([^&\s]+)/gi, '$1••••');
}

function redactTicketDataForStorage(ticketData: TicketData & { __itemIds?: string[] }): TicketData & { __itemIds?: string[] } {
  return {
    ...ticketData,
    title: ticketData.title ? redactSensitivePrintText(ticketData.title) : ticketData.title,
    footerText: ticketData.footerText ? redactSensitivePrintText(ticketData.footerText) : ticketData.footerText,
    items: Array.isArray(ticketData.items)
      ? ticketData.items.map((item) => ({
          ...item,
          name: redactSensitivePrintText(item.name),
          customizationText: item.customizationText
            ? redactSensitivePrintText(item.customizationText)
            : item.customizationText,
        }))
      : [],
  };
}

class NetworkSpooler {
  /** Pro-Drucker Warteschlangen: ein haengender Drucker blockiert niemals andere Stationen. */
  private queues: Map<string, SpoolJob[]> = new Map();
  private processingPrinters: Set<string> = new Set();
  /** Verhindert, dass ein zweiter Aufruf dieselben Jobs erneut einreiht (Doppeldruck). */
  private recoveryRunning = false;
  /** Tracker fuer Drucker mit ausgeloestem Papier-Vorwarnhebel (Countdown bis zum Stopp-Ticket) */
  private nearEndTrackers: Map<string, { remainingMm: number; stopTicketSent: boolean }> = new Map();

  constructor() {
    void this.recoverPendingJobs();
  }

  private getPrinterQueue(printerId: string): SpoolJob[] {
    let q = this.queues.get(printerId);
    if (!q) {
      q = [];
      this.queues.set(printerId, q);
    }
    return q;
  }

  private hasQueuedDbJob(dbJobId: string): boolean {
    for (const q of this.queues.values()) {
      if (q.some((item) => item.dbJobId === dbJobId)) return true;
    }
    return false;
  }

  public async printTicket(
    printer: { id: string; name: string; ipAddress: string; port: number; isVirtual: boolean; paperWidth: number },
    ticketData: TicketData,
    options?: { orderId?: string; printGroupId?: string; itemIds?: string[] }
  ): Promise<{ success: boolean; isVirtual: boolean; jobId?: string; error?: string }> {
    const payloadWithIds = { ...ticketData, __itemIds: options?.itemIds || [] };
    const built = EscPosBuilder.buildTicket(payloadWithIds, printer.paperWidth || 80);
    const lengthMm = built.lengthMm;

    let dbJob = null;
    try {
      dbJob = await prisma.printJob.create({
        data: {
          printerId: printer.id,
          printGroupId: options?.printGroupId || null,
          orderId: options?.orderId || null,
          title: redactSensitivePrintText(ticketData.title || 'Bon'),
          ticketType: 'TICKET',
          lengthMm,
          rawPayload: JSON.stringify(redactTicketDataForStorage(payloadWithIds)),
          status: printer.isVirtual ? 'PRINTED' : 'PENDING',
          attempts: 0,
          printedAt: printer.isVirtual ? new Date() : null,
        },
      });
    } catch (err) {
      console.error(
        '[SPOOLER] PrintJob-DB-Write fehlgeschlagen, Memory-Fallback (geht bei Crash verloren):',
        err instanceof Error ? err.message : err
      );
    }

    const job: SpoolJob = {
      id: dbJob?.id || Math.random().toString(36).substring(2, 9),
      dbJobId: dbJob?.id,
      printerId: printer.id,
      printGroupId: options?.printGroupId || null,
      printerName: printer.name,
      printerIp: printer.ipAddress,
      printerPort: printer.port || 9100,
      isVirtual: printer.isVirtual,
      paperWidth: printer.paperWidth || 80,
      ticketData,
      retries: 0,
      createdAt: new Date(),
      lengthMm,
      ticketType: 'TICKET',
      visitedPrinterIds: new Set([printer.id]),
    };

    if (printer.isVirtual) {
      const res = await this.processVirtualPrint(job);
      if (printer.id) {
        await prisma.printer
          .update({
            where: { id: printer.id },
            data: { totalPaperMm: { increment: lengthMm } },
          })
          .catch(() => null);
      }
      if (options?.itemIds && options.itemIds.length > 0) {
        await prisma.orderItem
          .updateMany({
            where: { id: { in: options.itemIds }, printStatus: { not: 'PRINTED' } },
            data: { printStatus: 'PRINTED' },
          })
          .catch(() => null);
      } else if (options?.orderId) {
        await prisma.orderItem
          .updateMany({
            where: { orderId: options.orderId, printStatus: { not: 'PRINTED' } },
            data: { printStatus: 'PRINTED' },
          })
          .catch(() => null);
      }
      return { success: res.success, isVirtual: true, jobId: job.id };
    } else {
      this.getPrinterQueue(printer.id).push(job);
      void this.processPrinterQueue(printer.id);
      return { success: false, isVirtual: false, jobId: job.id, error: 'PENDING' };
    }
  }

  public async sendRawBuffer(
    printer: { id?: string; name: string; ipAddress: string; port: number; isVirtual: boolean; paperWidth?: number; connectionType?: string | null; relayStation?: string | null },
    rawBuffer: Buffer,
    textRepresentation?: string,
    meta?: { lengthMm?: number; ticketType?: string }
  ): Promise<{ success: boolean; isVirtual: boolean; error?: string }> {
    const safeText = textRepresentation ? redactSensitivePrintText(textRepresentation) : undefined;
    const lengthMm = meta?.lengthMm ?? Math.max(15, Math.round((safeText || '').split('\n').length * 3.75 + 15));

    const onPrintSuccess = async () => {
      if (printer.id) {
        const updated = await prisma.printer
          .update({
            where: { id: printer.id },
            data: { totalPaperMm: { increment: lengthMm } },
          })
          .catch(() => null);

        if (global.io && updated) {
          global.io.emit('printer:paper_updated', {
            printerId: printer.id,
            totalPaperMm: updated.totalPaperMm,
          });
        }

        await prisma.printJob
          .create({
            data: {
              printerId: printer.id,
              title: meta?.ticketType || 'Druckauftrag',
              ticketType: meta?.ticketType || 'RAW',
              lengthMm,
              rawPayload: safeText || '[ESC/POS Raw]',
              status: 'PRINTED',
              attempts: 1,
              printedAt: new Date(),
            },
          })
          .catch(() => null);

        this.checkNearEndCountdownAndTriggerStop(printer.id, printer.name, printer.paperWidth || 80, lengthMm);
      }
    };

    const record: VirtualTicketRecord = {
      id: Math.random().toString(36).substring(2, 11),
      printerName: printer.name,
      printerIp: printer.ipAddress,
      ticketData: { title: meta?.ticketType || 'Druckauftrag', items: [] },
      rawText: safeText || '[ESC/POS Binärdaten]',
      printedAt: new Date().toISOString(),
    };

    if (!global.virtualPrinterHistory) global.virtualPrinterHistory = [];
    if (!global.virtualPrinterHistory.some((r) => r.id === record.id)) {
      global.virtualPrinterHistory.unshift(record);
      if (global.virtualPrinterHistory.length > 100) global.virtualPrinterHistory.pop();

      if (global.io) {
        global.io.emit('virtual_printer:new_ticket', record);
      }
    }

    if (printer.isVirtual) {
      await onPrintSuccess();
      return { success: true, isVirtual: true };
    }

    const upperIp = printer.ipAddress.toUpperCase();
    const isWebRelay =
      printer.connectionType === 'WEB_RELAY' || upperIp === 'WEB_RELAY' || upperIp.startsWith('RELAY');

    if (isWebRelay) {
      const dbPrinter = printer.id
        ? await prisma.printer.findUnique({ where: { id: printer.id } }).catch(() => null)
        : null;
      try {
        await this.dispatchWebRelay(
          dbPrinter || printer,
          {
            id: record.id,
            printerId: printer.id || 'virtual',
            printerName: printer.name,
            printerIp: printer.ipAddress,
            printerPort: printer.port || 9100,
            isVirtual: false,
            paperWidth: printer.paperWidth || 80,
            ticketData: record.ticketData,
            retries: 0,
            createdAt: new Date(),
            lengthMm,
            visitedPrinterIds: new Set([printer.id || 'virtual']),
          },
          rawBuffer
        );
        await onPrintSuccess();
        return { success: true, isVirtual: false };
      } catch (err: unknown) {
        return { success: false, isVirtual: false, error: err instanceof Error ? err.message : String(err) };
      }
    }

    const isUsb =
      printer.connectionType === 'USB_SERVER' ||
      printer.ipAddress.startsWith('/dev/') ||
      /^COM\d+$/i.test(printer.ipAddress);

    if (isUsb) {
      if (!isAllowedUsbOrSerialPath(printer.ipAddress)) {
        return { success: false, isVirtual: false, error: `Ungültiger USB-Gerätepfad: ${printer.ipAddress}` };
      }
      const portPath = /^COM\d+$/i.test(printer.ipAddress) ? `\\\\.\\${printer.ipAddress}` : printer.ipAddress;
      return new Promise((resolve) => {
        try {
          fs.writeFile(portPath, rawBuffer, async (err) => {
            if (err) {
              resolve({ success: false, isVirtual: false, error: `USB-Fehler: ${err.message}` });
            } else {
              await onPrintSuccess();
              resolve({ success: true, isVirtual: false });
            }
          });
        } catch (err: unknown) {
          resolve({
            success: false,
            isVirtual: false,
            error: err instanceof Error ? err.message : 'USB-Gerätefehler',
          });
        }
      });
    }

    try {
      await this.writeTcpBufferWithFlush(printer.ipAddress, printer.port || 9100, rawBuffer, (buf) => {
        if (buf.length > 0 && printer.id) {
          const b = buf[0];
          const isNearEnd = (b & 0x0c) !== 0;
          const isEmpty = (b & 0x60) !== 0;
          const sensorState = isEmpty ? 'EMPTY' : isNearEnd ? 'NEAR_END' : 'OK';
          void this.handlePrinterSensorUpdate(
            printer.id,
            printer.name,
            printer.paperWidth || 80,
            isNearEnd,
            sensorState
          );
        }
      });
      await onPrintSuccess();
      return { success: true, isVirtual: false };
    } catch (err: unknown) {
      return {
        success: false,
        isVirtual: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  /**
   * Sendet Bytes sauber ueber TCP, ruft client.end() auf und wartet kurz auf
   * 'finish' / Papier-Status-Byte, bevor das Socket abgebaut wird.
   */
  private writeTcpBufferWithFlush(
    host: string,
    port: number,
    rawBuffer: Buffer,
    onSensorData?: (buf: Buffer) => void,
    timeoutMs = 2500
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const client = new net.Socket();
      client.setNoDelay(true);
      client.setTimeout(timeoutMs);

      let settled = false;
      let finishGuard: NodeJS.Timeout | null = null;
      const done = (err?: Error) => {
        if (settled) return;
        settled = true;
        if (finishGuard) clearTimeout(finishGuard);
        try {
          client.destroy();
        } catch {}
        if (err) reject(err);
        else resolve();
      };

      client.connect(port, host, () => {
        if (onSensorData) {
          try {
            client.write(Buffer.from([0x10, 0x04, 0x04]));
          } catch {}
        }

        client.write(rawBuffer, (writeErr) => {
          if (writeErr) {
            done(writeErr);
            return;
          }
          client.end();
          // Kurz auf Flush/Sensor-Antwort warten, ohne lange zu blockieren
          finishGuard = setTimeout(() => done(), onSensorData ? 220 : 120);
        });
      });

      if (onSensorData) {
        client.on('data', (buf) => {
          onSensorData(buf);
        });
      }

      client.on('close', (hadError) => {
        if (!hadError) done();
      });

      client.on('error', (err) => {
        done(err);
      });

      client.on('timeout', () => {
        done(new Error(`Drucker-Timeout bei Verbindung zu ${host}:${port}`));
      });
    });
  }

  private async processVirtualPrint(job: SpoolJob): Promise<{ success: boolean; isVirtual: boolean }> {
    const safeTicket = redactTicketDataForStorage(job.ticketData);
    const { textRepresentation } = EscPosBuilder.buildTicket(safeTicket, job.paperWidth);

    const record: VirtualTicketRecord = {
      id: job.id,
      printerName: job.printerName,
      printerIp: job.printerIp,
      ticketData: safeTicket,
      rawText: redactSensitivePrintText(textRepresentation),
      printedAt: new Date().toISOString(),
    };

    if (!global.virtualPrinterHistory) global.virtualPrinterHistory = [];

    if (!global.virtualPrinterHistory.some((r) => r.id === record.id)) {
      global.virtualPrinterHistory.unshift(record);
      if (global.virtualPrinterHistory.length > 100) {
        global.virtualPrinterHistory.pop();
      }

      if (global.io) {
        global.io.emit('virtual_printer:new_ticket', record);
      }
    }

    return { success: true, isVirtual: true };
  }

  private async processPrinterQueue(printerId: string): Promise<void> {
    if (this.processingPrinters.has(printerId)) return;
    const queue = this.queues.get(printerId);
    if (!queue || queue.length === 0) return;

    this.processingPrinters.add(printerId);
    const job = queue.shift();
    if (!job) {
      this.processingPrinters.delete(printerId);
      return;
    }

    try {
      if (job.isVirtual) {
        await this.processVirtualPrint(job);
      } else {
        await this.sendToRawSocket(job);
        await this.processVirtualPrint(job);
      }

      if (job.printerId) {
        const length = job.lengthMm || 60;
        const updated = await prisma.printer
          .update({
            where: { id: job.printerId },
            data: { totalPaperMm: { increment: length } },
          })
          .catch(() => null);

        if (global.io && updated) {
          global.io.emit('printer:paper_updated', {
            printerId: job.printerId,
            totalPaperMm: updated.totalPaperMm,
          });
        }

        this.checkNearEndCountdownAndTriggerStop(job.printerId, job.printerName, job.paperWidth, length);
      }

      let orderId: string | null = null;
      let printGroupId: string | null = job.printGroupId ?? null;
      let updatedRaw: string | null = null;
      if (job.dbJobId) {
        const updated = await prisma.printJob
          .update({
            where: { id: job.dbJobId },
            data: { status: 'PRINTED', printedAt: new Date() },
          })
          .catch(() => null);
        orderId = (updated as { orderId?: string | null } | null)?.orderId ?? null;
        printGroupId = (updated as { printGroupId?: string | null } | null)?.printGroupId ?? printGroupId;
        updatedRaw = (updated as { rawPayload?: string | null } | null)?.rawPayload ?? null;
      }

      try {
        const parsed = JSON.parse(updatedRaw || '{}') as { __itemIds?: string[] };
        const ids = Array.isArray(parsed.__itemIds) ? parsed.__itemIds.filter((x) => typeof x === 'string') : [];
        if (ids.length > 0) {
          await prisma.orderItem
            .updateMany({ where: { id: { in: ids }, printStatus: { not: 'PRINTED' } }, data: { printStatus: 'PRINTED' } })
            .catch(() => null);
        } else if (orderId) {
          await prisma.orderItem
            .updateMany({ where: { orderId, printStatus: { not: 'PRINTED' } }, data: { printStatus: 'PRINTED' } })
            .catch(() => null);
        }
      } catch {}

      if (global.io) {
        global.io.emit('print:acked', {
          jobId: job.id,
          dbJobId: job.dbJobId || null,
          printerId: job.printerId,
          printerName: job.printerName,
          orderId,
          printGroupId,
        });
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error(`[ERROR] Fehler beim Drucken auf ${job.printerName} (${job.printerIp}):`, errMsg);

      if (job.retries < 2) {
        job.retries++;
        queue.unshift(job);
      } else {
        let fallbackHandled = false;
        try {
          const printGroup = job.printGroupId
            ? await prisma.printGroup.findUnique({ where: { id: job.printGroupId } })
            : await prisma.printGroup.findFirst({
                where: { printerId: job.printerId, fallbackPrinterId: { not: null } },
              });

          const fallbackId = printGroup?.fallbackPrinterId;
          // Zyklus-Erkennung: bereits besuchte Drucker nie erneut ansteuern
          if (fallbackId && !job.visitedPrinterIds.has(fallbackId)) {
            const fallbackPrinter = await prisma.printer.findUnique({
              where: { id: fallbackId, isActive: true },
            });

            if (fallbackPrinter) {
              const originalPrinterName = job.printerName;
              console.warn(
                `[FALLBACK] Leite Druckjob von ${originalPrinterName} auf Ersatzdrucker ${fallbackPrinter.name} (${fallbackPrinter.ipAddress}) um.`
              );
              job.visitedPrinterIds.add(fallbackPrinter.id);
              job.printerId = fallbackPrinter.id;
              job.printerName = `${fallbackPrinter.name} (Ersatz)`;
              job.printerIp = fallbackPrinter.ipAddress;
              job.printerPort = fallbackPrinter.port || 9100;
              job.isVirtual = fallbackPrinter.isVirtual;
              job.paperWidth = fallbackPrinter.paperWidth || 80;
              if (!job.ticketData.title?.startsWith('[ERSATZ]')) {
                job.ticketData = { ...job.ticketData, title: `[ERSATZ] ${job.ticketData.title || 'BON'}` };
              }
              job.retries = 0;

              if (global.io) {
                global.io.emit('printer:fallback_rerouted', {
                  originalPrinterName,
                  fallbackPrinterName: fallbackPrinter.name,
                  jobId: job.id,
                });
              }

              this.getPrinterQueue(fallbackPrinter.id).unshift(job);
              setTimeout(() => void this.processPrinterQueue(fallbackPrinter.id), 30);
              fallbackHandled = true;
            }
          }
        } catch {}

        if (!fallbackHandled) {
          let failedOrderId: string | null = null;
          let failedRaw: string | null = null;
          if (job.dbJobId) {
            const updated = await prisma.printJob
              .update({
                where: { id: job.dbJobId },
                data: {
                  status: 'FAILED',
                  attempts: job.retries + 1,
                  lastError: errMsg,
                },
              })
              .catch(() => null);
            failedOrderId = (updated as { orderId?: string | null } | null)?.orderId ?? null;
            failedRaw = (updated as { rawPayload?: string | null } | null)?.rawPayload ?? null;
          }
          try {
            const parsed = JSON.parse(failedRaw || '{}') as { __itemIds?: string[] };
            const ids = Array.isArray(parsed.__itemIds) ? parsed.__itemIds.filter((x) => typeof x === 'string') : [];
            if (ids.length > 0) {
              await prisma.orderItem
                .updateMany({ where: { id: { in: ids }, printStatus: 'PENDING' }, data: { printStatus: 'ERROR' } })
                .catch(() => null);
            } else if (failedOrderId) {
              await prisma.orderItem
                .updateMany({ where: { orderId: failedOrderId, printStatus: 'PENDING' }, data: { printStatus: 'ERROR' } })
                .catch(() => null);
            }
          } catch {}

          if (global.io) {
            global.io.emit('printer:error', {
              jobId: job.id,
              printerId: job.printerId,
              printerName: job.printerName,
              error: errMsg,
            });
            global.io.emit('print:failed', {
              jobId: job.id,
              dbJobId: job.dbJobId || null,
              printerId: job.printerId,
              printerName: job.printerName,
              orderId: failedOrderId,
              error: errMsg,
            });
          }
        }
      }
    } finally {
      this.processingPrinters.delete(printerId);
      const remaining = this.queues.get(printerId);
      if (remaining && remaining.length > 0) {
        setTimeout(() => void this.processPrinterQueue(printerId), 50);
      }
    }
  }

  private processAllQueues(): void {
    for (const [printerId, q] of this.queues.entries()) {
      if (q.length > 0) {
        void this.processPrinterQueue(printerId);
      }
    }
  }

  private async sendToRawSocket(job: SpoolJob): Promise<void> {
    const { rawBuffer, lengthMm } = EscPosBuilder.buildTicket(job.ticketData, job.paperWidth);
    job.lengthMm = lengthMm;

    const printerRecord = job.printerId
      ? await prisma.printer.findUnique({ where: { id: job.printerId } }).catch(() => null)
      : null;
    const upperIp = job.printerIp.toUpperCase();
    const connType =
      printerRecord?.connectionType ||
      (upperIp === 'WEB_RELAY' || upperIp.startsWith('RELAY') ? 'WEB_RELAY' : 'NETWORK');

    if (connType === 'WEB_RELAY') {
      return this.dispatchWebRelay(printerRecord, job, rawBuffer);
    }

    if (connType === 'USB_SERVER' || job.printerIp.startsWith('/dev/') || /^COM\d+$/i.test(job.printerIp)) {
      if (!isAllowedUsbOrSerialPath(job.printerIp)) {
        throw new Error(`Ungültiger USB-Gerätepfad (${job.printerIp})`);
      }
      const portName = /^COM\d+$/i.test(job.printerIp) ? `\\\\.\\${job.printerIp}` : job.printerIp;
      return new Promise((resolve, reject) => {
        try {
          fs.writeFile(portName, rawBuffer, (err) => {
            if (err) reject(new Error(`USB-Druckfehler (${job.printerIp}): ${err.message}`));
            else resolve();
          });
        } catch (err: unknown) {
          reject(new Error(`USB-Gerätefehler (${job.printerIp}): ${err instanceof Error ? err.message : String(err)}`));
        }
      });
    }

    return this.writeTcpBufferWithFlush(job.printerIp, job.printerPort, rawBuffer, (buf) => {
      if (buf.length > 0 && job.printerId) {
        const b = buf[0];
        const isNearEnd = (b & 0x0c) !== 0;
        const isEmpty = (b & 0x60) !== 0;
        const sensorState = isEmpty ? 'EMPTY' : isNearEnd ? 'NEAR_END' : 'OK';
        void this.handlePrinterSensorUpdate(job.printerId, job.printerName, job.paperWidth, isNearEnd, sensorState);
      }
    });
  }

  public async handlePrinterSensorUpdate(
    printerId: string | undefined,
    printerName: string,
    paperWidth: number,
    isNearEnd: boolean,
    sensorState: string
  ): Promise<void> {
    if (!printerId) return;

    await prisma.printer
      .update({
        where: { id: printerId },
        data: {
          sensorNearEndActive: isNearEnd,
          paperSensorState: sensorState,
        },
      })
      .catch(() => null);

    if (global.io) {
      global.io.emit('printer:status_update', {
        printerId,
        sensorNearEndActive: isNearEnd,
        paperSensorState: sensorState,
      });
    }

    const config = await prisma.eventConfig.findUnique({ where: { id: 'default' } }).catch(() => null);
    if (!config?.enablePaperNearEndWarning) {
      this.nearEndTrackers.delete(printerId);
      return;
    }

    if (isNearEnd) {
      if (!this.nearEndTrackers.has(printerId)) {
        this.nearEndTrackers.set(printerId, { remainingMm: 2000, stopTicketSent: false });
        console.warn(`[SPOOLER] Vorwarnhebel an Drucker "${printerName}" ausgelöst! Noch ca. 2m Restpapier.`);
      }
    } else {
      this.nearEndTrackers.delete(printerId);
    }
  }

  private async checkNearEndCountdownAndTriggerStop(
    printerId: string,
    printerName: string,
    paperWidth: number,
    lengthMm: number
  ) {
    const config = await prisma.eventConfig.findUnique({ where: { id: 'default' } }).catch(() => null);
    if (!config?.enablePaperNearEndWarning) {
      this.nearEndTrackers.delete(printerId);
      return;
    }

    const tracker = this.nearEndTrackers.get(printerId);
    if (!tracker) return;

    tracker.remainingMm -= lengthMm;
    if (tracker.remainingMm <= 250 && !tracker.stopTicketSent) {
      tracker.stopTicketSent = true;
      console.warn(
        `[SPOOLER] Papier fast leer auf "${printerName}" (Rest: ${tracker.remainingMm}mm). Drucke STOPP-TICKET!`
      );
      const stopTicket = EscPosBuilder.buildPaperEmptyStopTicket(printerName, paperWidth);
      void prisma.printer.findUnique({ where: { id: printerId } }).then((pr) => {
        if (pr) {
          void this.sendRawBuffer(pr, stopTicket.rawBuffer, stopTicket.textRepresentation, {
            lengthMm: stopTicket.lengthMm,
            ticketType: 'STOP_TICKET',
          });
        }
      });
    }
  }

  private dispatchWebRelay(
    printerRecord: { relayStation?: string | null } | null | undefined,
    job: SpoolJob,
    rawBuffer: Buffer
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!global.io) {
        return reject(new Error('Kein WebSocket-Server aktiv für Web-Relay'));
      }
      const relayStation = printerRecord?.relayStation || 'POS_CASHIER';

      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          const emitter = (global as { relayAckEmitter?: EventEmitter }).relayAckEmitter;
          if (emitter) {
            emitter.removeListener(`ack:${job.id}`, onAck);
          }
          reject(new Error(`Web-Relay Timeout: Keine Antwort von Station ${relayStation}`));
        }
      }, 8000);

      const onAck = (res: { success: boolean; error?: string }) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          if (res.success) resolve();
          else reject(new Error(res.error || 'Druckfehler an Web-Relay Station'));
        }
      };

      const g = global as { relayAckEmitter?: EventEmitter };
      if (!g.relayAckEmitter) {
        g.relayAckEmitter = new EventEmitter();
      }
      g.relayAckEmitter.once(`ack:${job.id}`, onAck);

      global.io.emit('printer:relay_job', {
        jobId: job.id,
        dbJobId: job.dbJobId,
        printerId: job.printerId,
        printerName: job.printerName,
        relayStation,
        rawBase64: rawBuffer.toString('base64'),
        paperWidth: job.paperWidth,
        lengthMm: job.lengthMm || 60,
      });
    });
  }

  /**
   * Lädt beim Serverstart unvollendete Jobs aus der DB nach.
   */
  public async recoverPendingJobs(): Promise<void> {
    if (this.recoveryRunning) return;
    this.recoveryRunning = true;
    try {
      let cursor: string | undefined;
      let total = 0;
      for (let round = 0; round < 20; round++) {
        const pending = await prisma.printJob.findMany({
          where: { status: 'PENDING' },
          orderBy: { createdAt: 'asc' },
          take: 100,
          ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
        });
        if (pending.length === 0) break;
        total += pending.length;
        cursor = pending[pending.length - 1].id;
        await this.enqueueRecovered(pending);
        if (pending.length < 100) break;
      }
      if (total > 0) {
        console.log(`[SPOOLER] ${total} noch ausstehende Druckaufträge aus der Datenbank geladen.`);
        this.processAllQueues();
      }
    } catch {
      // Ignorieren bei Initialisierung / DB-Setup
    } finally {
      this.recoveryRunning = false;
    }
  }

  private async enqueueRecovered(
    pending: Array<{
      id: string;
      printerId: string | null;
      printGroupId?: string | null;
      rawPayload: string | null;
      attempts: number;
      createdAt: Date;
    }>
  ): Promise<void> {
    const printers = await prisma.printer.findMany();
    const printerMap = new Map(printers.map((pr) => [pr.id, pr]));
    for (const p of pending) {
      if (!p.printerId || !p.rawPayload) continue;
      if (this.hasQueuedDbJob(p.id)) continue;
      const printer = printerMap.get(p.printerId);
      if (!printer) continue;
      try {
        const ticketData: TicketData = JSON.parse(p.rawPayload);
        this.getPrinterQueue(printer.id).push({
          id: p.id,
          dbJobId: p.id,
          printerId: printer.id,
          printGroupId: p.printGroupId || null,
          printerName: printer.name,
          printerIp: printer.ipAddress,
          printerPort: printer.port || 9100,
          isVirtual: printer.isVirtual,
          paperWidth: printer.paperWidth || 80,
          ticketData,
          retries: p.attempts || 0,
          createdAt: p.createdAt,
          visitedPrinterIds: new Set([printer.id]),
        });
      } catch {}
    }
  }

  /** Requeue ohne Duplikat-PrintJob: nutzt bestehende DB-ID (Retry/Reroute). */
  public async requeueExistingJob(
    dbJob: {
      id: string;
      printerId: string | null;
      printGroupId?: string | null;
      rawPayload: string | null;
      attempts?: number;
      createdAt?: Date;
    },
    printer: { id: string; name: string; ipAddress: string; port: number; isVirtual: boolean; paperWidth: number }
  ): Promise<boolean> {
    if (!dbJob.rawPayload) return false;
    if (this.hasQueuedDbJob(dbJob.id)) return true;
    try {
      const ticketData: TicketData = JSON.parse(dbJob.rawPayload);
      this.getPrinterQueue(printer.id).push({
        id: dbJob.id,
        dbJobId: dbJob.id,
        printerId: printer.id,
        printGroupId: dbJob.printGroupId || null,
        printerName: printer.name,
        printerIp: printer.ipAddress,
        printerPort: printer.port || 9100,
        isVirtual: printer.isVirtual,
        paperWidth: printer.paperWidth || 80,
        ticketData,
        retries: dbJob.attempts || 0,
        createdAt: dbJob.createdAt || new Date(),
        visitedPrinterIds: new Set([printer.id]),
      });
      void this.processPrinterQueue(printer.id);
      return true;
    } catch {
      return false;
    }
  }

  public async restartSpooler(): Promise<void> {
    this.processingPrinters.clear();
    const dropped: SpoolJob[] = [];
    for (const [printerId, q] of this.queues.entries()) {
      const keep: SpoolJob[] = [];
      for (const job of q) {
        if (job.retries >= 3) dropped.push(job);
        else keep.push(job);
      }
      this.queues.set(printerId, keep);
    }

    for (const job of dropped) {
      try {
        if (job.dbJobId) {
          await prisma.printJob.update({
            where: { id: job.dbJobId },
            data: { status: 'FAILED', lastError: 'Max. Versuche erreicht – manuelles Retry/Reroute nötig.' },
          });
        }
      } catch {}
    }

    const remaining = this.getQueueLength();
    if (dropped.length > 0) {
      console.warn(
        `[SPOOLER] Neustart – ${dropped.length} Auftrag/Aufträge als FAILED persistiert, ${remaining} weiter in Warteschlangen.`
      );
    } else {
      console.warn(`[SPOOLER] Neustart – ${remaining} Auftrag/Aufträge in Warteschlangen.`);
    }
    setTimeout(() => this.processAllQueues(), 50);
  }

  public getQueueLength(printerId?: string): number {
    if (printerId) return this.queues.get(printerId)?.length ?? 0;
    let total = 0;
    for (const q of this.queues.values()) total += q.length;
    return total;
  }

  public async spoolRaw(ipAddress: string, port: number, rawBuffer: Buffer): Promise<void> {
    return this.writeTcpBufferWithFlush(ipAddress, port || 9100, rawBuffer, undefined, 3000);
  }

  public async openDrawer(printer: {
    id?: string;
    ipAddress: string;
    port: number;
    isVirtual: boolean;
    name: string;
    connectionType?: string | null;
    relayStation?: string | null;
  }): Promise<void> {
    if (printer.isVirtual) {
      console.log(`[KASSENLADE] Virtueller Impuls an ${printer.name}`);
      return;
    }

    const builder = new EscPosBuilder();
    builder.openCashDrawer();
    const rawBuffer = builder.build();

    const upperIp = printer.ipAddress.toUpperCase();
    const isWebRelay =
      printer.connectionType === 'WEB_RELAY' || upperIp === 'WEB_RELAY' || upperIp.startsWith('RELAY');
    if (isWebRelay) {
      const dbPrinter = printer.id
        ? await prisma.printer.findUnique({ where: { id: printer.id } }).catch(() => null)
        : null;
      await this.dispatchWebRelay(
        dbPrinter || printer,
        {
          id: `drawer-${Date.now()}`,
          printerId: printer.id || 'drawer',
          printerName: printer.name,
          printerIp: printer.ipAddress,
          printerPort: printer.port || 9100,
          isVirtual: false,
          paperWidth: 80,
          ticketData: { title: 'Kassenlade', items: [] },
          retries: 0,
          createdAt: new Date(),
          lengthMm: 0,
          visitedPrinterIds: new Set([printer.id || 'drawer']),
        },
        rawBuffer
      );
      return;
    }

    const isUsb =
      printer.connectionType === 'USB_SERVER' ||
      printer.ipAddress.startsWith('/dev/') ||
      /^COM\d+$/i.test(printer.ipAddress);
    if (isUsb) {
      if (!isAllowedUsbOrSerialPath(printer.ipAddress)) {
        throw new Error(`Ungültiger USB-Gerätepfad (${printer.ipAddress})`);
      }
      const portPath = /^COM\d+$/i.test(printer.ipAddress) ? `\\\\.\\${printer.ipAddress}` : printer.ipAddress;
      await new Promise<void>((resolve, reject) => {
        fs.writeFile(portPath, rawBuffer, (err) => {
          if (err) reject(new Error(`USB-Kassenlade fehlgeschlagen: ${err.message}`));
          else resolve();
        });
      });
      return;
    }

    return this.spoolRaw(printer.ipAddress, printer.port || 9100, rawBuffer);
  }
}

export const networkSpooler = new NetworkSpooler();
export default networkSpooler;
