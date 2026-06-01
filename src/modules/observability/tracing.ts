import { randomUUID } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { getRequestContext } from "../shared/request-context.js";

export interface Span {
  id: string;
  name: string;
  parentId?: string;
  correlationId?: string;
  startedAt: number;
  durationMs?: number;
  status?: "OK" | "ERROR";
}

export class Tracer {
  private readonly activeSpan = new AsyncLocalStorage<Span>();
  private readonly finishedSpans: Span[] = [];

  async withSpan<T>(name: string, operation: () => T | Promise<T>): Promise<T> {
    const parent = this.activeSpan.getStore();
    const context = getRequestContext();
    const span: Span = {
      id: randomUUID(),
      name,
      startedAt: Date.now(),
      ...(parent ? { parentId: parent.id } : {}),
      ...(context ? { correlationId: context.correlationId } : {})
    };
    try {
      const result = await this.activeSpan.run(span, operation);
      span.status = "OK";
      return result;
    } catch (error) {
      span.status = "ERROR";
      throw error;
    } finally {
      span.durationMs = Date.now() - span.startedAt;
      this.finishedSpans.push(span);
    }
  }

  getFinishedSpans(): readonly Span[] {
    return this.finishedSpans;
  }
}
