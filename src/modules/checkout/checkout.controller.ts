import type { FastifyInstance } from "fastify";
import type { CheckoutService } from "./checkout.service.js";
import { checkoutSchema, errorResponseSchema } from "../shared/validation.js";
import { AppError } from "../shared/errors.js";

export function registerCheckoutController(app: FastifyInstance, service: CheckoutService): void {
  app.post(
    "/checkout",
    {
      schema: {
        tags: ["checkout"],
        summary: "Reserve stock and enqueue an asynchronous checkout",
        headers: {
          type: "object",
          required: ["idempotency-key"],
          properties: {
            "idempotency-key": { type: "string", minLength: 1 }
          }
        },
        body: {
          type: "object",
          required: ["items"],
          properties: {
            items: {
              type: "array",
              minItems: 1,
              items: {
                type: "object",
                required: ["productId", "quantity"],
                properties: {
                  productId: { type: "string", minLength: 1 },
                  quantity: { type: "integer", minimum: 1 }
                }
              }
            }
          }
        },
        response: {
          202: {
            type: "object",
            required: ["orderId", "statusUrl"],
            properties: {
              orderId: { type: "string" },
              statusUrl: { type: "string" }
            }
          },
          400: errorResponseSchema,
          409: errorResponseSchema
        }
      }
    },
    async (request, reply) => {
      const idempotencyKey = request.headers["idempotency-key"];
      if (typeof idempotencyKey !== "string" || idempotencyKey.length === 0) {
        throw new AppError(400, "VALIDATION_ERROR", "Idempotency-Key header is required");
      }
      const input = checkoutSchema.parse(request.body);
      const result = await service.checkout(idempotencyKey, input);
      request.orderId = result.orderId;
      return reply.code(202).send(result);
    }
  );
}
