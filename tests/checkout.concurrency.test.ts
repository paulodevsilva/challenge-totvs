import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";

describe("stock reservation concurrency", () => {
  const apps: Array<Awaited<ReturnType<typeof createApp>>["app"]> = [];

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  it("allows exactly one of 100 concurrent checkouts when stock is one", async () => {
    const { app, services } = await createApp({
      autoStartWorker: false,
      initialStock: { "case-iphone-15": 1 }
    });
    apps.push(app);

    const responses = await Promise.all(
      Array.from({ length: 100 }, (_, index) =>
        app.inject({
          method: "POST",
          url: "/checkout",
          headers: { "idempotency-key": `concurrency-${index}` },
          payload: { items: [{ productId: "case-iphone-15", quantity: 1 }] }
        })
      )
    );

    expect(responses.filter((response) => response.statusCode === 202)).toHaveLength(1);
    expect(responses.filter((response) => response.statusCode === 409)).toHaveLength(99);
    expect(services.inventory.getAvailableStock("case-iphone-15")).toBe(0);
    expect(services.metrics.get("stock_reservation_failed_total")).toBe(99);
  });

  it("aggregates duplicate product lines before reserving", async () => {
    const { app, services } = await createApp({
      autoStartWorker: false,
      initialStock: { "case-iphone-15": 1 }
    });
    apps.push(app);

    const response = await app.inject({
      method: "POST",
      url: "/checkout",
      headers: { "idempotency-key": "duplicate-lines" },
      payload: { items: [
        { productId: "case-iphone-15", quantity: 1 },
        { productId: "case-iphone-15", quantity: 1 }
      ] }
    });
    expect(response.statusCode).toBe(409);
    expect(services.inventory.getAvailableStock("case-iphone-15")).toBe(1);
  });
});
