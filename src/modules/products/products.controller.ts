import type { FastifyInstance } from "fastify";
import type { ProductsService } from "./products.service.js";

export function registerProductsController(app: FastifyInstance, service: ProductsService): void {
  app.get(
    "/products",
    {
      schema: {
        tags: ["products"],
        summary: "List catalog products using cache-aside",
        response: {
          200: {
            type: "object",
            required: ["data", "cache"],
            properties: {
              data: {
                type: "array",
                items: {
                  type: "object",
                  required: ["id", "name", "price", "availableStock"],
                  properties: {
                    id: { type: "string" },
                    name: { type: "string" },
                    price: { type: "integer" },
                    availableStock: { type: "integer" }
                  }
                }
              },
              cache: {
                type: "object",
                required: ["status", "ttlSeconds"],
                properties: {
                  status: { type: "string", enum: ["hit", "miss"] },
                  ttlSeconds: { type: "integer" }
                }
              }
            }
          }
        }
      }
    },
    async () => service.findAll()
  );
}
