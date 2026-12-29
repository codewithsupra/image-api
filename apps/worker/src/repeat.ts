/** Runs a task now and then again after each pause, never two at once. */
export function repeat(
  task: () => Promise<unknown>,
  pauseMs: number,
  onError: (e: unknown) => void,
) {
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;

  async function run() {
    try {
      await task();
    } catch (error) {
      if (!stopped) onError(error);
    }
    if (!stopped) timer = setTimeout(run, pauseMs);
  }
  void run();

  return function stop() {
    stopped = true;
    clearTimeout(timer);
  };
}
