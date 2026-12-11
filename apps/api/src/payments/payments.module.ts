import { Module, Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Payment } from './payment.entity';
import { PaymentRefund } from './payment-refund.entity';
import { Order } from '../orders/order.entity';
import { PaymentsService } from './payments.service';
import { PaymentsController, OrderPaymentsController } from './payments.controller';
import { MockPaymentGateway } from './mock-payment-gateway';
import {
  PAYMENT_GATEWAY,
  PAYMENT_GATEWAY_ADAPTERS,
  PaymentGateway,
} from './payment-gateway.interface';
import { AuthModule } from '../auth/auth.module';

/**
 * Payment provider selection is a DEPLOYMENT decision: `PAYMENT_PROVIDER`
 * picks the adapter implementing `PaymentGateway`. Only 'mock' exists so far
 * (Stripe/Xendit are roadmap follow-ups) — an unknown value fails FAST at
 * boot instead of silently charging through the wrong adapter.
 */
export function selectPaymentGateway(
  provider: string | undefined,
  adapters: PaymentGateway[],
): PaymentGateway {
  const wanted = String(provider ?? '').trim().toLowerCase() || 'mock';
  const found = adapters.find((a) => a.id === wanted);
  if (!found) {
    throw new Error(
      `Unknown PAYMENT_PROVIDER "${wanted}" — implemented adapters: ${adapters
        .map((a) => a.id)
        .join(', ')}`,
    );
  }
  return found;
}

/** Any gateway adapter class: constructed argless, self-identifying via `id`. */
export type PaymentGatewayClass = new () => PaymentGateway;

/**
 * THE SEAM (Phase 24 #6). Landing a real adapter (Stripe/Xendit) is
 * ONE line here — add the class — plus the class itself. Nothing else in
 * the payment machine needs to change: `PaymentsService` depends only on the
 * `PAYMENT_GATEWAY` token, the registry token is assembled from this list,
 * and the selection factory injects the registry instead of naming any
 * concrete adapter. `payment-gateway-seam.spec.ts` EXECUTES exactly this
 * shape with a second test adapter, so a real one inherits a pinned seam,
 * not a rewrite. Keep the ids unique — `selectPaymentGateway` matches on
 * `adapter.id`, first registration wins.
 */
export const GATEWAY_ADAPTER_CLASSES: PaymentGatewayClass[] = [MockPaymentGateway];

/**
 * Builds the module's gateway wiring for a registry of adapter classes.
 * PURE + exported so the seam spec can boot the real provider graph with a
 * different registry (a second adapter) WITHOUT touching `PaymentsModule`.
 */
export function paymentGatewayProviders(
  adapters: PaymentGatewayClass[],
): Provider[] {
  return [
    ...adapters,
    {
      provide: PAYMENT_GATEWAY_ADAPTERS,
      inject: adapters,
      useFactory: (...instances: PaymentGateway[]): PaymentGateway[] => instances,
    },
    {
      provide: PAYMENT_GATEWAY,
      inject: [ConfigService, PAYMENT_GATEWAY_ADAPTERS],
      useFactory: (config: ConfigService, instances: PaymentGateway[]): PaymentGateway =>
        selectPaymentGateway(config.get<string>('PAYMENT_PROVIDER'), instances),
    },
  ];
}

@Module({
  imports: [TypeOrmModule.forFeature([Payment, PaymentRefund, Order]), AuthModule],
  controllers: [PaymentsController, OrderPaymentsController],
  providers: [PaymentsService, ...paymentGatewayProviders(GATEWAY_ADAPTER_CLASSES)],
  exports: [PaymentsService],
})
export class PaymentsModule {}
