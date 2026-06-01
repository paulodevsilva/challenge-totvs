import { createHash } from "node:crypto";
import type { CheckoutInput } from "../shared/validation.js";
import type { Logger } from "pino";
import { logWithContext } from "../observability/logger.js";
import { IdempotencyConflictError } from "../shared/errors.js";
import type { InventoryService } from "../inventory/inventory.service.js";
import type { MetricsService } from "../observability/metrics.js";
import type { Tracer } from "../observability/tracing.js";
import type { OrdersRepository } from "../orders/orders.repository.js";
import type { CheckoutQueue } from "./checkout.queue.js";

export interface CheckoutResult {
  orderId: string;
  statusUrl: string;
}

interface IdempotencyEntry {
  fingerprint: string;
  result: Promise<CheckoutResult>;
}

export class CheckoutService {
  private readonly idempotency = new Map<string, IdempotencyEntry>();
  private idempotencyLock: Promise<void> = Promise.resolve();

  constructor(
    private readonly inventory: InventoryService,
    private readonly orders: OrdersRepository,
    private readonly queue: CheckoutQueue,
    private readonly metrics: MetricsService,
    private readonly tracer: Tracer,
    private readonly logger: Logger
  ) {}

  async checkout(idempotencyKey: string, input: CheckoutInput): Promise<CheckoutResult> {
    return this.tracer.withSpan("POST /checkout", async () => {
      const fingerprint = createFingerprint(input);
      const entry = await this.withIdempotencyLock(async () => {
        const existing = await this.tracer.withSpan("idempotency.check", () =>
          this.idempotency.get(idempotencyKey)
        );
        if (existing) {
          if (existing.fingerprint !== fingerprint) throw new IdempotencyConflictError();
          this.metrics.increment("idempotency_hit_total");
          return existing;
        }

        const result = this.createCheckout(input);
        const created = { fingerprint, result };
        this.idempotency.set(idempotencyKey, created);
        void result.catch(() => {
          if (this.idempotency.get(idempotencyKey) === created) {
            this.idempotency.delete(idempotencyKey);
          }
        });
        return created;
      });
      return entry.result;
    });
  }

  private async createCheckout(input: CheckoutInput): Promise<CheckoutResult> {
    this.metrics.increment("checkout_started_total");
    logWithContext(this.logger, { items: input.items }, "checkout_started");
    await this.inventory.reserve(input.items);
    const order = await this.tracer.withSpan("order.create", () => this.orders.create(input.items));
    logWithContext(this.logger, { orderId: order.id }, "order_created");
    await this.tracer.withSpan("queue.publish", () => this.queue.publish(order.id));
    logWithContext(this.logger, { orderId: order.id }, "order_enqueued");
    return { orderId: order.id, statusUrl: `/orders/${order.id}/status` };
  }

  private async withIdempotencyLock<T>(operation: () => Promise<T>): Promise<T> {
    let unlock = (): void => undefined;
    const previous = this.idempotencyLock;
    this.idempotencyLock = new Promise<void>((resolve) => {
      unlock = resolve;
    });
    await previous;
    try {
      return await operation();
    } finally {
      unlock();
    }
  }
}

function createFingerprint(input: CheckoutInput): string {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}
