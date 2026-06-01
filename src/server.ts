import { createApp } from "./app.js";

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "0.0.0.0";
const { app } = await createApp({
  erpMode: parseErpMode(process.env.ERP_MODE),
  erpLatencyMs: Number(process.env.ERP_LATENCY_MS ?? 1000),
  logLevel: process.env.LOG_LEVEL ?? "info"
});

await app.listen({ port, host });

function parseErpMode(value: string | undefined): "success" | "failure" {
  if (value === "failure") return value;
  return "success";
}
