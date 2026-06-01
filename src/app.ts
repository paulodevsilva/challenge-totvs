import Fastify from "fastify";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import { ZodError } from "zod";
import { CheckoutQueue } from "./modules/checkout/checkout.queue.js";
import { CheckoutService } from "./modules/checkout/checkout.service.js";
import { CheckoutWorker, FakeErpAdapter, type ErpMode } from "./modules/checkout/checkout.worker.js";
import { registerCheckoutController } from "./modules/checkout/checkout.controller.js";
import { InventoryService } from "./modules/inventory/inventory.service.js";
import { MetricsService } from "./modules/observability/metrics.js";
import { createLogger } from "./modules/observability/logger.js";
import { Tracer } from "./modules/observability/tracing.js";
import { registerOrdersController } from "./modules/orders/orders.controller.js";
import { OrdersRepository } from "./modules/orders/orders.repository.js";
import { registerProductsController } from "./modules/products/products.controller.js";
import { ProductsRepository } from "./modules/products/products.repository.js";
import { ProductsService } from "./modules/products/products.service.js";
import { AppError } from "./modules/shared/errors.js";
import { enterRequestContext, getRequestContext } from "./modules/shared/request-context.js";

export interface AppOptions {
  cacheTtlSeconds?: number;
  nowMilliseconds?: () => number;
  initialStock?: Record<string, number>;
  autoStartWorker?: boolean;
  erpMode?: ErpMode;
  erpLatencyMs?: number;
  logLevel?: string;
}

export async function createApp(options: AppOptions = {}) {
  const logger = createLogger(options.logLevel ?? "silent");
  const app = Fastify({ logger: false });
  const metrics = new MetricsService();
  const tracer = new Tracer();
  const productsRepository = new ProductsRepository();
  const inventory = new InventoryService(
    options.initialStock ?? { "case-iphone-15": 10, "case-galaxy-s24": 8 },
    productsRepository,
    metrics,
    tracer,
    logger
  );
  const products = new ProductsService(
    productsRepository,
    inventory,
    metrics,
    tracer,
    logger,
    options.cacheTtlSeconds,
    options.nowMilliseconds
  );
  const orders = new OrdersRepository();
  const queue = new CheckoutQueue(metrics);
  const erp = new FakeErpAdapter(options.erpMode, options.erpLatencyMs);
  const worker = new CheckoutWorker(queue, orders, inventory, erp, metrics, tracer, logger);
  const checkout = new CheckoutService(inventory, orders, queue, metrics, tracer, logger);

  await app.register(swagger, {
    openapi: {
      info: {
        title: "CaseCellShop API",
        version: "1.0.0",
        description: "Production-inspired backend challenge implementation"
      }
    }
  });
  await app.register(swaggerUi, { routePrefix: "/docs" });

  app.addHook("onRequest", async (request) => {
    request.headers["x-correlation-id"] ??= request.id;
    enterRequestContext({
      requestId: request.id,
      correlationId: String(request.headers["x-correlation-id"])
    });
  });
  app.addHook("onResponse", async (request, reply) => {
    metrics.increment("http_requests_total");
    logger.info(
      {
        requestId: request.id,
        correlationId: request.headers["x-correlation-id"],
        orderId: extractOrderId(request),
        route: request.routeOptions.url,
        statusCode: reply.statusCode,
        latencyMs: reply.elapsedTime,
        event: "http_request_completed"
      },
      "http_request_completed"
    );
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof AppError) {
      return reply.code(error.statusCode).send(createErrorResponse(error.code, error.message));
    }
    if (error instanceof ZodError) {
      return reply.code(400).send(createErrorResponse("VALIDATION_ERROR", error.message));
    }
    if (typeof error === "object" && error !== null && "validation" in error && error.validation) {
      const message = error instanceof Error ? error.message : "Invalid request";
      return reply.code(400).send(createErrorResponse("VALIDATION_ERROR", message));
    }
    return reply.code(500).send(createErrorResponse("INTERNAL_ERROR", "Internal server error"));
  });

  registerProductsController(app, products);
  registerCheckoutController(app, checkout);
  registerOrdersController(app, orders);
  app.get(
    "/metrics",
    {
      schema: {
        tags: ["observability"],
        summary: "Get Prometheus-compatible in-memory metrics",
        response: { 200: { type: "string" } }
      }
    },
    async (_request, reply) => reply.type("text/plain; version=0.0.4").send(metrics.render())
  );
  app.get(
    "/health",
    {
      schema: {
        tags: ["observability"],
        summary: "Get service health",
        response: {
          200: {
            type: "object",
            required: ["status"],
            properties: { status: { type: "string", enum: ["ok"] } }
          }
        }
      }
    },
    async () => ({ status: "ok" })
  );

  if (options.autoStartWorker ?? true) worker.start();

  return {
    app,
    services: { checkout, erp, inventory, metrics, orders, products, queue, tracer, worker }
  };
}

function createErrorResponse(code: string, message: string) {
  const context = getRequestContext();
  return {
    error: {
      code,
      message,
      requestId: context?.requestId ?? "unknown",
      correlationId: context?.correlationId ?? "unknown"
    }
  };
}

function extractOrderId(request: {
  params: unknown;
  body: unknown;
  orderId?: string;
}): string | null {
  if (request.orderId) return request.orderId;
  if (isRecord(request.params) && typeof request.params.orderId === "string") {
    return request.params.orderId;
  }
  if (isRecord(request.body) && typeof request.body.orderId === "string") {
    return request.body.orderId;
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
