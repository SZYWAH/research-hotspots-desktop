import type { DocumentParseSnapshot } from "./documentReaderContract";

export const NATIVE_TEXT_PREPARATION_TIMEOUT_MS = 60_000;
export type DocumentParseLease = {
  started: Promise<DocumentParseSnapshot>;
  completed: Promise<DocumentParseSnapshot>;
  cancel: () => void;
};
type Clock = { set: (fn: () => void, ms: number) => unknown; clear: (id: unknown) => void };
const defaultClock: Clock = {
  set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};
const abortError = () => new DOMException("已取消文字准备", "AbortError");
export async function withNativeTextPreparationDeadline<T>(
  work: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal, clock: Clock = defaultClock,
): Promise<T> {
  const controller = new AbortController();
  let timer: unknown, abort: (() => void) | undefined;
  try {
    if (signal?.aborted) throw abortError();
    return await Promise.race([
      Promise.resolve().then(() => {
        if (controller.signal.aborted) throw abortError();
        return work(controller.signal);
      }),
      new Promise<never>((_, reject) => {
        abort = () => { reject(abortError()); controller.abort(); };
        signal?.addEventListener("abort", abort, { once: true });
        timer = clock.set(() => {
          reject(new Error("SIDERA_DOCUMENT_NATIVE_TEXT_PREPARATION_TIMEOUT")); controller.abort();
        }, NATIVE_TEXT_PREPARATION_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer !== undefined) clock.clear(timer);
    if (abort) signal?.removeEventListener("abort", abort);
  }
}
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  // Legacy callers only await started; cancellation must not create an unhandled rejection.
  void promise.catch(() => undefined);
  return { promise, resolve, reject };
}

/** One extraction at a time, including cleanup; each caller owns only its lease. */
export function createDocumentParseQueue<T>(
  execute: (input: T, signal: AbortSignal, progress: (value: DocumentParseSnapshot) => void) => Promise<DocumentParseSnapshot>,
  clock: Clock = defaultClock,
) {
  type Subscriber = {
    started: ReturnType<typeof deferred<DocumentParseSnapshot>>;
    completed: ReturnType<typeof deferred<DocumentParseSnapshot>>;
    progress?: (value: DocumentParseSnapshot) => void;
    finish: (value?: DocumentParseSnapshot, error?: unknown) => void;
  };
  type Job = { key: string; input: T; controller: AbortController; subscribers: Set<Subscriber>;
    latest?: DocumentParseSnapshot; done: boolean };
  const jobs = new Map<string, Job>();
  const waiting: Job[] = [];
  let active: Job | undefined;
  const pump = () => {
    if (active) return;
    const job = waiting.shift();
    if (!job) return;
    if (!job.subscribers.size || job.controller.signal.aborted) { pump(); return; }
    active = job;
    const progress = (value: DocumentParseSnapshot) => {
      if (job.controller.signal.aborted || job.done) return;
      job.latest = value;
      for (const subscriber of job.subscribers) {
        if (value.runId) subscriber.started.resolve(value);
        try { subscriber.progress?.(value); } catch { /* Consumer errors cannot strand other leases. */ }
      }
    };
    void Promise.resolve().then(() => {
      if (job.controller.signal.aborted || !job.subscribers.size) throw abortError();
      return execute(job.input, job.controller.signal, progress);
    })
      .then((value) => {
        job.done = true;
        for (const subscriber of [...job.subscribers]) subscriber.finish(value);
      }, (error: unknown) => {
        job.done = true;
        for (const subscriber of [...job.subscribers]) subscriber.finish(undefined, error);
      }).finally(() => {
        if (jobs.get(job.key) === job) jobs.delete(job.key);
        active = undefined;
        pump();
      });
  };
  return {
    isLive(key: string) {
      const job = jobs.get(key);
      return Boolean(job && !job.done && !job.controller.signal.aborted);
    },
    acquire(key: string, input: T, options: {
      signal?: AbortSignal; timeoutMs?: number; onProgress?: (value: DocumentParseSnapshot) => void;
    } = {}): DocumentParseLease {
      const started = deferred<DocumentParseSnapshot>(), completed = deferred<DocumentParseSnapshot>();
      if (options.signal?.aborted) {
        const error = abortError(); started.reject(error); completed.reject(error);
        return { started: started.promise, completed: completed.promise, cancel() {} };
      }
      let job = jobs.get(key);
      if (!job || job.done || job.controller.signal.aborted) {
        if (waiting.filter((item) => item.subscribers.size).length >= 16) {
          const error = new Error("SIDERA_DOCUMENT_PARSE_QUEUE_FULL");
          started.reject(error); completed.reject(error);
          return { started: started.promise, completed: completed.promise, cancel() {} };
        }
        job = { key, input, controller: new AbortController(), subscribers: new Set(), done: false };
        jobs.set(key, job); waiting.push(job);
      }
      const ownedJob = job;
      let finished = false, timer: unknown;
      const cancel = () => subscriber.finish(undefined, abortError());
      const subscriber: Subscriber = {
        started, completed, progress: options.onProgress,
        finish(value, error) {
          if (finished) return;
          finished = true;
          if (timer !== undefined) clock.clear(timer);
          options.signal?.removeEventListener("abort", cancel);
          ownedJob.subscribers.delete(subscriber);
          if (error !== undefined) { started.reject(error); completed.reject(error); }
          else if (value) { started.resolve(value); completed.resolve(value); }
          if (!ownedJob.done && !ownedJob.subscribers.size) {
            ownedJob.controller.abort();
            if (active !== ownedJob) {
              const index = waiting.indexOf(ownedJob);
              if (index >= 0) waiting.splice(index, 1);
              if (jobs.get(key) === ownedJob) jobs.delete(key);
            }
          }
        },
      };
      ownedJob.subscribers.add(subscriber);
      options.signal?.addEventListener("abort", cancel, { once: true });
      if (options.timeoutMs !== undefined) timer = clock.set(() => subscriber.finish(undefined,
        new Error("SIDERA_DOCUMENT_NATIVE_TEXT_PREPARATION_TIMEOUT")), options.timeoutMs);
      if (ownedJob.latest) {
        if (ownedJob.latest.runId) started.resolve(ownedJob.latest);
        try { subscriber.progress?.(ownedJob.latest); } catch { /* Keep the shared job alive. */ }
      }
      pump();
      return { started: started.promise, completed: completed.promise, cancel };
    },
  };
}
