import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useAccount, useReadContract, useWriteContract } from 'wagmi';
import { useDecryptPublicValues, useEncrypt } from '@zama-fhe/react-sdk';
import {
  LAUNCHPAD_ADDRESS,
  VEILBID_ABI,
  ZERO_ADDRESS,
  ZAMA_BSC_TESTNET,
} from '../config/contracts';
import {
  claimSimulatedBid,
  deterministicHandle,
  formatUsdc,
  runSimulatedClearing,
  shortHandle,
  tickPriceMicro,
  type SimulatedAuction,
  type SimulatedBid,
} from '../lib/fheSimulator';
import type { AppMode } from './Navbar';

interface AuctionWorkspaceProps {
  mode: AppMode;
  auctions: SimulatedAuction[];
  selectedId: number;
  onSelectAuction: (id: number) => void;
  onUpdateAuction: (updated: SimulatedAuction) => void;
  onResetSandbox: () => void;
}

const STATUS_LABELS: Record<number, string> = {
  0: 'Bidding open',
  1: 'KMS proof pending',
  2: 'Cleared & finalized',
};

export function AuctionWorkspace({
  mode,
  auctions,
  selectedId,
  onSelectAuction,
  onUpdateAuction,
  onResetSandbox,
}: AuctionWorkspaceProps) {
  const { address, isConnected } = useAccount();
  const { mutateAsync: encryptValues, isPending: isEncrypting } = useEncrypt();
  const { mutateAsync: decryptPublic, isPending: isDecryptingPublic } = useDecryptPublicValues();
  const { writeContractAsync, isPending: isWritingChain } = useWriteContract();

  const auction = useMemo(
    () => auctions.find((a) => a.id === selectedId) || auctions[0],
    [auctions, selectedId],
  );

  const [selectedTick, setSelectedTick] = useState<number>(Math.min(3, auction.numTicks - 1));
  const [lotsInput, setLotsInput] = useState<string>('15000');
  const [privacyPerspective, setPrivacyPerspective] = useState<'public' | 'authorized'>('public');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isContractConfigured = LAUNCHPAD_ADDRESS !== ZERO_ADDRESS;

  // Live BSC Testnet read when in testnet mode & contract is configured
  const { data: onChainAuction, refetch: refetchOnChain } = useReadContract({
    address: LAUNCHPAD_ADDRESS,
    abi: VEILBID_ABI,
    functionName: 'getAuction',
    args: [BigInt(auction.id)],
    query: {
      enabled: mode === 'testnet' && isContractConfigured,
    },
  });

  const { data: onChainClearingHandles, refetch: refetchClearingHandles } = useReadContract({
    address: LAUNCHPAD_ADDRESS,
    abi: VEILBID_ABI,
    functionName: 'getClearingHandles',
    args: [BigInt(auction.id)],
    query: {
      enabled: mode === 'testnet' && isContractConfigured,
    },
  });

  const safeSelectedTick = Math.min(selectedTick, auction.numTicks - 1);
  const parsedLots = Math.max(0, Math.min(auction.maxLotsPerBid, Number.parseInt(lotsInput || '0', 10) || 0));
  const selectedPriceMicro = tickPriceMicro(auction, safeSelectedTick);
  const requiredEscrowMicro = parsedLots * selectedPriceMicro;

  const userBid = auction.bids.find((b) => b.isCurrentUser) || null;
  const maxPriceMicro = tickPriceMicro(auction, auction.numTicks - 1);

  async function handleSubmitBid() {
    setErrorMessage(null);
    setStatusMessage(null);

    if (parsedLots <= 0) {
      setErrorMessage('Enter a lot quantity greater than zero.');
      return;
    }

    if (mode === 'testnet') {
      if (!isConnected || !address) {
        setErrorMessage('Connect a wallet on BSC Testnet first.');
        return;
      }
      if (!isContractConfigured) {
        setErrorMessage(
          'Deploy VeilBidLaunchpad to BSC Testnet and set VITE_LAUNCHPAD_ADDRESS in frontend/.env, or switch to Interactive demo.',
        );
        return;
      }
      try {
        setStatusMessage('Encrypting price tick (euint8) and lot quantity (euint64) via Zama SDK...');
        const encrypted = await encryptValues({
          values: [
            { value: BigInt(safeSelectedTick), type: 'euint8' },
            { value: BigInt(parsedLots), type: 'euint64' },
          ],
          contractAddress: LAUNCHPAD_ADDRESS,
          userAddress: address,
        });
        setStatusMessage('Submitting encrypted sealed bid transaction to BSC Testnet...');
        const txHash = await writeContractAsync({
          address: LAUNCHPAD_ADDRESS,
          abi: VEILBID_ABI,
          functionName: 'placeBid',
          args: [
            BigInt(auction.id),
            encrypted.encryptedValues[0],
            encrypted.encryptedValues[1],
            encrypted.inputProof,
          ],
        });
        setStatusMessage(`Sealed bid confirmed on BSC Testnet (${txHash.slice(0, 12)}...).`);
        await refetchOnChain();
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Transaction failed.');
      }
      return;
    }

    // Interactive Sandbox Mode (exact mirror of VeilBidLaunchpad.sol)
    if (userBid) {
      setErrorMessage('You already have an active sealed bid on this auction. Cancel it first to re-bid.');
      return;
    }
    const newBid: SimulatedBid = {
      id: `user-${Date.now()}`,
      bidder: address ? `${address.slice(0, 6)}...${address.slice(-4)}` : '0xYou...7A4C',
      label: 'Your wallet',
      isCurrentUser: true,
      tick: safeSelectedTick,
      lots: parsedLots,
      depositMicro: requiredEscrowMicro,
      tickHandle: deterministicHandle(`user-tick-${auction.id}-${safeSelectedTick}-${Date.now()}`),
      lotsHandle: deterministicHandle(`user-lots-${auction.id}-${parsedLots}-${Date.now()}`),
      depositHandle: deterministicHandle(`user-dep-${auction.id}-${requiredEscrowMicro}-${Date.now()}`),
      claimed: false,
      claimedLots: 0,
      claimedRefundMicro: 0,
      timestamp: 'Just now',
    };
    onUpdateAuction({
      ...auction,
      bids: [newBid, ...auction.bids],
    });
    setStatusMessage(
      `Sealed bid encrypted locally and locked into all ${auction.numTicks} homomorphic tick buckets. Switch to Authorized view to inspect your decrypted order.`,
    );
  }

  async function handleCancelBid() {
    setErrorMessage(null);
    setStatusMessage(null);

    if (mode === 'testnet') {
      if (!isContractConfigured) return;
      try {
        await writeContractAsync({
          address: LAUNCHPAD_ADDRESS,
          abi: VEILBID_ABI,
          functionName: 'cancelBid',
          args: [BigInt(auction.id)],
        });
        setStatusMessage('Bid cancelled on BSC Testnet and cUSDC refunded.');
        await refetchOnChain();
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Cancel failed.');
      }
      return;
    }

    if (!userBid) return;
    onUpdateAuction({
      ...auction,
      bids: auction.bids.filter((b) => !b.isCurrentUser),
    });
    setStatusMessage('Sealed bid cancelled across all tick buckets and encrypted cUSDC escrow refunded.');
  }

  async function handleComputeClearing() {
    setErrorMessage(null);
    setStatusMessage(null);

    if (mode === 'testnet') {
      if (!isContractConfigured) return;
      try {
        setStatusMessage('Running O(T) homomorphic clearing sweep on BSC Testnet...');
        await writeContractAsync({
          address: LAUNCHPAD_ADDRESS,
          abi: VEILBID_ABI,
          functionName: 'computeClearing',
          args: [BigInt(auction.id)],
        });
        setStatusMessage('Homomorphic clearing computed. 4 aggregate clearing handles are now ready for KMS proof.');
        await refetchOnChain();
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'computeClearing failed.');
      }
      return;
    }

    const pending = runSimulatedClearing(auction);
    onUpdateAuction(pending);
    setStatusMessage(
      'Homomorphic O(T) downward sweep completed. Only 4 aggregate clearing handles were marked publicly decryptable; all individual bids remain encrypted.',
    );
  }

  async function handleFinalizeClearing() {
    setErrorMessage(null);
    setStatusMessage(null);

    if (mode === 'testnet') {
      if (!isContractConfigured) return;
      try {
        setStatusMessage('Fetching KMS threshold decryption signatures via Zama Relayer...');
        const latestHandles = (await refetchClearingHandles()).data ?? onChainClearingHandles;
        if (!latestHandles || latestHandles.length !== 4) {
          throw new Error('Clearing handles are not available on-chain yet. Run computeClearing first.');
        }
        const kmsResult = await decryptPublic([...latestHandles]);
        setStatusMessage('Verifying KMS signatures on-chain via FHE.checkSignatures...');
        await writeContractAsync({
          address: LAUNCHPAD_ADDRESS,
          abi: VEILBID_ABI,
          functionName: 'finalizeClearing',
          args: [BigInt(auction.id), kmsResult.abiEncodedClearValues, kmsResult.decryptionProof],
        });
        setStatusMessage('Clearing price verified on-chain and finalized.');
        await refetchOnChain();
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Finalization failed.');
      }
      return;
    }

    onUpdateAuction({ ...auction, status: 2 });
    setStatusMessage(
      `KMS threshold proof verified via FHE.checkSignatures. Uniform clearing price locked at $${formatUsdc(
        auction.clearingPriceMicro || 0,
      )} cUSDC (${(auction.clearingFillBps / 100).toFixed(2)}% clearing-tick fill).`,
    );
  }

  async function handleClaim() {
    setErrorMessage(null);
    setStatusMessage(null);

    if (mode === 'testnet') {
      if (!isContractConfigured) return;
      try {
        await writeContractAsync({
          address: LAUNCHPAD_ADDRESS,
          abi: VEILBID_ABI,
          functionName: 'claim',
          args: [BigInt(auction.id)],
        });
        setStatusMessage('Branchless confidential claim settled on BSC Testnet.');
        await refetchOnChain();
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Claim failed.');
      }
      return;
    }

    if (!userBid) {
      setErrorMessage('Place a sealed bid before clearing to test personal settlement, or reset the demo.');
      return;
    }
    const afterClaim = claimSimulatedBid(auction, userBid.id);
    onUpdateAuction(afterClaim);
    setPrivacyPerspective('authorized');
    setStatusMessage(
      'Branchless claim executed. Both confidential sale token allocation and cUSDC surplus refund settled on an identical gas path.',
    );
  }

  function handleClaimAllOtherBids() {
    let next = auction;
    for (const b of auction.bids) {
      if (!b.claimed) next = claimSimulatedBid(next, b.id);
    }
    onUpdateAuction({ ...next, proceedsClaimed: true });
    setStatusMessage('All counterparties settled via branchless claim and issuer swept guaranteed proceeds + exact rounding dust.');
  }

  const busy = isEncrypting || isDecryptingPublic || isWritingChain;

  return (
    <main className="mx-auto max-w-[1380px] px-4 py-6 sm:px-6">
      {/* Compact workspace header */}
      <div className="mb-6 flex flex-col justify-between gap-4 border-b border-white/10 pb-5 lg:flex-row lg:items-end">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#f4f5f7] sm:text-4xl">
            Confidential sealed-bid clearing on BNB Chain
          </h1>
          <p className="type-body mt-1.5 max-w-[65ch] text-[#9ca3af]">
            Bids, limit prices, and cUSDC escrow deposits remain encrypted with Zama FHE until uniform-price settlement.
          </p>
        </div>

        {mode === 'sandbox' ? (
          <button
            type="button"
            onClick={onResetSandbox}
            className="interactive-control type-sm inline-flex items-center gap-2 self-start rounded-md border border-white/15 bg-[#111318] px-3 py-2 font-medium text-[#f4f5f7] hover:border-white/30 lg:self-auto"
          >
            <RotateCcw className="h-3.5 w-3.5 text-[#f0b90b]" />
            <span>Reset demo state</span>
          </button>
        ) : (
          <div className="type-sm tabular text-[#9ca3af]">
            Contract:{' '}
            {isContractConfigured ? (
              <a
                href={`${ZAMA_BSC_TESTNET.explorerBase}/address/${LAUNCHPAD_ADDRESS}`}
                target="_blank"
                rel="noreferrer"
                className="text-[#f0b90b] underline decoration-[#f0b90b]/40 underline-offset-4 hover:decoration-[#f0b90b]"
              >
                {shortHandle(LAUNCHPAD_ADDRESS)}
              </a>
            ) : (
              <span className="text-[#f0b90b]">Set VITE_LAUNCHPAD_ADDRESS after deploying</span>
            )}
          </div>
        )}
      </div>

      {/* Main 12-column terminal workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left column: Auction Directory */}
        <aside className="lg:col-span-4">
          <div className="surface-panel rounded-lg">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <h2 className="type-heading font-semibold text-[#f4f5f7]">Active venues</h2>
              <span className="type-sm tabular text-[#9ca3af]">{auctions.length} pools</span>
            </div>

            <div className="divide-y divide-white/8">
              {auctions.map((item) => {
                const isSelected = item.id === auction.id;
                const highPrice = tickPriceMicro(item, item.numTicks - 1);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectAuction(item.id);
                      setSelectedTick(Math.min(3, item.numTicks - 1));
                      setStatusMessage(null);
                      setErrorMessage(null);
                    }}
                    className={`interactive-control block w-full px-4 py-4 text-left ${
                      isSelected ? 'bg-white/[0.06]' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="type-body font-semibold text-[#f4f5f7]">{item.name}</div>
                        <div className="type-sm mt-0.5 text-[#9ca3af]">
                          {item.allowlistEnabled ? 'Institutional dark pool' : 'Public launchpad'} · {item.symbol}
                        </div>
                      </div>
                      <span
                        className={`type-sm font-medium ${
                          item.status === 2
                            ? 'text-[#10b981]'
                            : item.status === 1
                              ? 'text-[#f0b90b]'
                              : 'text-[#f4f5f7]'
                        }`}
                      >
                        {STATUS_LABELS[item.status]}
                      </span>
                    </div>

                    <div className="type-sm tabular mt-3 grid grid-cols-3 gap-2 text-[#9ca3af]">
                      <div>
                        <div className="text-[#9ca3af]">Supply</div>
                        <div className="font-medium text-[#f4f5f7]">{item.totalLots.toLocaleString()}</div>
                      </div>
                      <div>
                        <div className="text-[#9ca3af]">Range</div>
                        <div className="font-medium text-[#f4f5f7]">
                          ${formatUsdc(item.minPriceMicro)} - ${formatUsdc(highPrice)}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[#9ca3af]">Sealed bids</div>
                        <div className="font-medium text-[#f4f5f7]">{item.bids.length}</div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Clearing Lifecycle Panel */}
          <div className="surface-panel mt-6 rounded-lg p-5">
            <h2 className="type-heading font-semibold text-[#f4f5f7]">Settlement lifecycle</h2>
            <p className="type-sm mt-1 text-[#9ca3af]">
              Run the exact 3-step FHE clearing protocol implemented in VeilBidLaunchpad.sol.
            </p>

            <div className="mt-4 space-y-3 border-t border-white/8 pt-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="type-body font-medium text-[#f4f5f7]">1. Homomorphic sweep</div>
                  <div className="type-sm text-[#9ca3af]">O(T) downward cumulative demand in FHE</div>
                </div>
                <button
                  type="button"
                  disabled={auction.status !== 0 || auction.bids.length === 0 || busy}
                  onClick={handleComputeClearing}
                  className="interactive-control type-sm shrink-0 rounded-md border border-white/15 bg-[#171a21] px-3 py-1.5 font-medium text-[#f4f5f7] hover:border-[#f0b90b] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Compute clearing
                </button>
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-white/8 pt-3">
                <div>
                  <div className="type-body font-medium text-[#f4f5f7]">2. Verify KMS proof</div>
                  <div className="type-sm text-[#9ca3af]">Threshold signatures checked via FHE.checkSignatures</div>
                </div>
                <button
                  type="button"
                  disabled={auction.status !== 1 || busy}
                  onClick={handleFinalizeClearing}
                  className="interactive-control type-sm shrink-0 rounded-md bg-[#f0b90b] px-3 py-1.5 font-semibold text-[#0a0b0d] hover:bg-[#f8ca33] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Finalize clearing
                </button>
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-white/8 pt-3">
                <div>
                  <div className="type-body font-medium text-[#f4f5f7]">3. Branchless claim</div>
                  <div className="type-sm text-[#9ca3af]">Identical execution path for winners and losers</div>
                </div>
                <button
                  type="button"
                  disabled={auction.status !== 2 || !userBid || userBid.claimed || busy}
                  onClick={handleClaim}
                  className="interactive-control type-sm shrink-0 rounded-md bg-[#10b981] px-3 py-1.5 font-semibold text-[#0a0b0d] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {userBid?.claimed ? 'Claimed' : 'Claim settlement'}
                </button>
              </div>

              {mode === 'sandbox' && auction.status === 2 && !auction.proceedsClaimed && (
                <div className="border-t border-white/8 pt-3">
                  <button
                    type="button"
                    onClick={handleClaimAllOtherBids}
                    className="interactive-control type-sm w-full rounded-md border border-white/15 py-2 font-medium text-[#f4f5f7] hover:border-white/30"
                  >
                    Settle remaining counterparties & sweep issuer dust
                  </button>
                </div>
              )}
            </div>
          </div>
        </aside>

        {/* Right column: Active Auction Workbench */}
        <section className="space-y-6 lg:col-span-8">
          {/* Selected Auction Overview & Clearing Results */}
          <div className="surface-panel rounded-lg p-5 sm:p-6">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
              <div>
                <h2 className="font-display text-2xl font-bold text-[#f4f5f7]">{auction.name}</h2>
                <p className="type-body mt-1 max-w-[65ch] text-[#9ca3af]">{auction.description}</p>
              </div>
              <div className="type-sm shrink-0 text-right">
                <div className="text-[#9ca3af]">Status</div>
                <div
                  className={`font-semibold ${
                    auction.status === 2 ? 'text-[#10b981]' : 'text-[#f0b90b]'
                  }`}
                >
                  {STATUS_LABELS[auction.status]}
                </div>
              </div>
            </div>

            <div className="tabular mt-5 grid grid-cols-2 gap-4 border-t border-white/10 pt-4 sm:grid-cols-4">
              <div>
                <div className="type-sm text-[#9ca3af]">Total allocation</div>
                <div className="type-heading mt-0.5 font-semibold text-[#f4f5f7]">
                  {auction.totalLots.toLocaleString()} {auction.symbol}
                </div>
              </div>
              <div>
                <div className="type-sm text-[#9ca3af]">Price band</div>
                <div className="type-heading mt-0.5 font-semibold text-[#f4f5f7]">
                  ${formatUsdc(auction.minPriceMicro)} to ${formatUsdc(maxPriceMicro)}
                </div>
              </div>
              <div>
                <div className="type-sm text-[#9ca3af]">Uniform clearing price</div>
                <div className="type-heading mt-0.5 font-semibold text-[#10b981]">
                  {auction.status === 2 && auction.clearingPriceMicro !== null
                    ? `$${formatUsdc(auction.clearingPriceMicro)} cUSDC`
                    : 'Encrypted'}
                </div>
              </div>
              <div>
                <div className="type-sm text-[#9ca3af]">Clearing-tick fill</div>
                <div className="type-heading mt-0.5 font-semibold text-[#f4f5f7]">
                  {auction.status === 2 ? `${(auction.clearingFillBps / 100).toFixed(2)}%` : 'Encrypted'}
                </div>
              </div>
            </div>

            {onChainAuction && mode === 'testnet' && (
              <div className="type-sm tabular mt-4 border-t border-white/8 pt-3 text-[#9ca3af]">
                Synced with BSC Testnet on-chain state: active bids = {Number(onChainAuction.activeBidCount)}, status ={' '}
                {STATUS_LABELS[Number(onChainAuction.status)]}.
              </div>
            )}
          </div>

          {/* Interactive Price-Tick Ladder + Sealed Bid Ticket */}
          <div className="surface-panel rounded-lg p-5 sm:p-6">
            <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
              {/* Price-Tick Ladder */}
              <div className="md:col-span-7">
                <h3 className="type-heading font-semibold text-[#f4f5f7]">Encrypted price-tick ladder</h3>
                <p className="type-sm mt-1 text-[#9ca3af]">
                  Select your maximum willingness-to-pay tick. Every bid updates all {auction.numTicks} buckets with
                  uniform FHE work.
                </p>

                <div className="mt-4 space-y-1.5" role="radiogroup" aria-label="Price tick selection">
                  {Array.from({ length: auction.numTicks }, (_, idx) => auction.numTicks - 1 - idx).map((tick) => {
                    const priceMicro = tickPriceMicro(auction, tick);
                    const isSelected = tick === safeSelectedTick;
                    const isClearing = auction.status === 2 && auction.clearingTick === tick;
                    const isAboveClearing =
                      auction.status === 2 && auction.clearingTick !== null && tick > auction.clearingTick;
                    const isBelowClearing =
                      auction.status === 2 && auction.clearingTick !== null && tick < auction.clearingTick;
                    const bucketHandle = shortHandle(deterministicHandle(`bucket-${auction.id}-${tick}`));

                    return (
                      <button
                        key={tick}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        disabled={auction.status !== 0}
                        onClick={() => setSelectedTick(tick)}
                        className={`interactive-control tabular flex w-full items-center justify-between rounded-md border px-3.5 py-2.5 text-left ${
                          isClearing
                            ? 'border-[#10b981] bg-[#10b981]/12'
                            : isSelected && auction.status === 0
                              ? 'border-[#f0b90b] bg-[#f0b90b]/12'
                              : 'border-white/8 bg-[#171a21]/70 hover:border-white/20'
                        } disabled:cursor-default`}
                      >
                        <div className="flex shrink-0 items-center gap-2.5 whitespace-nowrap sm:gap-3">
                          <span className="type-sm w-11 font-medium text-[#9ca3af]">Tick {tick}</span>
                          <span className="type-body font-semibold text-[#f4f5f7]">
                            ${formatUsdc(priceMicro)} cUSDC
                          </span>
                        </div>

                        <div className="type-sm text-right">
                          {isClearing ? (
                            <span className="font-semibold text-[#10b981]">
                              Clearing tick ({(auction.clearingFillBps / 100).toFixed(1)}% fill)
                            </span>
                          ) : isAboveClearing ? (
                            <span className="text-[#10b981]">100% filled at clearing price</span>
                          ) : isBelowClearing ? (
                            <span className="text-[#9ca3af]">Unfilled · Bucket stays encrypted ({bucketHandle})</span>
                          ) : (
                            <span className="text-[#9ca3af]">Demand: {bucketHandle}</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Sealed Bid Ticket */}
              <div className="flex flex-col justify-between border-t border-white/10 pt-5 md:col-span-5 md:border-t-0 md:border-l md:pt-0 md:pl-6">
                <div>
                  <h3 className="type-heading font-semibold text-[#f4f5f7]">Place sealed bid</h3>
                  <p className="type-sm mt-1 text-[#9ca3af]">
                    Escrow is pulled in confidential cUSDC; surplus above clearing price is refunded automatically.
                  </p>

                  <div className="mt-4 space-y-4">
                    <div>
                      <label htmlFor="lots-input" className="type-sm block font-medium text-[#f4f5f7]">
                        Lot quantity ({auction.symbol})
                      </label>
                      <input
                        id="lots-input"
                        type="number"
                        min={1}
                        max={auction.maxLotsPerBid}
                        disabled={auction.status !== 0}
                        value={lotsInput}
                        onChange={(e) => setLotsInput(e.target.value)}
                        className="interactive-control type-body tabular mt-1.5 w-full rounded-md border border-white/15 bg-[#0a0b0d] px-3 py-2.5 text-[#f4f5f7] focus:border-[#f0b90b] focus:outline-none disabled:opacity-50"
                      />
                      <div className="type-sm tabular mt-1 text-[#9ca3af]">
                        Max per bid: {auction.maxLotsPerBid.toLocaleString()} {auction.symbol}
                      </div>
                    </div>

                    <div className="space-y-2 border-t border-white/8 pt-3">
                      <div className="type-sm tabular flex justify-between">
                        <span className="text-[#9ca3af]">Encrypted limit price</span>
                        <span className="font-medium text-[#f4f5f7]">${formatUsdc(selectedPriceMicro)} cUSDC</span>
                      </div>
                      <div className="type-sm tabular flex justify-between">
                        <span className="text-[#9ca3af]">Encrypted cUSDC escrow</span>
                        <span className="font-semibold text-[#f0b90b]">${formatUsdc(requiredEscrowMicro)} cUSDC</span>
                      </div>
                      <div className="type-sm flex justify-between">
                        <span className="text-[#9ca3af]">Ciphertext types</span>
                        <span className="text-[#f4f5f7]">euint8 + euint64</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-6 space-y-2.5">
                  <button
                    type="button"
                    disabled={auction.status !== 0 || busy || Boolean(userBid && mode === 'sandbox')}
                    onClick={handleSubmitBid}
                    className="interactive-control type-body flex w-full items-center justify-center gap-2 rounded-md bg-[#f0b90b] px-4 py-2.5 font-semibold text-[#0a0b0d] hover:bg-[#f8ca33] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Lock className="h-4 w-4" />
                    <span>
                      {busy
                        ? 'Encrypting & submitting...'
                        : userBid && mode === 'sandbox'
                          ? 'Active sealed bid submitted'
                          : 'Encrypt & submit sealed bid'}
                    </span>
                  </button>

                  {userBid && auction.status === 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleCancelBid}
                      className="interactive-control type-sm flex w-full items-center justify-center gap-2 rounded-md border border-white/15 py-2 font-medium text-[#9ca3af] hover:border-[#ef4444]/60 hover:text-[#ef4444]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Cancel bid & refund cUSDC</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {statusMessage && (
              <div className="type-sm mt-4 flex items-start gap-2.5 rounded-md border border-[#10b981]/35 bg-[#10b981]/10 px-3.5 py-2.5 text-[#f4f5f7]">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#10b981]" />
                <span>{statusMessage}</span>
              </div>
            )}
            {errorMessage && (
              <div className="type-sm mt-4 rounded-md border border-[#ef4444]/40 bg-[#ef4444]/10 px-3.5 py-2.5 text-[#fca5a5]">
                {errorMessage}
              </div>
            )}
          </div>

          {/* Privacy Inspection Table: Public BscScan View vs Authorized EIP-712 View */}
          <div className="surface-panel rounded-lg p-5 sm:p-6">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h3 className="type-heading font-semibold text-[#f4f5f7]">Order book confidentiality inspector</h3>
                <p className="type-sm mt-0.5 text-[#9ca3af]">
                  Compare what public observers see on BscScan versus what your EIP-712 permit decrypts.
                </p>
              </div>

              <div
                role="radiogroup"
                aria-label="Privacy view toggle"
                className="inline-flex self-start rounded-md border border-white/12 bg-[#0a0b0d] p-0.5 sm:self-auto"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={privacyPerspective === 'public'}
                  onClick={() => setPrivacyPerspective('public')}
                  className={`interactive-control type-sm flex items-center gap-1.5 rounded px-3 py-1.5 font-medium ${
                    privacyPerspective === 'public'
                      ? 'bg-white/12 text-[#f4f5f7]'
                      : 'text-[#9ca3af] hover:text-[#f4f5f7]'
                  }`}
                >
                  <EyeOff className="h-3.5 w-3.5" />
                  <span>Public chain view</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={privacyPerspective === 'authorized'}
                  onClick={() => setPrivacyPerspective('authorized')}
                  className={`interactive-control type-sm flex items-center gap-1.5 rounded px-3 py-1.5 font-medium ${
                    privacyPerspective === 'authorized'
                      ? 'bg-[#f0b90b] text-[#0a0b0d]'
                      : 'text-[#9ca3af] hover:text-[#f4f5f7]'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>My EIP-712 decrypted view</span>
                </button>
              </div>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="type-sm border-b border-white/10 text-[#9ca3af]">
                    <th className="py-2.5 pr-4 font-medium">Participant</th>
                    <th className="py-2.5 pr-4 font-medium">Limit price</th>
                    <th className="py-2.5 pr-4 font-medium">Bid quantity</th>
                    <th className="py-2.5 pr-4 font-medium">Escrow deposit</th>
                    <th className="py-2.5 text-right font-medium">Settlement</th>
                  </tr>
                </thead>
                <tbody className="type-sm tabular divide-y divide-white/8">
                  {auction.bids.map((b) => {
                    const canDecrypt = privacyPerspective === 'authorized' && b.isCurrentUser;
                    const bidPriceMicro = tickPriceMicro(auction, b.tick);

                    return (
                      <tr key={b.id} className={b.isCurrentUser ? 'bg-[#f0b90b]/[0.06]' : ''}>
                        <td className="py-3 pr-4">
                          <div className="font-medium text-[#f4f5f7]">
                            {b.label} {b.isCurrentUser ? '(You)' : ''}
                          </div>
                          <div className="text-[#9ca3af]">{b.bidder}</div>
                        </td>
                        <td className="py-3 pr-4">
                          {canDecrypt ? (
                            <span className="font-semibold text-[#f0b90b]">
                              Tick {b.tick} (${formatUsdc(bidPriceMicro)})
                            </span>
                          ) : (
                            <span className="text-[#9ca3af]">enc({shortHandle(b.tickHandle)})</span>
                          )}
                        </td>
                        <td className="py-3 pr-4">
                          {canDecrypt ? (
                            <span className="font-semibold text-[#f4f5f7]">
                              {b.lots.toLocaleString()} {auction.symbol}
                            </span>
                          ) : (
                            <span className="text-[#9ca3af]">enc({shortHandle(b.lotsHandle)})</span>
                          )}
                        </td>
                        <td className="py-3 pr-4">
                          {canDecrypt ? (
                            <span className="font-medium text-[#f4f5f7]">${formatUsdc(b.depositMicro)} cUSDC</span>
                          ) : (
                            <span className="text-[#9ca3af]">enc({shortHandle(b.depositHandle)})</span>
                          )}
                        </td>
                        <td className="py-3 text-right">
                          {!b.claimed ? (
                            <span className="text-[#9ca3af]">
                              {auction.status === 2 ? 'Ready to claim' : 'Locked in FHE'}
                            </span>
                          ) : canDecrypt ? (
                            <span className="font-semibold text-[#10b981]">
                              {b.claimedLots.toLocaleString()} {auction.symbol} · Refund $
                              {formatUsdc(b.claimedRefundMicro)}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[#9ca3af]">
                              <ShieldCheck className="h-3.5 w-3.5 text-[#10b981]" />
                              <span>Claimed (amount hidden)</span>
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {auction.kmsProofHex && auction.status >= 1 && (
              <div className="type-sm mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/8 pt-3 text-[#9ca3af]">
                <span className="inline-flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5 text-[#f0b90b]" />
                  <span>
                    KMS public decryption proof (4 aggregate handles only): {shortHandle(auction.kmsProofHex)}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1 text-[#10b981]">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Individual bids never decrypted</span>
                </span>
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
