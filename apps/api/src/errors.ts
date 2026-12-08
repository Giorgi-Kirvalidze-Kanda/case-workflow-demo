import {
  WorkflowExecutionAlreadyStartedError,
  WorkflowNotFoundError,
  WorkflowUpdateFailedError,
  WorkflowUpdateRPCTimeoutOrCancelledError,
} from '@temporalio/client';
import { ApplicationFailure } from '@temporalio/common';
import type { ErrorRequestHandler } from 'express';
import { z } from 'zod';

export const handleErrors: ErrorRequestHandler = (error, _req, res, _next) => {
  const [status, message] = describe(error);
  if (status >= 500) console.error(error);
  res.status(status).json({ error: message });
};

function describe(error: unknown): [number, string] {
  if (error instanceof z.ZodError) return [400, z.prettifyError(error)];
  if (error instanceof SyntaxError) return [400, 'The request is not valid JSON'];
  if (error instanceof WorkflowUpdateFailedError) {
    if (error.cause instanceof ApplicationFailure && error.cause.type === 'NotAllowed')
      return [409, error.cause.message];
    return [502, 'The LMS is not answering. Try again in a moment.'];
  }
  if (error instanceof WorkflowUpdateRPCTimeoutOrCancelledError) {
    return [503, 'The worker is not running. The case is safe, so try again when it is back.'];
  }
  if (error instanceof WorkflowNotFoundError) return [409, 'This case is closed or does not exist.'];
  if (error instanceof WorkflowExecutionAlreadyStartedError) return [409, 'This case was already submitted.'];
  return [500, 'Something went wrong on the server.'];
}
