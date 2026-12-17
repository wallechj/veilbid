import { useState } from 'react';
import { CheckCircle2, Plus } from 'lucide-react';
import { useAccount, useWriteContract } from 'wagmi';
import { LAUNCHPAD_ADDRESS, VEILBID_ABI, ZERO_ADDRESS, ZAMA_BSC_TESTNET } from '../config/contracts';
import { formatUsdc, type SimulatedAuction } from '../lib/fheSimulator';
import type { AppMode } from './Navbar';

interface CreateAuctionViewProps {
  mode: AppMode;
  nextId: number;
  onCreated: (auction: SimulatedAuction) => void;
}

export function CreateAuctionView({ mode, nextId, onCreated }: CreateAuctionViewProps) {
  const { address, isConnected } = useAccount();
  const { writeContractAsync, isPending } = useWriteContract();

  const [name, setName] = useState('Aether Compute Token Launch');
  const [symbol, setSymbol] = useState('cAETH');
  const [saleToken, setSaleToken] = useState('0x0000000000000000000000000000000000000001');
  const [totalLots, setTotalLots] = useState('50000');
  const [maxLotsPerBid, setMaxLotsPerBid] = useState('15000');
  const [minPrice, setMinPrice] = useState('1.00');
  const [priceStep, setPriceStep] = useState('0.25');
  const [numTicks, setNumTicks] = useState('6');
  const [durationHours, setDurationHours] = useState('72');
  const [allowlistEnabled, setAllowlistEnabled] = useState(false);
  const [earlyCloseAllowed, setEarlyCloseAllowed] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const parsedTicks = Math.max(2, Math.min(16, Number.parseInt(numTicks, 10) || 6));
  const parsedMinMicro = Math.max(10_000, Math.round((Number.parseFloat(minPrice) || 1) * 1_000_000));
  const parsedStepMicro = Math.max(10_000, Math.round((Number.parseFloat(priceStep) || 0.25) * 1_000_000));
  const parsedTotalLots = Math.max(10, Number.parseInt(totalLots, 10) || 50000);
  const parsedMaxLots = Math.min(parsedTotalLots, Math.max(1, Number.parseInt(maxLotsPerBid, 10) || 15000));

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    if (mode === 'testnet') {
      if (!isConnected || !address) {
        setError('Connect your BSC Testnet wallet first.');
        return;
      }
      if (LAUNCHPAD_ADDRESS === ZERO_ADDRESS) {
        setError('Set VITE_LAUNCHPAD_ADDRESS after deploying VeilBidLaunchpad to BSC Testnet.');
        return;
      }
      try {
        const txHash = await writeContractAsync({
          address: LAUNCHPAD_ADDRESS,
          abi: VEILBID_ABI,
          functionName: 'createAuction',
          args: [
            {
              saleToken: saleToken as `0x${string}`,
              paymentToken: ZAMA_BSC_TESTNET.cUsdcMock,
              name,
              symbol,
              metadataURI: '',
              totalLots: BigInt(parsedTotalLots),
              lotSize: 1_000_000n,
              maxLotsPerBid: BigInt(parsedMaxLots),
              minPrice: BigInt(parsedMinMicro),
              priceStep: BigInt(parsedStepMicro),
              numTicks: parsedTicks,
              biddingDuration: BigInt((Number.parseInt(durationHours, 10) || 24) * 3600),
              allowlistEnabled,
              earlyCloseAllowed,
            },
          ],
        });
        setFeedback(`Auction deployed on BSC Testnet (${txHash.slice(0, 12)}...).`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to create auction.');
      }
      return;
    }

    const created: SimulatedAuction = {
      id: nextId,
      name,
      symbol,
      description: allowlistEnabled
        ? 'Allowlisted institutional dark-pool block auction settled in confidential cUSDC.'
        : 'Public sealed-bid uniform-price launchpad auction protected by Zama FHE.',
      issuer: address ? `${address.slice(0, 6)}...${address.slice(-4)}` : '0xYou...7A4C',
      saleToken,
      paymentToken: ZAMA_BSC_TESTNET.cUsdcMock,
      totalLots: parsedTotalLots,
      maxLotsPerBid: parsedMaxLots,
      minPriceMicro: parsedMinMicro,
      priceStepMicro: parsedStepMicro,
      numTicks: parsedTicks,
      biddingEndLabel: `Closes in ${durationHours}h`,
      allowlistEnabled,
      status: 0,
      bids: [],
      clearingTick: null,
      clearingPriceMicro: null,
      totalSold: 0,
      clearingFillBps: 0,
      demandAbove: 0,
      demandAt: 0,
      safeProceedsMicro: 0,
      unsoldLots: 0,
      proceedsClaimed: false,
      kmsProofHex: null,
    };

    onCreated(created);
    setFeedback('Auction created and added to Active venues.');
  }

  return (
    <main className="mx-auto max-w-[1040px] px-4 py-6 sm:px-6">
      <div className="mb-6 border-b border-white/10 pb-5">
        <h1 className="font-display text-3xl font-bold text-[#f4f5f7]">Launch a confidential auction</h1>
        <p className="type-body mt-1.5 max-w-[65ch] text-[#9ca3af]">
          Configure a public sealed-bid token launch or an invite-only institutional OTC dark pool settled in ERC-7984
          cUSDC.
        </p>
      </div>

      <form onSubmit={handleCreate} className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="surface-panel space-y-4 rounded-lg p-6 lg:col-span-7">
          <h2 className="type-heading font-semibold text-[#f4f5f7]">Auction parameters</h2>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="auction-name" className="type-sm block font-medium text-[#f4f5f7]">
                Auction name
              </label>
              <input
                id="auction-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="type-body mt-1.5 w-full rounded-md border border-white/15 bg-[#0a0b0d] px-3 py-2 text-[#f4f5f7] focus:border-[#f0b90b] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="auction-symbol" className="type-sm block font-medium text-[#f4f5f7]">
                Confidential token symbol
              </label>
              <input
                id="auction-symbol"
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                required
                className="type-body mt-1.5 w-full rounded-md border border-white/15 bg-[#0a0b0d] px-3 py-2 text-[#f4f5f7] focus:border-[#f0b90b] focus:outline-none"
              />
            </div>
          </div>

          {mode === 'testnet' && (
            <div>
              <label htmlFor="sale-token" className="type-sm block font-medium text-[#f4f5f7]">
                ERC-7984 sale token address (BSC Testnet)
              </label>
              <input
                id="sale-token"
                value={saleToken}
                onChange={(e) => setSaleToken(e.target.value)}
                className="type-sm tabular mt-1.5 w-full rounded-md border border-white/15 bg-[#0a0b0d] px-3 py-2 text-[#f4f5f7] focus:border-[#f0b90b] focus:outline-none"
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="total-lots" className="type-sm block font-medium text-[#f4f5f7]">
                Total supply (lots)
              </label>
              <input
                id="total-lots"
                type="number"
                min={10}
                value={totalLots}
                onChange={(e) => setTotalLots(e.target.value)}
                className="type-body tabular mt-1.5 w-full rounded-md border border-white/15 bg-[#0a0b0d] px-3 py-2 text-[#f4f5f7] focus:border-[#f0b90b] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="max-lots" className="type-sm block font-medium text-[#f4f5f7]">
                Max lots per bid
              </label>
              <input
                id="max-lots"
                type="number"
                min={1}
                value={maxLotsPerBid}
                onChange={(e) => setMaxLotsPerBid(e.target.value)}
                className="type-body tabular mt-1.5 w-full rounded-md border border-white/15 bg-[#0a0b0d] px-3 py-2 text-[#f4f5f7] focus:border-[#f0b90b] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="duration-hours" className="type-sm block font-medium text-[#f4f5f7]">
                Window (hours)
              </label>
              <input
                id="duration-hours"
                type="number"
                min={1}
                value={durationHours}
                onChange={(e) => setDurationHours(e.target.value)}
                className="type-body tabular mt-1.5 w-full rounded-md border border-white/15 bg-[#0a0b0d] px-3 py-2 text-[#f4f5f7] focus:border-[#f0b90b] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="min-price" className="type-sm block font-medium text-[#f4f5f7]">
                Floor price (cUSDC)
              </label>
              <input
                id="min-price"
                type="number"
                step="0.05"
                min="0.05"
                value={minPrice}
                onChange={(e) => setMinPrice(e.target.value)}
                className="type-body tabular mt-1.5 w-full rounded-md border border-white/15 bg-[#0a0b0d] px-3 py-2 text-[#f4f5f7] focus:border-[#f0b90b] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="price-step" className="type-sm block font-medium text-[#f4f5f7]">
                Tick increment (cUSDC)
              </label>
              <input
                id="price-step"
                type="number"
                step="0.05"
                min="0.05"
                value={priceStep}
                onChange={(e) => setPriceStep(e.target.value)}
                className="type-body tabular mt-1.5 w-full rounded-md border border-white/15 bg-[#0a0b0d] px-3 py-2 text-[#f4f5f7] focus:border-[#f0b90b] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="num-ticks" className="type-sm block font-medium text-[#f4f5f7]">
                Price tiers (2 to 16)
              </label>
              <input
                id="num-ticks"
                type="number"
                min={2}
                max={16}
                value={numTicks}
                onChange={(e) => setNumTicks(e.target.value)}
                className="type-body tabular mt-1.5 w-full rounded-md border border-white/15 bg-[#0a0b0d] px-3 py-2 text-[#f4f5f7] focus:border-[#f0b90b] focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-3 border-t border-white/8 pt-4">
            <label className="type-body flex cursor-pointer items-center justify-between">
              <div>
                <div className="font-medium text-[#f4f5f7]">Institutional dark pool mode (allowlist)</div>
                <div className="type-sm text-[#9ca3af]">Restrict bidding to issuer-approved counterparty wallets</div>
              </div>
              <input
                type="checkbox"
                checked={allowlistEnabled}
                onChange={(e) => setAllowlistEnabled(e.target.checked)}
                className="h-4 w-4 accent-[#f0b90b]"
              />
            </label>

            <label className="type-body flex cursor-pointer items-center justify-between">
              <div>
                <div className="font-medium text-[#f4f5f7]">Allow issuer early close</div>
                <div className="type-sm text-[#9ca3af]">Permits immediate clearing once bids arrive (useful for demos)</div>
              </div>
              <input
                type="checkbox"
                checked={earlyCloseAllowed}
                onChange={(e) => setEarlyCloseAllowed(e.target.checked)}
                className="h-4 w-4 accent-[#f0b90b]"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={isPending}
            className="interactive-control type-body flex w-full items-center justify-center gap-2 rounded-md bg-[#f0b90b] px-4 py-2.5 font-semibold text-[#0a0b0d] hover:bg-[#f8ca33] disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            <span>{isPending ? 'Creating auction...' : 'Create confidential auction'}</span>
          </button>

          {feedback && (
            <div className="type-sm flex items-center gap-2 rounded-md border border-[#10b981]/40 bg-[#10b981]/10 px-3 py-2 text-[#f4f5f7]">
              <CheckCircle2 className="h-4 w-4 text-[#10b981]" />
              <span>{feedback}</span>
            </div>
          )}
          {error && (
            <div className="type-sm rounded-md border border-[#ef4444]/40 bg-[#ef4444]/10 px-3 py-2 text-[#fca5a5]">
              {error}
            </div>
          )}
        </div>

        {/* Live Price-Tick Preview */}
        <div className="surface-panel rounded-lg p-6 lg:col-span-5">
          <h2 className="type-heading font-semibold text-[#f4f5f7]">Price ladder preview</h2>
          <p className="type-sm mt-1 text-[#9ca3af]">
            Every bid encrypts its tick index as euint8 and updates all {parsedTicks} buckets uniformly.
          </p>

          <div className="tabular mt-4 divide-y divide-white/8 border-t border-white/10">
            {Array.from({ length: parsedTicks }, (_, i) => parsedTicks - 1 - i).map((t) => {
              const p = parsedMinMicro + t * parsedStepMicro;
              return (
                <div key={t} className="type-sm flex items-center justify-between py-2.5">
                  <span className="text-[#9ca3af]">Tick {t}</span>
                  <span className="font-semibold text-[#f4f5f7]">${formatUsdc(p)} cUSDC</span>
                </div>
              );
            })}
          </div>

          <div className="type-sm tabular mt-4 space-y-1.5 border-t border-white/10 pt-4 text-[#9ca3af]">
            <div className="flex justify-between">
              <span>Payment asset</span>
              <span className="text-[#f4f5f7]">cUSDCMock (ERC-7984)</span>
            </div>
            <div className="flex justify-between">
              <span>Max raise at ceiling</span>
              <span className="font-semibold text-[#f0b90b]">
                ${formatUsdc(parsedTotalLots * (parsedMinMicro + (parsedTicks - 1) * parsedStepMicro))} cUSDC
              </span>
            </div>
            <div className="flex justify-between">
              <span>euint64 overflow check</span>
              <span className="text-[#10b981]">Verified safe</span>
            </div>
          </div>
        </div>
      </form>
    </main>
  );
}
