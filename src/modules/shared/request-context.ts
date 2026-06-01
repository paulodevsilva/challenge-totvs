import { AsyncLocalStorage } from "node:async_hooks";

export interface RequestContext {
  requestId: string;
  correlationId: string;
}

const requestContext = new AsyncLocalStorage<RequestContext>();

export function runWithRequestContext<T>(context: RequestContext, callback: () => T): T {
  return requestContext.run(context, callback);
}

export function enterRequestContext(context: RequestContext): void {
  requestContext.enterWith(context);
}

export function getRequestContext(): RequestContext | undefined {
  return requestContext.getStore();
}
