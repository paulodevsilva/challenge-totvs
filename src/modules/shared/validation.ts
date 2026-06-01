import { z } from "zod";

export const checkoutItemSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().int().positive()
});

export const checkoutSchema = z.object({
  items: z.array(checkoutItemSchema).min(1)
});

export type CheckoutInput = z.infer<typeof checkoutSchema>;
export type CheckoutItem = z.infer<typeof checkoutItemSchema>;

export const errorResponseSchema = {
  type: "object",
  required: ["error"],
  properties: {
    error: {
      type: "object",
      required: ["code", "message", "requestId", "correlationId"],
      properties: {
        code: {
          type: "string",
          enum: [
            "VALIDATION_ERROR",
            "OUT_OF_STOCK",
            "PRODUCT_NOT_FOUND",
            "ORDER_NOT_FOUND",
            "IDEMPOTENCY_CONFLICT",
            "CHECKOUT_PROCESSING_ERROR",
            "INTERNAL_ERROR"
          ]
        },
        message: { type: "string" },
        requestId: { type: "string" },
        correlationId: { type: "string" }
      }
    }
  }
} as const;
