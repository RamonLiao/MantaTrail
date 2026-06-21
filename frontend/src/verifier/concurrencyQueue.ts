export function createQueue(limit: number) {
  let active = 0;
  const waiting: Array<() => void> = [];
  const next = () => {
    if (active >= limit) return;
    const w = waiting.shift();
    if (w) w();
  };
  return function run<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const start = () => {
        active++;
        task().then(resolve, reject).finally(() => {
          active--;
          next();
        });
      };
      if (active < limit) start();
      else waiting.push(start);
    });
  };
}
