import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  TransactionAbortedError,
  TransactionTimeoutError,
  ValidationError,
  waitForTransaction,
} from '@axionvera/core';
import type { TransactionResult } from '@axionvera/core';

export type TransactionPollingStatus = 'idle' | 'polling' | 'success' | 'failed' | 'timeout' | 'error';

export interface UseTransactionStatusOptions {
  /** Milliseconds to wait between polls. Defaults to 1000. */
  interval?: number;
  /** Maximum number of polling attempts before timing out. Defaults to 30. */
  maxAttempts?: number;
}

export interface UseTransactionStatusResult {
  status: TransactionPollingStatus;
  isIdle: boolean;
  isPolling: boolean;
  isSuccess: boolean;
  isFailed: boolean;
  isTimeout: boolean;
  isError: boolean;
  error: Error | null;
  result: TransactionResult | null;
  hash: string | null;
  /** Start polling for the given transaction hash. */
  poll(hash: string, lookup: (hash: string) => Promise<TransactionResult>): void;
  /** Reset the hook to idle state. */
  reset(): void;
}

function toError(caught: unknown): Error {
  return caught instanceof Error ? caught : new Error(String(caught));
}

/**
 * React hook for polling and exposing transaction status.
 * 
 * This hook provides a clean way to track transaction hashes after SDK write actions.
 * It uses the core waitForTransaction helper with injected delay for testability.
 * 
 * @example
 * ```tsx
 * const { status, result, poll, reset } = useTransactionStatus();
 * 
 * // Start polling when you have a hash
 * poll(txHash, async (hash) => await rpc.getTransaction(hash));
 * ```
 */
export function useTransactionStatus(
  options: UseTransactionStatusOptions = {}
): UseTransactionStatusResult {
  const interval = options.interval ?? 1000;
  const maxAttempts = options.maxAttempts ?? 30;

  const [status, setStatus] = useState<TransactionPollingStatus>('idle');
  const [error, setError] = useState<Error | null>(null);
  const [result, setResult] = useState<TransactionResult | null>(null);
  const [hash, setHash] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const pollIdRef = useRef(0);
  const mountedRef = useRef(true);

  const reset = useCallback(() => {
    pollIdRef.current += 1;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setStatus('idle');
    setError(null);
    setResult(null);
    setHash(null);
  }, []);

  const poll = useCallback(
    async (txHash: string, lookup: (hash: string) => Promise<TransactionResult>) => {
      // Reset any ongoing polling
      reset();

      // Validate inputs
      if (!txHash || typeof txHash !== 'string' || !txHash.trim()) {
        const validationError = new ValidationError('Transaction hash is required');
        setStatus('error');
        setError(validationError);
        return;
      }

      if (typeof lookup !== 'function') {
        const validationError = new ValidationError('Lookup function is required');
        setStatus('error');
        setError(validationError);
        return;
      }

      const currentPollId = ++pollIdRef.current;
      const trimmedHash = txHash.trim();
      setHash(trimmedHash);
      setStatus('polling');
      setError(null);
      setResult(null);

      const abortController = new AbortController();
      abortControllerRef.current = abortController;

      try {
        const txResult = await waitForTransaction({
          lookup,
          hash: trimmedHash,
          interval,
          maxAttempts,
          signal: abortController.signal
        });

        if (!mountedRef.current || abortController.signal.aborted || pollIdRef.current !== currentPollId) {
          return;
        }

        if (txResult.status === 'success' || txResult.status === 'failed') {
          setResult(txResult);
          setStatus(txResult.status);
          abortControllerRef.current = null;
        }
      } catch (caught) {
        if (!mountedRef.current || abortController.signal.aborted || pollIdRef.current !== currentPollId) {
          return;
        }

        if (caught instanceof TransactionAbortedError) {
          return;
        }

        abortControllerRef.current = null;

        if (caught instanceof TransactionTimeoutError) {
          setStatus('timeout');
          setError(caught);
          return;
        }

        const nextError = toError(caught);
        setError(nextError);
        setStatus('error');
        setResult(null);
      }
    },
    [reset, interval, maxAttempts]
  );

  // Cleanup on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      pollIdRef.current += 1;
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
    };
  }, []);

  return useMemo(
    () => ({
      status,
      isIdle: status === 'idle',
      isPolling: status === 'polling',
      isSuccess: status === 'success',
      isFailed: status === 'failed',
      isTimeout: status === 'timeout',
      isError: status === 'error',
      error,
      result,
      hash,
      poll,
      reset
    }),
    [status, error, result, hash, poll, reset]
  );
}
