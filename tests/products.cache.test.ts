import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";

describe("GET /products cache-aside", () => {
  const apps: Array<Awaited<ReturnType<typeof createApp>>["app"]> = [];

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  it("returns miss, hit and miss after TTL expiration", async () => {
    let now = 1_000;
    const { app, services } = await createApp({
      cacheTtlSeconds: 30,
      nowMilliseconds: () => now,
      autoStartWorker: false
    });
    apps.push(app);

    const first = await app.inject({ method: "GET", url: "/products" });
    expect(first.statusCode).toBe(200);
    expect(first.json().cache).toEqual({ status: "miss", ttlSeconds: 30 });

    const second = await app.inject({ method: "GET", url: "/products" });
    expect(second.json().cache.status).toBe("hit");

    now += 30_001;
    const third = await app.inject({ method: "GET", url: "/products" });
    expect(third.json().cache.status).toBe("miss");
    expect(services.metrics.get("products_cache_hit_total")).toBe(1);
    expect(services.metrics.get("products_cache_miss_total")).toBe(2);
  });
});
