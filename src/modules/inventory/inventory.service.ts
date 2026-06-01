import type { CheckoutItem } from "../shared/validation.js";
import type { Logger } from "pino";
import { logWithContext } from "../observability/logger.js";
import { OutOfStockError, ProductNotFoundError } from "../shared/errors.js";
import type { ProductsRepository } from "../products/products.repository.js";
import type { MetricsService } from "../observability/metrics.js";
import type { Tracer } from "../observability/tracing.js";

export class InventoryService {
  private readonly stock = new Map<string, number>();
  private lock: Promise<void> = Promise.resolve();

  constructor(
    initialStock: Record<string, number>,
    private readonly productsRepository: ProductsRepository,
    private readonly metrics: MetricsService,
    private readonly tracer: Tracer,
    private readonly logger: Logger
  ) {
    for (const [productId, quantity] of Object.entries(initialStock)) {
      this.stock.set(productId, quantity);
    }
  }

  getAvailableStock(productId: string): number {
    return this.stock.get(productId) ?? 0;
  }

  async reserve(items: CheckoutItem[]): Promise<void> {
    await this.tracer.withSpan("inventory.reserve", () =>
      this.withLock(() => {
        const quantities = aggregateItems(items);
        for (const [productId, quantity] of quantities) {
          if (!this.productsRepository.exists(productId)) {
            throw new ProductNotFoundError(productId);
          }
          if (this.getAvailableStock(productId) < quantity) {
            this.metrics.increment("stock_reservation_failed_total");
            throw new OutOfStockError(productId);
          }
        }
        for (const [productId, quantity] of quantities) {
          this.stock.set(productId, this.getAvailableStock(productId) - quantity);
        }
        logWithContext(this.logger, { items }, "stock_reserved");
      })
    );
  }

  async release(items: CheckoutItem[]): Promise<void> {
    await this.withLock(() => {
      for (const [productId, quantity] of aggregateItems(items)) {
        this.stock.set(productId, this.getAvailableStock(productId) + quantity);
      }
    });
  }

  private async withLock<T>(operation: () => T | Promise<T>): Promise<T> {
    let unlock = (): void => undefined;
    const previous = this.lock;
    this.lock = new Promise<void>((resolve) => {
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

function aggregateItems(items: CheckoutItem[]): Map<string, number> {
  const quantities = new Map<string, number>();
  for (const item of items) {
    quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
  }
  return quantities;
}
