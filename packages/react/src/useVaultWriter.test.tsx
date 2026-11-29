// @vitest-environment jsdom

import { act, cleanup, renderHook } from '@testing-library/react';
import React from 'react';
import {
  StellarVaultWriter,
  type StellarPreparedWriteTransaction,
  type TransactionActionResult,
  type WalletConnector,
} from '@axionvera/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AxionveraProvider } from './provider';
import { useVaultWriter } from './useVaultWriter';
import { useWallet } from './useWallet';

const CONTRACT_ID = 'vault-contract-id';
const WALLET_ADDRESS = 'GTESTVAULTWRITER';
const UNSIGNED_XDR = 'AAAAAAAAAA==';
const SIGNED_XDR = 'BBBBBBBBBB==';
const PASSPHRASE = 'Test SDF Network ; September 2015';

const PREPARED: StellarPreparedWriteTransaction = {
  unsignedXdr: UNSIGNED_XDR,
  networkPassphrase: PASSPHRASE,
  accountToSign: WALLET_ADDRESS,
  signerPublicKey: WALLET_ADDRESS,
  contractId: CONTRACT_ID,
  method: 'deposit',
  args: [],
};

const SUCCESS: TransactionActionResult = {
  hash: 'vault-tx-hash',
  status: 'success',
  ledger: 456,
};

function createWallet() {
  const signTransaction = vi.fn().mockResolvedValue(SIGNED_XDR);

  const wallet: WalletConnector = {
    id: 'test-wallet',
    name: 'Test Wallet',
    connect: async () => ({
      publicKey: WALLET_ADDRESS,
      network: 'testnet',
    }),
    signTransaction,
  };

  return { wallet, signTransaction };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('useVaultWriter', () => {
  it('has no writer until the wallet is connected', () => {
    const { wallet } = createWallet();

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AxionveraProvider wallet={wallet}>{children}</AxionveraProvider>
    );

    const { result } = renderHook(() => useVaultWriter({ contractId: CONTRACT_ID }), {
      wrapper,
    });

    expect(result.current.writer).toBeNull();
    expect(result.current.hash).toBeNull();
  });

  it('creates a StellarVaultWriter from the connected wallet', async () => {
    const { wallet } = createWallet();

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AxionveraProvider wallet={wallet}>{children}</AxionveraProvider>
    );

    const { result } = renderHook(
      () => ({
        wallet: useWallet(),
        vault: useVaultWriter({ contractId: CONTRACT_ID }),
      }),
      { wrapper },
    );

    await act(async () => {
      await result.current.wallet.connect();
    });

    expect(result.current.vault.writer).toBeInstanceOf(StellarVaultWriter);
  });

  it('prepares, signs, and submits deposit, withdraw, and claimRewards', async () => {
    const { wallet, signTransaction } = createWallet();

    const prepareDeposit = vi
      .spyOn(StellarVaultWriter.prototype, 'prepareDeposit')
      .mockResolvedValue(PREPARED);
    const prepareWithdraw = vi
      .spyOn(StellarVaultWriter.prototype, 'prepareWithdraw')
      .mockResolvedValue({ ...PREPARED, method: 'withdraw' });
    const prepareClaimRewards = vi
      .spyOn(StellarVaultWriter.prototype, 'prepareClaimRewards')
      .mockResolvedValue({ ...PREPARED, method: 'claim_rewards' });
    const submit = vi
      .spyOn(StellarVaultWriter.prototype, 'submitSignedTransaction')
      .mockResolvedValue(SUCCESS);

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AxionveraProvider wallet={wallet}>{children}</AxionveraProvider>
    );

    const { result } = renderHook(
      () => ({
        wallet: useWallet(),
        vault: useVaultWriter({ contractId: CONTRACT_ID }),
      }),
      { wrapper },
    );

    await act(async () => {
      await result.current.wallet.connect();
    });

    await act(async () => {
      await expect(result.current.vault.deposit(100n)).resolves.toBe(SUCCESS);
    });

    expect(prepareDeposit).toHaveBeenCalledWith({ from: WALLET_ADDRESS, amount: 100n });
    expect(signTransaction).toHaveBeenCalledWith(UNSIGNED_XDR, {
      networkPassphrase: PASSPHRASE,
      accountToSign: WALLET_ADDRESS,
    });
    expect(submit).toHaveBeenCalledWith(SIGNED_XDR, undefined);
    expect(result.current.vault.hash).toBe('vault-tx-hash');
    expect(result.current.vault.result).toBe(SUCCESS);

    await act(async () => {
      await expect(result.current.vault.withdraw(50n)).resolves.toBe(SUCCESS);
    });
    expect(prepareWithdraw).toHaveBeenCalledWith({ to: WALLET_ADDRESS, amount: 50n });

    await act(async () => {
      await expect(result.current.vault.claimRewards()).resolves.toBe(SUCCESS);
    });
    expect(prepareClaimRewards).toHaveBeenCalledWith({ address: WALLET_ADDRESS });
  });

  it('forwards submitOptions to submitSignedTransaction', async () => {
    const { wallet } = createWallet();

    vi.spyOn(StellarVaultWriter.prototype, 'prepareDeposit').mockResolvedValue(PREPARED);
    const submit = vi
      .spyOn(StellarVaultWriter.prototype, 'submitSignedTransaction')
      .mockResolvedValue(SUCCESS);

    const submitOptions = {
      poll: false,
      pollIntervalMs: 250,
      maxPollAttempts: 5,
    };

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AxionveraProvider wallet={wallet}>{children}</AxionveraProvider>
    );

    const { result } = renderHook(
      () => ({
        wallet: useWallet(),
        vault: useVaultWriter({ contractId: CONTRACT_ID, submitOptions }),
      }),
      { wrapper },
    );

    await act(async () => {
      await result.current.wallet.connect();
    });

    await act(async () => {
      await result.current.vault.deposit(100n);
    });

    expect(submit).toHaveBeenCalledWith(SIGNED_XDR, submitOptions);
  });

  it('requires a connected wallet before write actions', async () => {
    const { wallet, signTransaction } = createWallet();
    const prepareDeposit = vi.spyOn(StellarVaultWriter.prototype, 'prepareDeposit');

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AxionveraProvider wallet={wallet}>{children}</AxionveraProvider>
    );

    const { result } = renderHook(() => useVaultWriter({ contractId: CONTRACT_ID }), {
      wrapper,
    });

    await act(async () => {
      await expect(result.current.deposit(100n)).rejects.toThrow(
        'Connect a wallet before using Vault write actions',
      );
    });

    expect(prepareDeposit).not.toHaveBeenCalled();
    expect(signTransaction).not.toHaveBeenCalled();
  });

  it('tracks isSubmitting and clears errors with resetError', async () => {
    const { wallet } = createWallet();
    const failure = new Error('Vault preparation failed');

    const prepareDeposit = vi
      .spyOn(StellarVaultWriter.prototype, 'prepareDeposit')
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce(PREPARED);

    let resolveSubmission!: (value: TransactionActionResult) => void;
    vi.spyOn(StellarVaultWriter.prototype, 'submitSignedTransaction').mockReturnValue(
      new Promise<TransactionActionResult>((resolve) => {
        resolveSubmission = resolve;
      }),
    );

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AxionveraProvider wallet={wallet}>{children}</AxionveraProvider>
    );

    const { result } = renderHook(
      () => ({
        wallet: useWallet(),
        vault: useVaultWriter({ contractId: CONTRACT_ID }),
      }),
      { wrapper },
    );

    await act(async () => {
      await result.current.wallet.connect();
    });

    await act(async () => {
      await expect(result.current.vault.deposit(100n)).rejects.toBe(failure);
    });

    expect(result.current.vault.error).toBe(failure);

    act(() => {
      result.current.vault.resetError();
    });

    expect(result.current.vault.error).toBeNull();

    let promise!: Promise<TransactionActionResult>;
    act(() => {
      promise = result.current.vault.deposit(100n);
    });

    expect(prepareDeposit).toHaveBeenCalledTimes(2);
    expect(result.current.vault.isSubmitting).toBe(true);

    await act(async () => {
      resolveSubmission(SUCCESS);
      await promise;
    });

    expect(result.current.vault.isSubmitting).toBe(false);
    expect(result.current.vault.result).toBe(SUCCESS);
    expect(result.current.vault.hash).toBe('vault-tx-hash');
  });
});
