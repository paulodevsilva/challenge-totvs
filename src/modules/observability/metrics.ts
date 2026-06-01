const METRIC_NAMES = [
  "http_requests_total",
  "products_cache_hit_total",
  "products_cache_miss_total",
  "checkout_started_total",
  "checkout_completed_total",
  "checkout_failed_total",
  "checkout_queue_size",
  "stock_reservation_failed_total",
  "idempotency_hit_total"
] as const;

export type MetricName = (typeof METRIC_NAMES)[number];

export class MetricsService {
  private readonly values = new Map<MetricName, number>(
    METRIC_NAMES.map((name) => [name, 0])
  );

  increment(name: MetricName, amount = 1): void {
    this.values.set(name, this.get(name) + amount);
  }

  set(name: MetricName, value: number): void {
    this.values.set(name, value);
  }

  get(name: MetricName): number {
    return this.values.get(name) ?? 0;
  }

  render(): string {
    return METRIC_NAMES.map((name) => `${name} ${this.get(name)}`).join("\n") + "\n";
  }
}
