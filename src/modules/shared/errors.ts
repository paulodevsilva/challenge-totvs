export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "AppError";
  }
}

export class OutOfStockError extends AppError {
  constructor(productId: string) {
    super(409, "OUT_OF_STOCK", `Insufficient stock for product ${productId}`);
  }
}

export class ProductNotFoundError extends AppError {
  constructor(productId: string) {
    super(404, "PRODUCT_NOT_FOUND", `Product ${productId} was not found`);
  }
}

export class OrderNotFoundError extends AppError {
  constructor(orderId: string) {
    super(404, "ORDER_NOT_FOUND", `Order ${orderId} was not found`);
  }
}

export class CheckoutProcessingError extends AppError {
  constructor(message: string) {
    super(409, "CHECKOUT_PROCESSING_ERROR", message);
  }
}

export class IdempotencyConflictError extends AppError {
  constructor() {
    super(409, "IDEMPOTENCY_CONFLICT", "Idempotency-Key was already used with another payload");
  }
}
