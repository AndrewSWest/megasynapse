import { Request, Response, NextFunction, ErrorRequestHandler } from "express";
import { AppError, createAppError, logAppError, UsageLimitError, wrapStripeError } from "../utils/errors";
import { getCorrelationId } from "./correlationId";
import Stripe from "stripe";

function isAppError(error: unknown): error is AppError {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    "message" in error &&
    "userMessage" in error &&
    "statusCode" in error
  );
}

function toAppError(error: unknown, req: Request): AppError {
  if (isAppError(error)) {
    return error;
  }

  if (error instanceof UsageLimitError) {
    return error.toAppError();
  }

  if (error instanceof Stripe.errors.StripeError) {
    return wrapStripeError(error, { path: req.path });
  }

  if (error instanceof Error) {
    return createAppError("INTERNAL_ERROR", error.message, {
      context: { stack: error.stack, path: req.path },
    });
  }

  return createAppError("INTERNAL_ERROR", String(error), {
    context: { path: req.path },
  });
}

export const errorHandler: ErrorRequestHandler = (
  error: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void => {
  const correlationId = getCorrelationId(req);
  const appError = toAppError(error, req);

  logAppError(appError, correlationId, {
    method: req.method,
    path: req.path,
    userId: (req as any).user?.claims?.sub,
  });

  const isDevelopment = process.env.NODE_ENV === "development";

  res.status(appError.statusCode).json({
    error: {
      code: appError.code,
      message: appError.userMessage,
      correlationId,
      ...(isDevelopment && {
        devMessage: appError.message,
        context: appError.context,
      }),
    },
  });
};

export function sendAppError(res: Response, error: AppError, correlationId?: string): void {
  const isDevelopment = process.env.NODE_ENV === "development";

  res.status(error.statusCode).json({
    error: {
      code: error.code,
      message: error.userMessage,
      correlationId,
      ...(isDevelopment && {
        devMessage: error.message,
        context: error.context,
      }),
    },
  });
}
