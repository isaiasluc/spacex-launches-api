/** A fila de espera está cheia: a tarefa foi recusada sem rodar. */
export class QueueFullError extends Error {
  constructor() {
    super('Fila de espera cheia');
    this.name = 'QueueFullError';
  }
}

/**
 * Deixa rodar no máximo `maxConcurrent` tarefas ao mesmo tempo. As demais esperam numa fila
 * (ordem de chegada) de até `maxQueued` posições; com a fila cheia, a tarefa é recusada na hora.
 */
export class ConcurrencyLimiter {
  private active = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(
    private readonly maxConcurrent: number,
    private readonly maxQueued: number,
  ) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active < this.maxConcurrent) {
      this.active++;
    } else {
      if (this.waiting.length >= this.maxQueued) throw new QueueFullError();
      // Quem libera a vaga a repassa direto para cá, sem mexer em `active`.
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }

    try {
      return await task();
    } finally {
      this.release();
    }
  }

  private release(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.active--;
  }
}
