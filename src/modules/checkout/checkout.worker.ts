import type { Logger } from "pino";
import type { InventoryService } from "../inventory/inventory.service.js";
import { logWithContext } from "../observability/logger.js";
import type { MetricsService } from "../observability/metrics.js";
import type { Tracer } from "../observability/tracing.js";
import type { OrdersRepository } from "../orders/orders.repository.js";
import { runWithRequestContext } from "../shared/request-context.js";
import type { CheckoutQueue } from "./checkout.queue.js";

export type ErpMode = "success" | "failure";

export interface ErpBillingAdapter {
  bill(orderId: string): Promise<void>;
}

export class FakeErpAdapter implements ErpBillingAdapter {
  constructor(
    private mode: ErpMode = "success",
    private readonly latencyMs = 1000
  ) {}

  setMode(mode: ErpMode): void {
    this.mode = mode;
  }

  async bill(_orderId: string): Promise<void> {
    await sleep(this.latencyMs);
    if (this.mode === "failure") throw new Error("ERP billing rejected the order");
  }
}

export class CheckoutWorker {
  private draining = false;

  constructor(
    private readonly queue: CheckoutQueue,
    private readonly orders: OrdersRepository,
    private readonly inventory: InventoryService,
    private readonly erp: ErpBillingAdapter,
    private readonly metrics: MetricsService,
    private readonly tracer: Tracer,
    private readonly logger: Logger
  ) {}

  start(): void {
    this.queue.onMessage(() => void this.drain());
    void this.drain();
  }

  async processNext(): Promise<boolean> {
    const job = this.queue.consume();
    if (!job) return false;
    const { orderId } = job;
    const pendingOrder = this.orders.findById(orderId);
    if (!pendingOrder || pendingOrder.status !== "PENDING") {
      return true;
    }
    await runWithRequestContext(
      job.context ?? { requestId: "worker", correlationId: "worker" },
      () => this.tracer.withSpan("worker.process", async () => {
      const order = this.orders.updateStatus(orderId, "PROCESSING");
      logWithContext(this.logger, { orderId }, "worker_started");
      try {
        logWithContext(this.logger, { orderId }, "fake_erp_started");
        await this.tracer.withSpan("fakeErp.bill", () => this.erp.bill(orderId));
        logWithContext(this.logger, { orderId }, "fake_erp_completed");
        await this.tracer.withSpan("order.updateStatus", () =>
          this.orders.updateStatus(orderId, "COMPLETED")
        );
        this.metrics.increment("checkout_completed_total");
        logWithContext(this.logger, { orderId, status: "COMPLETED" }, "order_completed");
      } catch (error) {
        logWithContext(this.logger, { orderId, error }, "fake_erp_failed");
        await this.tracer.withSpan("order.updateStatus", () =>
          this.orders.updateStatus(orderId, "FAILED")
        );
        await this.inventory.release(order.items);
        this.metrics.increment("checkout_failed_total");
        logWithContext(this.logger, { orderId, status: "FAILED", error }, "order_failed");
      }
      })
    );
    return true;
  }

  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      while (await this.processNext()) {}
    } finally {
      this.draining = false;
      if (this.queue.size() > 0) void this.drain();
    }
  }
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
