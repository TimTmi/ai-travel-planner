import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  MethodNotAllowedException,
  NotFoundException,
} from '@nestjs/common';
import { errorFields, logger } from '../observability/logger';
import { ProblemException } from './problem.exception';

interface HttpResponse {
  setHeader(name: string, value: string): unknown;
  status(code: number): HttpResponse;
  type(value: string): HttpResponse;
  json(body: unknown): unknown;
}

function toProblemException(exception: unknown): ProblemException {
  if (exception instanceof ProblemException) {
    return exception;
  }

  if (exception instanceof NotFoundException || exception instanceof MethodNotAllowedException) {
    return new ProblemException('not-found', 'The requested resource was not found.');
  }

  return new ProblemException('internal', 'An unexpected error occurred.');
}

@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<HttpResponse>();
    const problem = toProblemException(exception);

    // The client gets a generic detail; the log keeps the error's name and message (scrubbed).
    if (problem.status >= 500 && !(exception instanceof ProblemException)) {
      logger.error('http.unhandled_error', { error: errorFields(exception) });
    }

    if (problem.status === 401) {
      response.setHeader('WWW-Authenticate', 'Bearer');
    }

    response.status(problem.status).type('application/problem+json').json(problem.body);
  }
}
