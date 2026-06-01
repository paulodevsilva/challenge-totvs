import type { MetricsService } from "../observability/metrics.js";
import { getRequestContext, type RequestContext } from "../shared/request-context.js";

export interface CheckoutJob {
  orderId: string;
  context?: RequestContext;
}

export class CheckoutQueue {
  private readonly jobs: CheckoutJob[] = [];
  private listener?: () => void;

  constructor(private readonly metrics: MetricsService) {}

  publish(orderId: string): void {
    const context = getRequestContext();
    this.jobs.push({ orderId, ...(context ? { context } : {}) });
    this.updateMetric();
    this.listener?.();
  }

  consume(): CheckoutJob | undefined {
    const job = this.jobs.shift();
    this.updateMetric();
    return job;
  }

  onMessage(listener: () => void): void {
    this.listener = listener;
  }

  size(): number {
    return this.jobs.length;
  }

  private updateMetric(): void {
    this.metrics.set("checkout_queue_size", this.size());
  }
}
