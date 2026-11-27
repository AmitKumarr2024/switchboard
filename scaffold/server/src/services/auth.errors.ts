export class AuthFlowError extends Error {
  constructor(
    readonly statusCode: number,
    readonly publicMessage: string,
  ) {
    super(publicMessage);
    this.name = 'AuthFlowError';
  }
}
