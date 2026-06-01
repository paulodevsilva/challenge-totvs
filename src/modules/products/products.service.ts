import type { InventoryService } from "../inventory/inventory.service.js";
import type { Logger } from "pino";
import { logWithContext } from "../observability/logger.js";
import type { MetricsService } from "../observability/metrics.js";
import type { Tracer } from "../observability/tracing.js";
import type { Product, ProductsRepository } from "./products.repository.js";

export interface CatalogProduct extends Product {
  availableStock: number;
}

interface CacheEntry {
  products: Product[];
  expiresAt: number;
}

export class ProductsService {
  private cache?: CacheEntry;

  constructor(
    private readonly repository: ProductsRepository,
    private readonly inventory: InventoryService,
    private readonly metrics: MetricsService,
    private readonly tracer: Tracer,
    private readonly logger: Logger,
    private readonly ttlSeconds = 30,
    private readonly now: () => number = Date.now
  ) {}

  async findAll(): Promise<{
    data: CatalogProduct[];
    cache: { status: "hit" | "miss"; ttlSeconds: number };
  }> {
    return this.tracer.withSpan("GET /products", async () => {
      const cached = await this.tracer.withSpan("cache.get", () => {
        if (!this.cache || this.cache.expiresAt <= this.now()) return undefined;
        return this.cache.products.map((product) => ({ ...product }));
      });
      if (cached) {
        this.metrics.increment("products_cache_hit_total");
        logWithContext(this.logger, {}, "cache_hit");
        return {
          data: this.withAvailableStock(cached),
          cache: { status: "hit", ttlSeconds: this.ttlSeconds }
        };
      }

      this.metrics.increment("products_cache_miss_total");
      logWithContext(this.logger, {}, "cache_miss");
      const products = await this.tracer.withSpan("products.repository.findAll", () =>
        this.repository.findAll()
      );
      this.cache = { products, expiresAt: this.now() + this.ttlSeconds * 1000 };
      return {
        data: this.withAvailableStock(products),
        cache: { status: "miss", ttlSeconds: this.ttlSeconds }
      };
    });
  }

  private withAvailableStock(products: Product[]): CatalogProduct[] {
    return products.map((product) => ({
      ...product,
      availableStock: this.inventory.getAvailableStock(product.id)
    }));
  }
}
