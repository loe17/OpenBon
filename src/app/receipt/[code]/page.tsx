'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Receipt, Printer, AlertTriangle, Loader2 } from 'lucide-react';
import { formatCents } from '@/lib/utils';
import { getPaymentLabel } from '@/lib/payment/methods';

interface PaymentItem {
  id: string;
  productName: string;
  quantity: number;
  unitPriceCents: number;
  depositCents: number;
  taxRate: number;
}

interface PaymentData {
  id: string;
  invoiceNumber: string;
  digitalReceiptCode: string;
  waiterName: string;
  totalGrossCents: number;
  totalNetCents: number;
  totalTaxCents: number;
  taxBase19Cents: number;
  taxAmount19Cents: number;
  taxBase7Cents: number;
  taxAmount7Cents: number;
  taxBase0Cents: number;
  totalDepositCents: number;
  returnDepositCents: number;
  discountAmountCents: number;
  tipAmountCents: number;
  givenAmountCents: number;
  changeAmountCents: number;
  paymentMethod: string;
  cardAuthCode?: string | null;
  isTraining: boolean;
  createdAt: string;
  items: PaymentItem[];
  table?: { tableNumber: number; label: string } | null;
}

function toCents(centsField: unknown, euroField: unknown): number {
  if (typeof centsField === 'number' && Number.isFinite(centsField)) return Math.round(centsField);
  if (typeof euroField === 'number' && Number.isFinite(euroField)) return Math.round(euroField * 100);
  return 0;
}

export default function DigitalReceiptPage() {
  const params = useParams();
  const code = params.code as string;

  const [payment, setPayment] = useState<PaymentData | null>(null);
  const [eventName, setEventName] = useState('OpenBon');
  const [address, setAddress] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function loadReceipt() {
      try {
        const res = await fetch(`/api/receipt/${encodeURIComponent(code)}`);
        if (!res.ok) {
          setError('Digitaler Beleg nicht gefunden oder abgelaufen.');
          return;
        }
        const data = await res.json();
        const raw = data.payment;
        if (raw) {
          setPayment({
            id: raw.id,
            invoiceNumber: raw.invoiceNumber,
            digitalReceiptCode: raw.digitalReceiptCode || code,
            waiterName: raw.waiterName || 'Kasse',
            totalGrossCents: toCents(raw.totalGrossCents, raw.totalGross),
            totalNetCents: toCents(raw.totalNetCents, raw.totalNet),
            totalTaxCents: toCents(raw.totalTaxCents, raw.totalTax),
            taxBase19Cents: toCents(raw.taxBase19Cents, raw.taxBase19),
            taxAmount19Cents: toCents(raw.taxAmount19Cents, raw.taxAmount19),
            taxBase7Cents: toCents(raw.taxBase7Cents, raw.taxBase7),
            taxAmount7Cents: toCents(raw.taxAmount7Cents, raw.taxAmount7),
            taxBase0Cents: toCents(raw.taxBase0Cents, raw.taxBase0),
            totalDepositCents: toCents(raw.totalDepositCents, raw.totalDeposit),
            returnDepositCents: toCents(raw.returnDepositCents, raw.returnDeposit),
            discountAmountCents: toCents(raw.discountAmountCents, raw.discountAmount),
            tipAmountCents: toCents(raw.tipAmountCents, raw.tipAmount),
            givenAmountCents: toCents(raw.givenAmountCents, raw.givenAmount),
            changeAmountCents: toCents(raw.changeAmountCents, raw.changeAmount),
            paymentMethod: raw.paymentMethod || 'CASH',
            cardAuthCode: raw.cardAuthCode || null,
            isTraining: Boolean(raw.isTraining),
            createdAt: raw.createdAt,
            table: raw.table || null,
            items: (raw.items || []).map((it: any) => ({
              id: it.id,
              productName: it.productName,
              quantity: it.quantity,
              unitPriceCents: toCents(it.unitPriceCents, it.unitPrice),
              depositCents: toCents(it.depositCents, it.deposit),
              taxRate: Number(it.taxRate ?? 19),
            })),
          });
        }
        if (data.eventConfig?.name) setEventName(data.eventConfig.name);
        const addrParts = [data.eventConfig?.addressStreet, data.eventConfig?.addressCity].filter(Boolean);
        if (addrParts.length > 0) setAddress(addrParts.join(', '));
      } catch {
        setError('Verbindungsfehler beim Laden des Belegs.');
      } finally {
        setLoading(false);
      }
    }
    void loadReceipt();
  }, [code]);

  if (loading) {
    return (
      <div className="min-h-[100dvh] bg-slate-950 flex flex-col items-center justify-center text-slate-300 p-6">
        <Loader2 className="w-10 h-10 animate-spin text-blue-500 mb-3" />
        <p className="font-semibold text-base">Digitaler Beleg wird geladen …</p>
      </div>
    );
  }

  if (error || !payment) {
    return (
      <div className="min-h-[100dvh] bg-slate-950 flex flex-col items-center justify-center p-6 text-center">
        <AlertTriangle className="w-12 h-12 text-amber-500 mb-3" />
        <h1 className="text-xl font-bold text-white mb-1">Beleg nicht gefunden</h1>
        <p className="text-slate-400 text-sm">{error || 'Ungültiger Belegcode.'}</p>
      </div>
    );
  }

  const dateFormatted = new Date(payment.createdAt).toLocaleString('de-DE');

  return (
    <div className="min-h-[100dvh] bg-slate-950 py-6 sm:py-10 px-4 flex flex-col items-center safe-top safe-bottom print:bg-white print:p-0">
      {/* Action Bar (nicht im Druck) */}
      <div className="w-full max-w-sm flex items-center justify-between gap-2 mb-4 print:hidden">
        <div className="flex items-center gap-2 text-white min-w-0">
          <Receipt className="w-5 h-5 text-emerald-400 shrink-0" />
          <span className="font-bold text-sm truncate">Digitaler Kassenbeleg (eBon)</span>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="flex items-center gap-1.5 px-3.5 min-h-[42px] bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold shadow shrink-0"
        >
          <Printer className="w-4 h-4" />
          <span>Drucken / PDF</span>
        </button>
      </div>

      {/* Thermobon Darstellung */}
      <div className="w-full max-w-sm bg-white p-5 sm:p-6 rounded-3xl shadow-2xl border border-slate-200 font-mono text-xs leading-relaxed text-slate-900 print:shadow-none print:border-none print:p-0">
        <div className="text-center pb-4 border-b border-dashed border-slate-300">
          {payment.isTraining && (
            <div className="bg-amber-100 text-amber-900 font-black text-xs py-1 px-2 rounded mb-2 border border-amber-300">
              *** ÜBUNGSBON – KEINE ECHTE BEZAHLUNG ***
            </div>
          )}
          <h2 className="text-base font-black tracking-tight text-slate-900">{eventName}</h2>
          {address && <p className="text-[11px] text-slate-600">{address}</p>}
          <p className="text-[11px] text-slate-500 mt-0.5">Vereins- &amp; Bewirtungsbeleg (OpenBon)</p>
        </div>

        <div className="py-3 border-b border-dashed border-slate-300 space-y-1 text-[11px]">
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">Beleg-Nr.:</span>
            <span className="font-bold">{payment.invoiceNumber}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">Datum &amp; Zeit:</span>
            <span>{dateFormatted}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">Bedienung:</span>
            <span>{payment.waiterName}</span>
          </div>
          {payment.table && (
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Tisch:</span>
              <span className="font-bold">{payment.table.label || `Tisch ${payment.table.tableNumber}`}</span>
            </div>
          )}
        </div>

        <div className="py-3 border-b border-dashed border-slate-300 space-y-2">
          {payment.items.map((item) => {
            const lineTotalCents = (item.unitPriceCents + item.depositCents) * item.quantity;
            return (
              <div key={item.id} className="flex justify-between items-start gap-2">
                <div className="flex-1 min-w-0">
                  <span className="font-bold">
                    {item.quantity}× {item.productName}
                  </span>
                  <div className="text-[10px] text-slate-500">
                    à {formatCents(item.unitPriceCents)} ({item.taxRate}% USt)
                    {item.depositCents > 0 && ` + ${formatCents(item.depositCents * item.quantity)} Pfand`}
                  </div>
                </div>
                <span className="font-bold text-right shrink-0">{formatCents(lineTotalCents)}</span>
              </div>
            );
          })}
        </div>

        <div className="py-3 border-b-2 border-slate-800 space-y-1.5">
          {payment.returnDepositCents > 0 && (
            <div className="flex justify-between text-slate-600 text-[11px]">
              <span>Rückpfand Verrechnung:</span>
              <span>−{formatCents(payment.returnDepositCents)}</span>
            </div>
          )}
          {payment.discountAmountCents > 0 && (
            <div className="flex justify-between text-slate-600 text-[11px]">
              <span>Rabatt / Nachlass:</span>
              <span>−{formatCents(payment.discountAmountCents)}</span>
            </div>
          )}
          {payment.tipAmountCents > 0 && (
            <div className="flex justify-between text-slate-600 text-[11px]">
              <span>Trinkgeld (freiwillig):</span>
              <span>+{formatCents(payment.tipAmountCents)}</span>
            </div>
          )}

          <div className="flex justify-between items-center text-sm font-black pt-1">
            <span>GESAMTBETRAG:</span>
            <span className="text-base font-extrabold">
              {formatCents(payment.totalGrossCents + payment.tipAmountCents)}
            </span>
          </div>

          <div className="flex justify-between text-[11px] text-slate-600 pt-1">
            <span>Zahlungsart:</span>
            <span className="font-bold">{getPaymentLabel(payment.paymentMethod)}</span>
          </div>
          {payment.cardAuthCode && (
            <div className="flex justify-between text-[11px] text-slate-600">
              <span>Autorisierung:</span>
              <span className="font-bold">{payment.cardAuthCode}</span>
            </div>
          )}
          {payment.givenAmountCents > 0 && (
            <>
              <div className="flex justify-between text-[11px] text-slate-600">
                <span>Gegeben:</span>
                <span>{formatCents(payment.givenAmountCents)}</span>
              </div>
              <div className="flex justify-between text-[11px] text-slate-600">
                <span>Rückgeld:</span>
                <span>{formatCents(payment.changeAmountCents)}</span>
              </div>
            </>
          )}
        </div>

        {(payment.taxAmount19Cents > 0 || payment.taxAmount7Cents > 0 || payment.taxBase0Cents > 0) && (
          <div className="py-3 border-b border-dashed border-slate-300 space-y-1 text-[10px] text-slate-600">
            <div className="font-bold text-slate-800 mb-1">Steueraufschlüsselung:</div>
            {payment.taxAmount19Cents > 0 && (
              <div className="flex justify-between">
                <span>USt 19%: Netto {formatCents(payment.taxBase19Cents)}</span>
                <span>Steuer: {formatCents(payment.taxAmount19Cents)}</span>
              </div>
            )}
            {payment.taxAmount7Cents > 0 && (
              <div className="flex justify-between">
                <span>USt 7%: Netto {formatCents(payment.taxBase7Cents)}</span>
                <span>Steuer: {formatCents(payment.taxAmount7Cents)}</span>
              </div>
            )}
            {payment.taxBase0Cents > 0 && (
              <div className="flex justify-between">
                <span>Steuerfrei (0% / Pfand):</span>
                <span>{formatCents(payment.taxBase0Cents)}</span>
              </div>
            )}
          </div>
        )}

        <div className="pt-4 text-center text-[10px] text-slate-500 space-y-1">
          <div className="font-bold text-slate-700">Beleg-Prüfcode (Vereinskasse ohne zertifizierte TSE):</div>
          <div className="bg-slate-100 p-1.5 rounded font-mono text-[9px] text-slate-800 break-all select-all">
            {payment.digitalReceiptCode}
          </div>
          <p className="mt-2 pt-2 border-t border-slate-100">Vielen Dank für Ihren Besuch!</p>
        </div>
      </div>
    </div>
  );
}
