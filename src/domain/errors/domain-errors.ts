export class DomainError extends Error {
  constructor(
    message: string,
    public readonly code: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends DomainError {
  constructor(message: string) {
    super(message, 'VALIDATION_ERROR');
  }
}

export class HiggsfieldApiError extends DomainError {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly correlationId?: string,
    public readonly details?: unknown,
  ) {
    super(message, 'HIGGSFIELD_API_ERROR');
  }
}

export class PollingTimeoutError extends DomainError {
  constructor(
    public readonly requestId: string,
    public readonly lastStatus: string,
    public readonly elapsedMs: number,
  ) {
    super(
      `Timeout tras ${elapsedMs}ms esperando request ${requestId} (último estado: ${lastStatus}). Usa higgsfield_get_status para continuar consultando.`,
      'POLLING_TIMEOUT',
    );
  }
}
