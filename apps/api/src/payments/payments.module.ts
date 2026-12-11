import { Logger, Module, Provider } from '@nestjs/common';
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
 * Boot context for the seam's ONE structured line (Phase 25 #2): which
 * adapter this deployment actually serves, greppable without a charge
 * attempt. Rides the same `new Logger(...)` pino bridge as every other
 * call site (main.ts overrides the Nest logger at bootstrap).
 */
const PAYMENTS_LOG = new Logger('PaymentsModule');

/**
 * Adapter ids are the registry keys and selection matches FIRST-WINS, so a
 * duplicate id silently SHADOWS one adapter behind the other — a deployment
 * could then charge through an adapter nobody registered on purpose.
 * Fail the boot instead, naming both classes (Phase 25 #2).
 */
export function assertUniqueAdapterIds(adapters: PaymentGateway[]): void {
  const seen = new Map<string, string>();
  for (const adapter of adapters) {
    const name = adapter?.constructor?.name || 'anonymous adapter';
    const prior = seen.get(adapter.id);
    if (prior) {
      throw new Error(
        `Duplicate PAYMENT_GATEWAY adapter id "${adapter.id}": ` +
          `${prior} collides with ${name}; adapter ids must be unique`,
      );
    }
    seen.set(adapter.id, name);
  }
}

/**
 * Payment provider selection is a DEPLOYMENT decision: `PAYMENT_PROVIDER`
 * picks the adapter implementing `PaymentGateway`. Only 'mock' exists so far
 * (Stripe/Xendit are roadmap follow-ups) — an unknown value fails FAST at
 * boot instead of silently charging through the wrong adapter. A colliding
 * registry is reported FIRST (the shadowing must never be selected past,
 * whatever `PAYMENT_PROVIDER` asked for).
 */
export function selectPaymentGateway(
  provider: string | undefined,
  adapters: PaymentGateway[],
): PaymentGateway {
  assertUniqueAdapterIds(adapters);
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
 * not a rewrite. Adapter ids are the registry keys — the wiring asserts
 * uniqueness at BOOT (`assertUniqueAdapterIds`): a collision names both
 * classes and fails the module instead of first-wins shadowing.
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
      useFactory: (...instances: PaymentGateway[]): PaymentGateway[] => {
        // Assembly invariant: a colliding registry fails EVERY boot, even
        // one where selection would land on a unique id anyway.
        assertUniqueAdapterIds(instances);
        return instances;
      },
    },
    {
      provide: PAYMENT_GATEWAY,
      inject: [ConfigService, PAYMENT_GATEWAY_ADAPTERS],
      useFactory: (config: ConfigService, instances: PaymentGateway[]): PaymentGateway => {
        const gateway = selectPaymentGateway(
          config.get<string>('PAYMENT_PROVIDER'),
          instances,
        );
        // ONE greppable structured line per boot (Phase 25 #2): ops can
        // prove which adapter a deployment serves without a charge attempt.
        PAYMENTS_LOG.log('payment gateway selected', {
          event: 'payment_gateway_selected',
          provider: gateway.id,
          adapters: instances.map((a) => a.id),
        });
        return gateway;
      },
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
