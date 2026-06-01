import type { FastifyInstance } from "fastify";
import { OrderNotFoundError } from "../shared/errors.js";
import { errorResponseSchema } from "../shared/validation.js";
import type { OrdersRepository } from "./orders.repository.js";

export function registerOrdersController(app: FastifyInstance, orders: OrdersRepository): void {
  app.get<{ Params: { orderId: string } }>(
    "/orders/:orderId/status",
    {
      schema: {
        tags: ["orders"],
        summary: "Get asynchronous order status",
        params: {
          type: "object",
          required: ["orderId"],
          properties: { orderId: { type: "string" } }
        },
        response: {
          200: {
            type: "object",
            required: ["orderId", "status", "items", "createdAt", "updatedAt"],
            properties: {
              orderId: { type: "string" },
              status: { type: "string", enum: ["PENDING", "PROCESSING", "COMPLETED", "FAILED"] },
              items: {
                type: "array",
                items: {
                  type: "object",
                  required: ["productId", "quantity"],
                  properties: {
                    productId: { type: "string" },
                    quantity: { type: "integer" }
                  }
                }
              },
              createdAt: { type: "string", format: "date-time" },
              updatedAt: { type: "string", format: "date-time" }
            }
          },
          404: errorResponseSchema
        }
      }
    },
    async (request) => {
      const order = orders.findById(request.params.orderId);
      if (!order) throw new OrderNotFoundError(request.params.orderId);
      return {
        orderId: order.id,
        status: order.status,
        items: order.items,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt
      };
    }
  );
}
