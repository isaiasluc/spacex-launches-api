import { describe, expect, it } from 'vitest';
import { ConcurrencyLimiter, QueueFullError } from '../../src/lib/concurrency-limiter';

/** Tarefa que só termina quando o teste chama `finish`. */
function deferred<T = void>() {
  let finish!: (value: T) => void;
  let fail!: (error: unknown) => void;
  const promise = new Promise<T>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  return { promise, finish, fail };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('ConcurrencyLimiter', () => {
  it('roda no máximo maxConcurrent tarefas ao mesmo tempo', async () => {
    const limiter = new ConcurrencyLimiter(2, 10);
    const tasks = Array.from({ length: 4 }, () => deferred());
    let running = 0;
    let maxRunning = 0;

    const results = tasks.map((task) =>
      limiter.run(async () => {
        running++;
        maxRunning = Math.max(maxRunning, running);
        await task.promise;
        running--;
      }),
    );

    await flush();
    expect(running).toBe(2);

    for (const task of tasks) {
      task.finish();
      await flush();
    }
    await Promise.all(results);

    expect(maxRunning).toBe(2);
  });

  it('libera a fila em ordem de chegada', async () => {
    const limiter = new ConcurrencyLimiter(1, 10);
    const first = deferred();
    const order: number[] = [];

    const results = [
      limiter.run(() => first.promise),
      limiter.run(async () => {
        order.push(2);
      }),
      limiter.run(async () => {
        order.push(3);
      }),
    ];

    first.finish();
    await Promise.all(results);

    expect(order).toEqual([2, 3]);
  });

  it('recusa na hora quando a fila está cheia, sem rodar a tarefa', async () => {
    const limiter = new ConcurrencyLimiter(1, 1);
    const blocker = deferred();
    let ran = false;

    const running = limiter.run(() => blocker.promise);
    const queued = limiter.run(async () => undefined);

    await expect(
      limiter.run(async () => {
        ran = true;
      }),
    ).rejects.toBeInstanceOf(QueueFullError);
    expect(ran).toBe(false);

    blocker.finish();
    await Promise.all([running, queued]);
  });

  it('libera a vaga quando a tarefa falha', async () => {
    const limiter = new ConcurrencyLimiter(1, 0);

    await expect(limiter.run(() => Promise.reject(new Error('falhou')))).rejects.toThrow('falhou');
    await expect(limiter.run(async () => 'ok')).resolves.toBe('ok');
  });
});
