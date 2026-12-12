/**
 * Códigos de erro do contrato da API (campo `error.code`).
 * O cliente decide o que mostrar pelo código, sem depender do texto da mensagem.
 */
export const ERROR_CODES = [
  'VALIDATION_ERROR', // 400: parâmetro inválido (page, id)
  'NOT_FOUND', // 404: lançamento não existe (ou não é da SpaceX)
  'ROUTE_NOT_FOUND', // 404: a rota não existe
  'UPSTREAM_ERROR', // 502: a LL2 falhou e não há cache
  'UPSTREAM_RATE_LIMITED', // 503: sem chamadas à LL2 disponíveis e sem cache
  'INTERNAL_ERROR', // 500: erro inesperado
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];
