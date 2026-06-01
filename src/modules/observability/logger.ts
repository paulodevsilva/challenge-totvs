import pino, { type Logger } from "pino";
import { getRequestContext } from "../shared/request-context.js";

export function createLogger(level = process.env.LOG_LEVEL ?? "info"): Logger {
  return pino({ level });
}

export function logWithContext(
  logger: Logger,
  fields: Record<string, unknown>,
  event: string
): void {
  logger.info({ ...getRequestContext(), ...fields, event }, event);
}
