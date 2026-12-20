import { CreditCard, Banknote, Smartphone, HeartHandshake, Percent, type LucideIcon } from 'lucide-react';
import type { PaymentMethod, EventConfigDTO } from '@/types/domain';

export interface PaymentMethodDef {
  id: PaymentMethod;
  label: string;
  color: string;
  icon: LucideIcon;
  isCard: boolean;
  isNonPaid: boolean;
}

export const PAYMENT_METHODS: PaymentMethodDef[] = [
  {
    id: 'DISCOUNT',
    label: 'Rabatt / Freiverzehr',
    color: '#8B5CF6',
    icon: Percent,
    isCard: false,
    isNonPaid: true,
  },
  {
    id: 'CARD' as PaymentMethod,
    label: 'Kartenzahlung',
    color: '#3B82F6',
    icon: CreditCard,
    isCard: true,
    isNonPaid: false,
  },
  {
    id: 'CARD_SUMUP',
    label: 'SumUp',
    color: '#3B82F6',
    icon: CreditCard,
    isCard: true,
    isNonPaid: false,
  },
  {
    id: 'CARD_VRPAY',
    label: 'Volksbank VR Pay:Me',
    color: '#1E40AF',
    icon: CreditCard,
    isCard: true,
    isNonPaid: false,
  },
  {
    id: 'CARD_SPARKASSE',
    label: 'Sparkasse S-POS',
    color: '#DC2626',
    icon: Smartphone,
    isCard: true,
    isNonPaid: false,
  },
  {
    id: 'CARD_TERMINAL',
    label: 'EC-Terminal (ZVT)',
    color: '#7C3AED',
    icon: CreditCard,
    isCard: true,
    isNonPaid: false,
  },
  {
    id: 'TOKEN',
    label: 'Wertmarke / Token',
    color: '#D97706',
    icon: Banknote,
    isCard: false,
    isNonPaid: false,
  },
  {
    id: 'NON_PAID_STAFF',
    label: 'Personal / Bewirtung',
    color: '#F59E0B',
    icon: HeartHandshake,
    isCard: false,
    isNonPaid: true,
  },
  {
    id: 'CASH',
    label: 'Bargeld',
    color: '#10B981',
    icon: Banknote,
    isCard: false,
    isNonPaid: false,
  },
];

export function getPaymentMethod(id: string): PaymentMethodDef | undefined {
  return PAYMENT_METHODS.find((m) => m.id === id);
}

export function getPaymentLabel(id: string): string {
  if (id === 'CASH_REFUND') return 'Bar-Erstattung (Storno)';
  return getPaymentMethod(id)?.label ?? id;
}

export function getPaymentColor(id: string): string {
  return getPaymentMethod(id)?.color ?? '#64748B';
}

export function getActiveCardPaymentMethod(config?: EventConfigDTO | null): PaymentMethod | null {
  if (!config) return null;
  const provider = config.activeCardProvider?.toUpperCase();

  const isSumUpConfigured = Boolean(
    config.cardSumupEnabled &&
      ((config.sumupMerchantCode && config.sumupMerchantCode.trim() !== '') ||
        (config.sumupAppId && config.sumupAppId.trim() !== ''))
  );
  const isVrPayConfigured = Boolean(
    config.cardVrPayEnabled &&
      config.vrPayTerminalId &&
      config.vrPayTerminalId.trim() !== ''
  );
  const isSparkasseConfigured = Boolean(
    config.cardSparkasseEnabled &&
      config.sparkasseMerchantId &&
      config.sparkasseMerchantId.trim() !== ''
  );
  const isZvtConfigured = Boolean(
    config.cardZvtEnabled && config.zvtHost && config.zvtHost.trim() !== ''
  );

  if (provider === 'SUMUP' && isSumUpConfigured) return 'CARD_SUMUP';
  if ((provider === 'VR_PAYME' || provider === 'VRPAY') && isVrPayConfigured) return 'CARD_VRPAY';
  if (
    (provider === 'SPARKASSE_SPOS' || provider === 'SPOS' || provider === 'SPARKASSE') &&
    isSparkasseConfigured
  ) {
    return 'CARD_SPARKASSE';
  }
  if ((provider === 'ZVT' || provider === 'TERMINAL') && isZvtConfigured) return 'CARD_TERMINAL';

  if (isZvtConfigured) return 'CARD_TERMINAL';
  if (isSumUpConfigured) return 'CARD_SUMUP';
  if (isVrPayConfigured) return 'CARD_VRPAY';
  if (isSparkasseConfigured) return 'CARD_SPARKASSE';

  return null;
}

export function hasAnyCardPaymentConfigured(config?: EventConfigDTO | null): boolean {
  return getActiveCardPaymentMethod(config) !== null;
}

export function isPaymentMethodAvailable(
  methodId: PaymentMethod | 'CARD',
  config?: EventConfigDTO | null
): boolean {
  if (methodId === 'CARD') {
    return hasAnyCardPaymentConfigured(config);
  }
  if (!config) {
    return methodId === 'CASH' || methodId === 'NON_PAID_STAFF' || methodId === 'DISCOUNT';
  }

  if (methodId === 'CARD_SUMUP') {
    return Boolean(
      config.cardSumupEnabled &&
        ((config.sumupMerchantCode && config.sumupMerchantCode.trim() !== '') ||
          (config.sumupAppId && config.sumupAppId.trim() !== ''))
    );
  }
  if (methodId === 'CARD_VRPAY') {
    return Boolean(
      config.cardVrPayEnabled && config.vrPayTerminalId && config.vrPayTerminalId.trim() !== ''
    );
  }
  if (methodId === 'CARD_SPARKASSE') {
    return Boolean(
      config.cardSparkasseEnabled &&
        config.sparkasseMerchantId &&
        config.sparkasseMerchantId.trim() !== ''
    );
  }
  if (methodId === 'CARD_TERMINAL') {
    return Boolean(config.cardZvtEnabled && config.zvtHost && config.zvtHost.trim() !== '');
  }

  return true;
}
