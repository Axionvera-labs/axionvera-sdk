import { useCallback, useMemo } from 'react';
import {
  requestWalletSignature,
  StellarVaultWriter,
  type AmountInput,
  type StellarPreparedWriteTransaction,
  type StellarSorobanWriteConfig,
  type SubmitSignedTransactionOptions,
  type TransactionActionResult,
} from '@axionvera/core';

import { useAxionvera } from './provider';
import { useTransactionAction } from './useTransactionAction';

export interface UseVaultWriterOptions {
  contractId: string;
  rpcUrl?: string;
  networkPassphrase?: string;
  server?: StellarSorobanWriteConfig['server'];
  timeoutSeconds?: number;
  submitOptions?: SubmitSignedTransactionOptions;
}

export interface UseVaultWriterResult {
  writer: StellarVaultWriter | null;
  isSubmitting: boolean;
  error: Error | null;
  result: TransactionActionResult | null;
  hash: string | null;
  deposit(amount: AmountInput): Promise<TransactionActionResult>;
  withdraw(amount: AmountInput): Promise<TransactionActionResult>;
  claimRewards(): Promise<TransactionActionResult>;
  resetError(): void;
}

/**
 * React hook for live Soroban Vault write actions (`deposit`, `withdraw`, `claimRewards`).
 * Prepares unsigned transactions via {@link StellarVaultWriter}, signs with the connected wallet
 * from {@link AxionveraProvider}, and submits the signed XDR to Soroban RPC.
 */
export function useVaultWriter(options: UseVaultWriterOptions): UseVaultWriterResult {
  const context = useAxionvera();
  const { isSubmitting, error, result, hash, run, reset } =
    useTransactionAction<TransactionActionResult>();

  const writer = useMemo(() => {
    const sourcePublicKey = context.connection?.publicKey;

    if (!sourcePublicKey) {
      return null;
    }

    const config: StellarSorobanWriteConfig = {
      contractId: options.contractId,
      sourcePublicKey,
    };

    if (options.rpcUrl !== undefined) {
      config.rpcUrl = options.rpcUrl;
    }

    if (options.networkPassphrase !== undefined) {
      config.networkPassphrase = options.networkPassphrase;
    }

    if (options.server !== undefined) {
      config.server = options.server;
    }

    if (options.timeoutSeconds !== undefined) {
      config.timeoutSeconds = options.timeoutSeconds;
    }

    return new StellarVaultWriter(config);
  }, [
    context.connection?.publicKey,
    options.contractId,
    options.rpcUrl,
    options.networkPassphrase,
    options.server,
    options.timeoutSeconds,
  ]);

  const execute = useCallback(
    async (
      prepare: (
        vaultWriter: StellarVaultWriter,
        sourcePublicKey: string,
      ) => Promise<StellarPreparedWriteTransaction>,
    ): Promise<TransactionActionResult> =>
      run(async () => {
        const sourcePublicKey = context.connection?.publicKey;

        if (!context.wallet || !sourcePublicKey || !writer) {
          throw new Error('Connect a wallet before using Vault write actions');
        }

        const prepared = await prepare(writer, sourcePublicKey);

        const signed = await requestWalletSignature({
          wallet: context.wallet,
          request: prepared,
        });

        return writer.submitSignedTransaction(signed.signedXdr, options.submitOptions);
      }),
    [context.wallet, context.connection?.publicKey, writer, options.submitOptions, run],
  );

  const deposit = useCallback(
    (amount: AmountInput) =>
      execute((vaultWriter, sourcePublicKey) =>
        vaultWriter.prepareDeposit({ from: sourcePublicKey, amount }),
      ),
    [execute],
  );

  const withdraw = useCallback(
    (amount: AmountInput) =>
      execute((vaultWriter, sourcePublicKey) =>
        vaultWriter.prepareWithdraw({ to: sourcePublicKey, amount }),
      ),
    [execute],
  );

  const claimRewards = useCallback(
    () =>
      execute((vaultWriter, sourcePublicKey) =>
        vaultWriter.prepareClaimRewards({ address: sourcePublicKey }),
      ),
    [execute],
  );

  const resetError = useCallback(() => {
    reset();
  }, [reset]);

  return {
    writer,
    isSubmitting,
    error,
    result,
    hash,
    deposit,
    withdraw,
    claimRewards,
    resetError,
  };
}
