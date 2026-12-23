export interface SingleFlight<T> {
  run(operation: () => Promise<T>): Promise<T>;
  runFresh(operation: () => Promise<T>): Promise<T>;
}

export function createSingleFlight<T>(): SingleFlight<T> {
  let inFlight: Promise<T> | null = null;

  return {
    run(operation) {
      if (inFlight) return inFlight;

      const request = operation();
      inFlight = request;
      const clear = () => {
        if (inFlight === request) inFlight = null;
      };
      request.then(clear, clear);
      return request;
    },

    async runFresh(operation) {
      while (inFlight) {
        const pending = inFlight;
        try {
          await pending;
        } catch {
          // A failed earlier request must not prevent a fresh request.
        }
      }
      return this.run(operation);
    },
  };
}