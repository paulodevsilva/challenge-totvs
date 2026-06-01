import { randomUUID } from "node:crypto";
import { CheckoutProcessingError, OrderNotFoundError } from "../shared/errors.js";
import type { CheckoutItem } from "../shared/validation.js";

export type OrderStatus = "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";

export interface Order {
  id: string;
  items: CheckoutItem[];
  status: OrderStatus;
  createdAt: string;
  updatedAt: string;
}

export class OrdersRepository {
  private readonly orders = new Map<string, Order>();

  constructor(private readonly now: () => Date = () => new Date()) {}

  create(items: CheckoutItem[]): Order {
    const timestamp = this.now().toISOString();
    const order: Order = {
      id: `ord_${randomUUID()}`,
      items: items.map((item) => ({ ...item })),
      status: "PENDING",
      createdAt: timestamp,
      updatedAt: timestamp
    };
    this.orders.set(order.id, order);
    return cloneOrder(order);
  }

  findById(orderId: string): Order | undefined {
    const order = this.orders.get(orderId);
    return order ? cloneOrder(order) : undefined;
  }

  updateStatus(orderId: string, status: OrderStatus): Order {
    const order = this.orders.get(orderId);
    if (!order) throw new OrderNotFoundError(orderId);
    if (!isAllowedTransition(order.status, status)) {
      throw new CheckoutProcessingError(`Invalid order transition: ${order.status} -> ${status}`);
    }
    order.status = status;
    order.updatedAt = this.now().toISOString();
    return cloneOrder(order);
  }
}

function isAllowedTransition(current: OrderStatus, next: OrderStatus): boolean {
  return (
    (current === "PENDING" && next === "PROCESSING") ||
    (current === "PROCESSING" && (next === "COMPLETED" || next === "FAILED"))
  );
}

function cloneOrder(order: Order): Order {
  return { ...order, items: order.items.map((item) => ({ ...item })) };
}
