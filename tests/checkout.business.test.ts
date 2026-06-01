import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";

const item = { productId: "case-iphone-15", quantity: 1 };

describe("POST /checkout business rules", () => {
  const apps: Array<Awaited<ReturnType<typeof createApp>>["app"]> = [];

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  it("creates a pending order and exposes its status", async () => {
    const { app, services } = await createApp({ autoStartWorker: false });
    apps.push(app);

    const response = await checkout(app, "creation-key");
    expect(response.statusCode).toBe(202);
    const body = response.json();
    expect(body.statusUrl).toBe(`/orders/${body.orderId}/status`);
    expect(services.queue.size()).toBe(1);

    const status = await app.inject({ method: "GET", url: body.statusUrl });
    expect(status.json()).toMatchObject({ orderId: body.orderId, status: "PENDING", items: [item] });
  });

  it("rejects checkout when stock is unavailable", async () => {
    const { app, services } = await createApp({
      autoStartWorker: false,
      initialStock: { "case-iphone-15": 0 }
    });
    apps.push(app);

    const response = await checkout(app, "out-of-stock-key");
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe("OUT_OF_STOCK");
    expect(response.json().error).toMatchObject({
      requestId: expect.any(String),
      correlationId: expect.any(String)
    });
    expect(services.metrics.get("stock_reservation_failed_total")).toBe(1);
  });

  it("returns an existing order for an idempotent retry", async () => {
    const { app, services } = await createApp({ autoStartWorker: false });
    apps.push(app);

    await app.inject({ method: "GET", url: "/products" });
    const [first, retry] = await Promise.all([
      checkout(app, "retry-key"),
      checkout(app, "retry-key")
    ]);
    expect(first.statusCode).toBe(202);
    expect(retry.statusCode).toBe(202);
    expect(first.json().orderId).toBe(retry.json().orderId);
    expect(services.queue.size()).toBe(1);
    expect(services.inventory.getAvailableStock(item.productId)).toBe(9);
    expect(services.metrics.get("idempotency_hit_total")).toBe(1);
    const products = await app.inject({ method: "GET", url: "/products" });
    expect(products.json().cache.status).toBe("hit");
    expect(products.json().data[0].availableStock).toBe(9);
  });

  it("rejects reusing an idempotency key with a different payload", async () => {
    const { app } = await createApp({ autoStartWorker: false });
    apps.push(app);

    await checkout(app, "conflicting-key");
    const response = await app.inject({
      method: "POST",
      url: "/checkout",
      headers: {
        "idempotency-key": "conflicting-key",
        "x-correlation-id": "corr-client-provided"
      },
      payload: { items: [{ ...item, quantity: 2 }] }
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error).toMatchObject({
      code: "IDEMPOTENCY_CONFLICT",
      requestId: expect.any(String),
      correlationId: "corr-client-provided"
    });
  });

  it("validates headers, payloads, missing orders and health", async () => {
    const { app } = await createApp({ autoStartWorker: false });
    apps.push(app);

    const missingHeader = await app.inject({ method: "POST", url: "/checkout", payload: { items: [item] } });
    expect(missingHeader.statusCode).toBe(400);
    const invalidBody = await app.inject({
      method: "POST",
      url: "/checkout",
      headers: { "idempotency-key": "invalid-key" },
      payload: { items: [{ ...item, quantity: 0 }] }
    });
    expect(invalidBody.statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url: "/orders/missing/status" })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/health" })).json()).toEqual({ status: "ok" });
    expect((await app.inject({ method: "GET", url: "/metrics" })).body).toContain("http_requests_total");
  });
});

function checkout(app: Awaited<ReturnType<typeof createApp>>["app"], key: string) {
  return app.inject({
    method: "POST",
    url: "/checkout",
    headers: { "idempotency-key": key },
    payload: { items: [item] }
  });
}
