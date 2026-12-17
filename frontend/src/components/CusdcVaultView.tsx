import { useState } from 'react';
import { ArrowRightLeft, CheckCircle2, ExternalLink, Shield, ShieldCheck } from 'lucide-react';
import {
  useConfidentialBalance,
  useConfidentialIsOperator,
  useConfidentialSetOperator,
  useShield,
} from '@zama-fhe/react-sdk';
import { useAccount, useReadContract } from 'wagmi';
import {
  ERC20_MOCK_ABI,
  LAUNCHPAD_ADDRESS,
  ZERO_ADDRESS,
  ZAMA_BSC_TESTNET,
} from '../config/contracts';
import { formatUsdc } from '../lib/fheSimulator';
import type { AppMode } from './Navbar';

interface CusdcVaultViewProps {
  mode: AppMode;
}

export function CusdcVaultView({ mode }: CusdcVaultViewProps) {
  const { address, isConnected } = useAccount();
  const [shieldAmount, setShieldAmount] = useState('500');
  const [sandboxUsdc, setSandboxUsdc] = useState(5000_000_000); // $5,000
  const [sandboxCusdc, setSandboxCusdc] = useState(12500_000_000); // $12,500
  const [sandboxOperator, setSandboxOperator] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const liveEnabled = mode === 'testnet' && isConnected && Boolean(address);

  const { data: rawUsdcBalance } = useReadContract({
    address: ZAMA_BSC_TESTNET.usdcMock,
    abi: ERC20_MOCK_ABI,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    query: { enabled: liveEnabled },
  });

  const { data: liveCusdcBalance, isLoading: loadingCusdc } = useConfidentialBalance(
    {
      address: ZAMA_BSC_TESTNET.cUsdcMock,
      account: address,
    },
    { enabled: liveEnabled },
  );

  const { data: liveIsOperator } = useConfidentialIsOperator({
    address: liveEnabled ? ZAMA_BSC_TESTNET.cUsdcMock : undefined,
    holder: liveEnabled ? address : undefined,
    spender: liveEnabled && LAUNCHPAD_ADDRESS !== ZERO_ADDRESS ? LAUNCHPAD_ADDRESS : undefined,
  });

  const shieldMutation = useShield({
    address: ZAMA_BSC_TESTNET.cUsdcMock,
    optimistic: true,
  });

  const setOperatorMutation = useConfidentialSetOperator(ZAMA_BSC_TESTNET.cUsdcMock);

  async function handleShield() {
    setMessage(null);
    setError(null);
    const micro = Math.round((Number.parseFloat(shieldAmount) || 0) * 1_000_000);
    if (micro <= 0) {
      setError('Enter an amount greater than zero.');
      return;
    }

    if (mode === 'sandbox') {
      if (micro > sandboxUsdc) {
        setError('Insufficient USDCMock balance in demo vault.');
        return;
      }
      setSandboxUsdc((v) => v - micro);
      setSandboxCusdc((v) => v + micro);
      setMessage(`Shielded $${formatUsdc(micro)} USDCMock into confidential cUSDCMock (ERC-7984).`);
      return;
    }

    if (!isConnected) {
      setError('Connect your wallet on BSC Testnet first.');
      return;
    }
    try {
      await shieldMutation.mutateAsync({ amount: BigInt(micro) });
      setMessage(`Shielded $${formatUsdc(micro)} USDCMock into cUSDCMock on BSC Testnet.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Shield transaction failed.');
    }
  }

  async function handleApproveOperator() {
    setMessage(null);
    setError(null);

    if (mode === 'sandbox') {
      setSandboxOperator(true);
      setMessage('Approved VeilBidLaunchpad as your ERC-7984 cUSDC operator.');
      return;
    }

    if (!isConnected) {
      setError('Connect your wallet on BSC Testnet first.');
      return;
    }
    if (LAUNCHPAD_ADDRESS === ZERO_ADDRESS) {
      setError('Set VITE_LAUNCHPAD_ADDRESS after deploying VeilBidLaunchpad.');
      return;
    }
    try {
      await setOperatorMutation.mutateAsync({ operator: LAUNCHPAD_ADDRESS });
      setMessage('VeilBidLaunchpad authorized as ERC-7984 cUSDC operator on BSC Testnet.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Operator authorization failed.');
    }
  }

  const displayedUsdc =
    mode === 'sandbox' ? formatUsdc(sandboxUsdc) : rawUsdcBalance !== undefined ? formatUsdc(Number(rawUsdcBalance)) : '0.00';
  const displayedCusdc =
    mode === 'sandbox'
      ? formatUsdc(sandboxCusdc)
      : loadingCusdc
        ? 'Decrypting...'
        : liveCusdcBalance !== undefined
          ? formatUsdc(Number(liveCusdcBalance))
          : 'Sign permit to view';
  const isOp = mode === 'sandbox' ? sandboxOperator : Boolean(liveIsOperator);

  return (
    <main className="mx-auto max-w-[1040px] px-4 py-6 sm:px-6">
      <div className="mb-6 border-b border-white/10 pb-5">
        <h1 className="font-display text-3xl font-bold text-[#f4f5f7]">Confidential cUSDC vault</h1>
        <p className="type-body mt-1.5 max-w-[65ch] text-[#9ca3af]">
          Shield official BSC Testnet USDCMock into ERC-7984 cUSDCMock and authorize VeilBidLaunchpad as your
          time-scoped confidential operator.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Shielding panel */}
        <section className="surface-panel rounded-lg p-6 lg:col-span-7">
          <h2 className="type-heading font-semibold text-[#f4f5f7]">Shield USDCMock into cUSDCMock</h2>
          <p className="type-sm mt-1 text-[#9ca3af]">
            Powered directly by Zama React SDK useShield on BNB Smart Chain Testnet (Chain ID 97).
          </p>

          <div className="tabular mt-5 grid grid-cols-2 gap-4 border-y border-white/10 py-4">
            <div>
              <div className="type-sm text-[#9ca3af]">Public USDCMock</div>
              <div className="type-heading mt-0.5 font-semibold text-[#f4f5f7]">${displayedUsdc}</div>
            </div>
            <div>
              <div className="type-sm text-[#9ca3af]">Confidential cUSDCMock</div>
              <div className="type-heading mt-0.5 font-semibold text-[#f0b90b]">${displayedCusdc}</div>
            </div>
          </div>

          <div className="mt-5">
            <label htmlFor="shield-amount" className="type-sm block font-medium text-[#f4f5f7]">
              Amount to shield (USDC)
            </label>
            <input
              id="shield-amount"
              type="number"
              min={1}
              step="10"
              value={shieldAmount}
              onChange={(e) => setShieldAmount(e.target.value)}
              className="type-body tabular mt-1.5 w-full rounded-md border border-white/15 bg-[#0a0b0d] px-3 py-2.5 text-[#f4f5f7] focus:border-[#f0b90b] focus:outline-none"
            />
          </div>

          <div className="mt-5 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              disabled={shieldMutation.isPending}
              onClick={handleShield}
              className="interactive-control type-body flex flex-1 items-center justify-center gap-2 rounded-md bg-[#f0b90b] px-4 py-2.5 font-semibold text-[#0a0b0d] hover:bg-[#f8ca33] disabled:opacity-50"
            >
              <ArrowRightLeft className="h-4 w-4" />
              <span>{shieldMutation.isPending ? 'Shielding...' : 'Shield into cUSDC'}</span>
            </button>

            <button
              type="button"
              disabled={setOperatorMutation.isPending || isOp}
              onClick={handleApproveOperator}
              className="interactive-control type-body flex flex-1 items-center justify-center gap-2 rounded-md border border-white/15 bg-[#171a21] px-4 py-2.5 font-medium text-[#f4f5f7] hover:border-[#f0b90b] disabled:opacity-50"
            >
              {isOp ? <ShieldCheck className="h-4 w-4 text-[#10b981]" /> : <Shield className="h-4 w-4 text-[#f0b90b]" />}
              <span>
                {isOp
                  ? 'Operator approved'
                  : setOperatorMutation.isPending
                    ? 'Approving...'
                    : 'Approve VeilBid operator'}
              </span>
            </button>
          </div>

          {message && (
            <div className="type-sm mt-4 flex items-center gap-2 rounded-md border border-[#10b981]/40 bg-[#10b981]/10 px-3 py-2 text-[#f4f5f7]">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#10b981]" />
              <span>{message}</span>
            </div>
          )}
          {error && (
            <div className="type-sm mt-4 rounded-md border border-[#ef4444]/40 bg-[#ef4444]/10 px-3 py-2 text-[#fca5a5]">
              {error}
            </div>
          )}
        </section>

        {/* Official BSC Testnet Addresses */}
        <aside className="surface-panel rounded-lg p-6 lg:col-span-5">
          <h2 className="type-heading font-semibold text-[#f4f5f7]">Official BSC Testnet contracts</h2>
          <p className="type-sm mt-1 text-[#9ca3af]">
            VeilBid integrates directly with Zama Protocol mainnet-mirror deployments on BNB Smart Chain Testnet.
          </p>

          <dl className="type-sm tabular mt-4 divide-y divide-white/8 border-t border-white/10">
            {[
              { label: 'cUSDCMock (ERC-7984)', addr: ZAMA_BSC_TESTNET.cUsdcMock },
              { label: 'USDCMock (ERC-20)', addr: ZAMA_BSC_TESTNET.usdcMock },
              { label: 'Token Registry', addr: ZAMA_BSC_TESTNET.confidentialTokenRegistry },
              { label: 'Zama ACL', addr: ZAMA_BSC_TESTNET.acl },
              { label: 'FHE Coprocessor', addr: ZAMA_BSC_TESTNET.coprocessor },
              { label: 'KMS Verifier', addr: ZAMA_BSC_TESTNET.kmsVerifier },
            ].map((row) => (
              <div key={row.label} className="flex items-center justify-between gap-2 py-2.5">
                <dt className="text-[#9ca3af]">{row.label}</dt>
                <dd>
                  <a
                    href={`${ZAMA_BSC_TESTNET.explorerBase}/address/${row.addr}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-[#f4f5f7] hover:text-[#f0b90b]"
                  >
                    <span>
                      {row.addr.slice(0, 6)}...{row.addr.slice(-4)}
                    </span>
                    <ExternalLink className="h-3 w-3 text-[#9ca3af]" />
                  </a>
                </dd>
              </div>
            ))}
          </dl>
        </aside>
      </div>
    </main>
  );
}
