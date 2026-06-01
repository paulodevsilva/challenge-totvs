import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";

const item = { productId: "case-iphone-15", quantity: 1 };

describe("checkout worker", () => {
  const apps: Array<Awaited<ReturnType<typeof createApp>>["app"]> = [];

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  it("transitions a pending order to completed", async () => {
    const { app, services } = await createApp({ autoStartWorker: false, erpLatencyMs: 0 });
    apps.push(app);
    const { orderId } = await createOrder(app, "worker-success");

    expect(await services.worker.processNext()).toBe(true);
    expect(services.orders.findById(orderId)?.status).toBe("COMPLETED");
    expect(services.metrics.get("checkout_completed_total")).toBe(1);
    expect(await services.worker.processNext()).toBe(false);
    expect(services.tracer.getFinishedSpans().map((span) => span.name)).toContain("fakeErp.bill");
  });

  it("marks an ERP failure and releases reserved stock", async () => {
    const { app, services } = await createApp({
      autoStartWorker: false,
      erpLatencyMs: 0,
      erpMode: "failure"
    });
    apps.push(app);
    const { orderId } = await createOrder(app, "worker-failure");
    expect(services.inventory.getAvailableStock(item.productId)).toBe(9);

    await services.worker.processNext();
    expect(services.orders.findById(orderId)?.status).toBe("FAILED");
    expect(services.inventory.getAvailableStock(item.productId)).toBe(10);
    expect(services.metrics.get("checkout_failed_total")).toBe(1);
  });

  it("does not reprocess an already completed order", async () => {
    const { app, services } = await createApp({ autoStartWorker: false, erpLatencyMs: 0 });
    apps.push(app);
    const { orderId } = await createOrder(app, "worker-duplicate");

    await services.worker.processNext();
    services.queue.publish(orderId);
    expect(await services.worker.processNext()).toBe(true);
    expect(services.orders.findById(orderId)?.status).toBe("COMPLETED");
    expect(services.metrics.get("checkout_completed_total")).toBe(1);
  });

  it("rejects invalid order transitions", async () => {
    const { app, services } = await createApp({ autoStartWorker: false });
    apps.push(app);
    const { orderId } = await createOrder(app, "invalid-transition");

    expect(() => services.orders.updateStatus(orderId, "COMPLETED")).toThrow(
      "Invalid order transition: PENDING -> COMPLETED"
    );
  });
});

async function createOrder(app: Awaited<ReturnType<typeof createApp>>["app"], key: string) {
  const response = await app.inject({
    method: "POST",
    url: "/checkout",
    headers: { "idempotency-key": key },
    payload: { items: [item] }
  });
  expect(response.statusCode).toBe(202);
  return response.json<{ orderId: string }>();
}
