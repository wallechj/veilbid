import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, Lock, ShieldCheck, Sparkles, Trash2 } from 'lucide-react';
import { useAccount, usePublicClient, useReadContract, useReadContracts, useWriteContract } from 'wagmi';
import { useQueryClient } from '@tanstack/react-query';
import { useDecryptPublicValues, useDecryptValues, useEncrypt } from '@zama-fhe/react-sdk';
import { parseAbiItem, type Address, type Hex } from 'viem';
import {
  LAUNCHPAD_ADDRESS,
  VEILBID_ABI,
  ZERO_ADDRESS,
  ZAMA_BSC_TESTNET,
} from '../config/contracts';
import { formatUsdc, shortHandle } from '../lib/fheSimulator';

interface TestnetWorkspaceProps {
  selectedId: number;
  onSelectAuction: (id: number) => void;
}

interface OnChainAuction {
  auctionId: bigint;
  issuer: Address;
  saleToken: Address;
  paymentToken: Address;
  name: string;
  symbol: string;
  metadataURI: string;
  totalLots: bigint;
  lotSize: bigint;
  maxLotsPerBid: bigint;
  minPrice: bigint;
  priceStep: bigint;
  numTicks: number;
  biddingStart: bigint;
  biddingEnd: bigint;
  allowlistEnabled: boolean;
  earlyCloseAllowed: boolean;
  status: number;
  activeBidCount: number;
  claimedCount: number;
  proceedsClaimed: boolean;
  dustSwept: boolean;
  clearingTick: number;
  clearingPrice: bigint;
  totalSold: bigint;
  clearingFillBps: bigint;
  safeProceeds: bigint;
  unsoldLots: bigint;
}

const STATUS_LABELS: Record<number, string> = {
  0: 'Bidding open',
  1: 'KMS proof pending',
  2: 'Cleared & finalized',
};

const DESCRIPTIONS: Record<string, string> = {
  'Nova Protocol Genesis Launch':
    'Public sealed-bid launchpad. Every bid commits an encrypted limit price, lot size and cUSDC escrow until uniform-price clearing.',
  'BSCX Treasury OTC Block #4':
    'Allowlisted institutional dark-pool block auction. Counterparties submit encrypted price and block size without telegraphing order flow to public liquidity pools.',
};

const DEPLOY_BLOCK = BigInt(import.meta.env.VITE_DEPLOY_BLOCK || '148938540');
// FHE transactions run uniform homomorphic work, so their gas is deterministic per function.
// Passing explicit limits avoids slow/failing eth_estimateGas on public RPCs and keeps UX snappy.
const GAS_LIMITS: Record<string, bigint> = {
  placeBid: 4_000_000n,
  cancelBid: 2_500_000n,
  computeClearing: 4_000_000n,
  finalizeClearing: 1_000_000n,
  claim: 3_000_000n,
  claimProceeds: 1_500_000n,
  sweepRoundingDust: 1_500_000n,
};
const SEALED_BID_EVENT = parseAbiItem('event SealedBidPlaced(uint256 indexed auctionId, address indexed bidder)');
const ZERO_HANDLE = '0x0000000000000000000000000000000000000000000000000000000000000000' as Hex;
// Module-level: the encryption warm-up runs once per page load, not on every remount of the workspace.
let warmOnceDone = false;

const micro = (v: bigint | number) => Number(v) / 1_000_000;
const toBig = (v: unknown): bigint => {
  if (typeof v === 'bigint') return v;
  if (typeof v === 'string' && v.length > 0) return BigInt(v);
  if (typeof v === 'number') return BigInt(Math.trunc(v));
  return 0n;
};

export function TestnetWorkspace({ selectedId, onSelectAuction }: TestnetWorkspaceProps) {
  const { address, isConnected } = useAccount();
  const publicClient = usePublicClient();
  const queryClient = useQueryClient();
  const configured = LAUNCHPAD_ADDRESS !== ZERO_ADDRESS;

  const { mutateAsync: encryptValues, isPending: isEncrypting } = useEncrypt();
  const { mutateAsync: decryptPublic, isPending: isDecryptingPublic } = useDecryptPublicValues();
  const { writeContractAsync, isPending: isWritingChain } = useWriteContract();

  const [pending, setPending] = useState(false);
  const [kmsProof, setKmsProof] = useState<{ abiEncodedClearValues: Hex; decryptionProof: Hex } | null>(null);
  const kmsPromiseRef = useRef<{ key: string; promise: Promise<{ abiEncodedClearValues: Hex; decryptionProof: Hex }> } | null>(null);
  const decryptPublicRef = useRef(decryptPublic);
  const [selectedTick, setSelectedTick] = useState<number>(4);
  const [lotsInput, setLotsInput] = useState<string>('15000');
  const [privacyPerspective, setPrivacyPerspective] = useState<'public' | 'authorized'>('public');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // ---------------------------------------------------------------- reads
  const { data: auctionCount } = useReadContract({
    address: LAUNCHPAD_ADDRESS,
    abi: VEILBID_ABI,
    functionName: 'getAuctionCount',
    query: { enabled: configured, refetchInterval: 2000 },
  });

  const auctionIds = useMemo(() => {
    const n = Number(auctionCount ?? 0);
    return Array.from({ length: n }, (_, i) => BigInt(i));
  }, [auctionCount]);

  const { data: auctionReads } = useReadContracts({
    contracts: auctionIds.map((id) => ({
      address: LAUNCHPAD_ADDRESS,
      abi: VEILBID_ABI,
      functionName: 'getAuction' as const,
      args: [id] as const,
    })),
    query: { enabled: configured && auctionIds.length > 0, refetchInterval: 2000 },
  });

  const auctions = useMemo<OnChainAuction[]>(() => {
    if (!auctionReads) return [];
    return auctionReads
      .map((r) => r.result as unknown as OnChainAuction | undefined)
      .filter((a): a is OnChainAuction => Boolean(a));
  }, [auctionReads]);

  const auction = useMemo(
    () => auctions.find((a) => Number(a.auctionId) === selectedId) ?? auctions[0],
    [auctions, selectedId],
  );
  const auctionId = auction ? auction.auctionId : BigInt(selectedId);

  const { data: userBidRaw } = useReadContract({
    address: LAUNCHPAD_ADDRESS,
    abi: VEILBID_ABI,
    functionName: 'getUserBid',
    args: [auctionId, address ?? ZERO_ADDRESS],
    query: { enabled: configured && Boolean(auction) && Boolean(address), refetchInterval: 2000 },
  });

  const { data: clearingHandlesRaw } = useReadContract({
    address: LAUNCHPAD_ADDRESS,
    abi: VEILBID_ABI,
    functionName: 'getClearingHandles',
    args: [auctionId],
    query: { enabled: configured && Boolean(auction) && Number(auction?.status ?? 0) >= 1, refetchInterval: 2000 },
  });

  const { data: allowlisted } = useReadContract({
    address: LAUNCHPAD_ADDRESS,
    abi: VEILBID_ABI,
    functionName: 'isAllowlisted',
    args: [auctionId, address ?? ZERO_ADDRESS],
    query: { enabled: configured && Boolean(auction) && Boolean(address) && Boolean(auction?.allowlistEnabled) },
  });

  const userBid = useMemo(() => {
    if (!userBidRaw) return null;
    const raw = userBidRaw as unknown as Record<string, unknown> & unknown[];
    const active = Boolean(raw.active ?? raw[0]);
    const claimed = Boolean(raw.claimed ?? raw[1]);
    const tickHandle = (raw.tick ?? raw[2] ?? ZERO_HANDLE) as Hex;
    const lotsHandle = (raw.lots ?? raw[3] ?? ZERO_HANDLE) as Hex;
    const depositHandle = (raw.deposit ?? raw[4] ?? ZERO_HANDLE) as Hex;
    const claimedLotsHandle = (raw.claimedLots ?? raw[5] ?? ZERO_HANDLE) as Hex;
    const claimedRefundHandle = (raw.claimedRefund ?? raw[6] ?? ZERO_HANDLE) as Hex;
    if (!active) return null;
    return { active, claimed, tickHandle, lotsHandle, depositHandle, claimedLotsHandle, claimedRefundHandle };
  }, [userBidRaw]);

  // Real bidders enumerated from SealedBidPlaced logs (newest first)
  const [bidderLogs, setBidderLogs] = useState<{ bidder: Address; txHash: Hex; blockNumber: bigint }[]>([]);
  useEffect(() => {
    if (!publicClient || !configured || !auction) return;
    let cancelled = false;
    (async () => {
      try {
        const logs = await publicClient.getLogs({
          address: LAUNCHPAD_ADDRESS,
          event: SEALED_BID_EVENT,
          args: { auctionId: auction.auctionId },
          fromBlock: DEPLOY_BLOCK,
          toBlock: 'latest',
        });
        if (cancelled) return;
        const rows = logs
          .map((l) => ({
            bidder: (l.args.bidder ?? ZERO_ADDRESS) as Address,
            txHash: l.transactionHash as Hex,
            blockNumber: l.blockNumber ?? 0n,
          }))
          .reverse();
        setBidderLogs(rows);
      } catch {
        /* keep previous list on transient RPC errors */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [publicClient, configured, auction, auction?.activeBidCount]);

  // ---------------------------------------------------------------- decrypt
  const [wantDecrypt, setWantDecrypt] = useState(false);
  const bidHandles = useMemo<Hex[]>(
    () => (userBid ? [userBid.tickHandle, userBid.lotsHandle, userBid.depositHandle] : []),
    [userBid],
  );
  const claimHandles = useMemo<Hex[]>(
    () => (userBid?.claimed ? [userBid.claimedLotsHandle, userBid.claimedRefundHandle] : []),
    [userBid],
  );
  const bidDecryptInputs = useMemo(
    () => bidHandles.map((h) => ({ encryptedValue: h, contractAddress: LAUNCHPAD_ADDRESS })),
    [bidHandles],
  );
  const claimDecryptInputs = useMemo(
    () => claimHandles.map((h) => ({ encryptedValue: h, contractAddress: LAUNCHPAD_ADDRESS })),
    [claimHandles],
  );

  const {
    data: decryptedBid,
    isFetching: decryptingBid,
    error: decryptBidError,
  } = useDecryptValues(bidDecryptInputs, { enabled: wantDecrypt && bidHandles.length === 3 && isConnected });

  const {
    data: decryptedClaim,
    isFetching: decryptingClaim,
  } = useDecryptValues(claimDecryptInputs, { enabled: wantDecrypt && claimHandles.length === 2 && isConnected });

  useEffect(() => {
    if (!userBid) setWantDecrypt(false);
    else if (privacyPerspective === 'authorized') setWantDecrypt(true);
  }, [userBid, privacyPerspective]);

  // Warm the Zama encryption worker + relayer input-proof path once per page load, so the first real
  // sealed bid does not pay the one-time WASM/relayer cold-start latency. No tx, no state change.
  const encryptRef = useRef(encryptValues);
  useEffect(() => {
    encryptRef.current = encryptValues;
  }, [encryptValues]);
  useEffect(() => {
    if (warmOnceDone || !configured || !isConnected || !address || !auction) return;
    warmOnceDone = true;
    encryptRef
      .current({
        values: [
          { value: 1n, type: 'euint8' },
          { value: 1n, type: 'euint64' },
        ],
        contractAddress: LAUNCHPAD_ADDRESS,
        userAddress: address,
      })
      .catch(() => {});
  }, [configured, isConnected, address, auction]);

  const plain = useMemo(() => {
    if (!decryptedBid || bidHandles.length !== 3) return null;
    const tick = decryptedBid[bidHandles[0]];
    const lots = decryptedBid[bidHandles[1]];
    const deposit = decryptedBid[bidHandles[2]];
    if (tick === undefined || lots === undefined || deposit === undefined) return null;
    return { tick: Number(toBig(tick)), lots: Number(toBig(lots)), deposit: toBig(deposit) };
  }, [decryptedBid, bidHandles]);

  const plainClaim = useMemo(() => {
    if (!decryptedClaim || claimHandles.length !== 2) return null;
    const lots = decryptedClaim[claimHandles[0]];
    const refund = decryptedClaim[claimHandles[1]];
    if (lots === undefined || refund === undefined) return null;
    return { lots: Number(toBig(lots)), refund: toBig(refund) };
  }, [decryptedClaim, claimHandles]);

  // ---------------------------------------------------------------- derived
  const numTicks = auction ? Number(auction.numTicks) : 8;
  const safeSelectedTick = Math.min(selectedTick, numTicks - 1);
  const minPrice = auction ? Number(auction.minPrice) : 1_000_000;
  const priceStep = auction ? Number(auction.priceStep) : 250_000;
  const tickPrice = (tick: number) => minPrice + tick * priceStep;
  const parsedLots = Math.max(
    0,
    Math.min(auction ? Number(auction.maxLotsPerBid) : 25000, Number.parseInt(lotsInput || '0', 10) || 0),
  );
  const requiredEscrow = parsedLots * tickPrice(safeSelectedTick);

  const status = auction ? Number(auction.status) : 0;
  const activeBidCount = auction ? Number(auction.activeBidCount) : 0;
  const claimedCount = auction ? Number(auction.claimedCount) : 0;
  const isIssuer = Boolean(address && auction && address.toLowerCase() === auction.issuer.toLowerCase());
  const clearingHandles = (clearingHandlesRaw as unknown as Hex[] | undefined) ?? null;

  const busy = pending || isEncrypting || isDecryptingPublic || isWritingChain;

  // Prefetch the KMS public decryption proof as soon as computeClearing lands, so the
  // "Finalize clearing" transaction only needs to verify signatures on-chain. The in-flight
  // promise is cached per handle set so a click on Finalize awaits it instead of re-requesting.
  const kmsKey = status === 1 && clearingHandles && clearingHandles.length === 4 ? `${auctionId}:${clearingHandles[0]}` : null;
  useEffect(() => {
    decryptPublicRef.current = decryptPublic;
  }, [decryptPublic]);
  useEffect(() => {
    if (!kmsKey || !clearingHandles || clearingHandles.length !== 4) return;
    if (kmsPromiseRef.current?.key === kmsKey) return;
    const promise = decryptPublicRef
      .current([...clearingHandles])
      .then((res) => ({ abiEncodedClearValues: res.abiEncodedClearValues, decryptionProof: res.decryptionProof }));
    kmsPromiseRef.current = { key: kmsKey, promise };
    promise
      .then((res) => {
        if (kmsPromiseRef.current?.key === kmsKey) setKmsProof(res);
      })
      .catch(() => {
        if (kmsPromiseRef.current?.key === kmsKey) kmsPromiseRef.current = null;
      });
  }, [kmsKey, clearingHandles]);


  // ---------------------------------------------------------------- writes
  async function sendTx(functionName: string, args: readonly unknown[]) {
    if (!publicClient) throw new Error('No RPC client available.');
    const hash = await writeContractAsync({
      address: LAUNCHPAD_ADDRESS,
      abi: VEILBID_ABI,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      functionName: functionName as any,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      args: args as any,
      gas: GAS_LIMITS[functionName],
    });
    // Poll the receipt directly so confirmations land as soon as the next block is mined
    // (the default wagmi/viem watcher waits on a 4s block poll, which feels sluggish on BSC Testnet).
    let receipt = await publicClient.getTransactionReceipt({ hash }).catch(() => null);
    for (let i = 0; !receipt && i < 200; i++) {
      await new Promise((resolve) => setTimeout(resolve, 700));
      receipt = await publicClient.getTransactionReceipt({ hash }).catch(() => null);
    }
    if (!receipt) throw new Error(`Timed out waiting for confirmation: ${hash}`);
    if (receipt.status !== 'success') throw new Error(`Transaction reverted: ${hash}`);
    await queryClient.invalidateQueries();
    return { hash, blockNumber: receipt.blockNumber };
  }

  async function handleSubmitBid() {
    setErrorMessage(null);
    setStatusMessage(null);
    if (!auction) return;
    if (parsedLots <= 0) {
      setErrorMessage('Enter a lot quantity greater than zero.');
      return;
    }
    if (!isConnected || !address) {
      setErrorMessage('Connect a wallet on BSC Testnet first.');
      return;
    }
    setPending(true);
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
      const { hash, blockNumber } = await sendTx('placeBid', [
        auction.auctionId,
        encrypted.encryptedValues[0],
        encrypted.encryptedValues[1],
        encrypted.inputProof,
      ]);
      setStatusMessage(`Sealed bid confirmed on BSC Testnet (${hash.slice(0, 12)}...) in block ${blockNumber}.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Transaction failed.');
    } finally {
      setPending(false);
    }
  }

  async function handleCancelBid() {
    setErrorMessage(null);
    setStatusMessage(null);
    if (!auction) return;
    setPending(true);
    try {
      await sendTx('cancelBid', [auction.auctionId]);
      setStatusMessage('Bid cancelled on BSC Testnet and cUSDC escrow refunded.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Cancel failed.');
    } finally {
      setPending(false);
    }
  }

  async function handleComputeClearing() {
    setErrorMessage(null);
    setStatusMessage(null);
    if (!auction) return;
    setPending(true);
    try {
      setStatusMessage('Running O(T) homomorphic clearing sweep on BSC Testnet...');
      const { hash } = await sendTx('computeClearing', [auction.auctionId]);
      setStatusMessage(
        `Homomorphic O(T) downward sweep complete on BSC Testnet (${hash.slice(0, 12)}...) — 4 aggregate clearing handles marked for KMS proof.`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'computeClearing failed.');
    } finally {
      setPending(false);
    }
  }

  async function handleFinalizeClearing() {
    setErrorMessage(null);
    setStatusMessage(null);
    if (!auction) return;
    setPending(true);
    try {
      let proof = kmsProof;
      if (!proof && kmsKey && kmsPromiseRef.current?.key === kmsKey) {
        setStatusMessage('Awaiting Zama KMS threshold decryption signatures...');
        proof = await kmsPromiseRef.current.promise.catch(() => null);
      }
      if (!proof) {
        setStatusMessage('Fetching KMS threshold decryption signatures via Zama Relayer...');
        if (!clearingHandles || clearingHandles.length !== 4) {
          throw new Error('Clearing handles are not available on-chain yet. Run computeClearing first.');
        }
        const kmsResult = await decryptPublic([...clearingHandles]);
        proof = { abiEncodedClearValues: kmsResult.abiEncodedClearValues, decryptionProof: kmsResult.decryptionProof };
      }
      setStatusMessage('Verifying KMS signatures on-chain via FHE.checkSignatures...');
      await sendTx('finalizeClearing', [auction.auctionId, proof.abiEncodedClearValues, proof.decryptionProof]);
      const fresh = await publicClient!.readContract({
        address: LAUNCHPAD_ADDRESS,
        abi: VEILBID_ABI,
        functionName: 'getAuction',
        args: [auction.auctionId],
      });
      const freshPrice = Number(fresh.clearingPrice);
      const freshFill = Number(fresh.clearingFillBps) / 100;
      setStatusMessage(
        `KMS threshold proof verified on-chain via FHE.checkSignatures. Uniform clearing price locked at $${formatUsdc(
          freshPrice,
        )} cUSDC (${freshFill.toFixed(2)}% clearing-tick fill).`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Finalization failed.');
    } finally {
      setPending(false);
    }
  }

  async function handleClaim() {
    setErrorMessage(null);
    setStatusMessage(null);
    if (!auction) return;
    setPending(true);
    try {
      const { hash } = await sendTx('claim', [auction.auctionId]);
      setStatusMessage(`Branchless confidential claim settled on BSC Testnet (${hash.slice(0, 12)}...).`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Claim failed.');
    } finally {
      setPending(false);
    }
  }

  async function handleClaimProceeds() {
    setErrorMessage(null);
    setStatusMessage(null);
    if (!auction) return;
    setPending(true);
    try {
      const { hash } = await sendTx('claimProceeds', [auction.auctionId]);
      setStatusMessage(`Issuer proceeds claimed on BSC Testnet (${hash.slice(0, 12)}...) — guaranteed cUSDC and unsold tokens transferred confidentially.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'claimProceeds failed.');
    } finally {
      setPending(false);
    }
  }

  async function handleSweepDust() {
    setErrorMessage(null);
    setStatusMessage(null);
    if (!auction) return;
    setPending(true);
    try {
      const { hash } = await sendTx('sweepRoundingDust', [auction.auctionId]);
      setStatusMessage(`Exact pro-rata rounding dust swept on BSC Testnet (${hash.slice(0, 12)}...) — 100% solvency reconciliation complete.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'sweepRoundingDust failed.');
    } finally {
      setPending(false);
    }
  }

  // ---------------------------------------------------------------- render
  if (!configured) {
    return (
      <main className="mx-auto max-w-[1380px] px-4 py-6 sm:px-6">
        <div className="surface-panel rounded-lg p-6">
          <h1 className="font-display text-2xl font-bold text-[#f4f5f7]">BSC Testnet mode is not configured</h1>
          <p className="type-body mt-2 text-[#9ca3af]">
            Set <code className="text-[#f0b90b]">VITE_LAUNCHPAD_ADDRESS</code> in <code>frontend/.env</code> after deploying{' '}
            <code>VeilBidLaunchpad</code>, or switch back to Interactive demo.
          </p>
        </div>
      </main>
    );
  }

  if (!auction) {
    return (
      <main className="mx-auto max-w-[1380px] px-4 py-6 sm:px-6">
        <div className="surface-panel rounded-lg p-6">
          <h1 className="font-display text-2xl font-bold text-[#f4f5f7]">Syncing on-chain auctions from BSC Testnet...</h1>
          <p className="type-body mt-2 text-[#9ca3af]">Reading VeilBidLaunchpad at {shortHandle(LAUNCHPAD_ADDRESS)}.</p>
        </div>
      </main>
    );
  }

  const maxPrice = tickPrice(numTicks - 1);
  const clearingTick = Number(auction.clearingTick);
  const fillBps = Number(auction.clearingFillBps);
  const clearingPrice = Number(auction.clearingPrice);
  const finalized = status === 2;
  const handleCount = auctionIds.length || 1;
  const statusLabel = STATUS_LABELS[status] ?? 'Unknown';
  const allClaimed = activeBidCount > 0 && claimedCount >= activeBidCount;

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
        <div className="type-sm tabular text-[#9ca3af]">
          Contract:{' '}
          <a
            href={`${ZAMA_BSC_TESTNET.explorerBase}/address/${LAUNCHPAD_ADDRESS}`}
            target="_blank"
            rel="noreferrer"
            className="text-[#f0b90b] underline decoration-[#f0b90b]/40 underline-offset-4 hover:decoration-[#f0b90b]"
          >
            {shortHandle(LAUNCHPAD_ADDRESS)}
          </a>
        </div>
      </div>

      {/* Main 12-column terminal workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left column: Auction Directory */}
        <aside className="lg:col-span-4">
          <div className="surface-panel rounded-lg">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <h2 className="type-heading font-semibold text-[#f4f5f7]">Active venues</h2>
              <span className="type-sm tabular text-[#9ca3af]">{handleCount} pools</span>
            </div>

            <div className="divide-y divide-white/8">
              {auctions.map((item) => {
                const isSelected = item.auctionId === auction.auctionId;
                const itemMax = Number(item.minPrice) + (Number(item.numTicks) - 1) * Number(item.priceStep);
                const itemStatus = Number(item.status);
                return (
                  <button
                    key={item.auctionId.toString()}
                    type="button"
                    onClick={() => {
                      onSelectAuction(Number(item.auctionId));
                      setSelectedTick(Math.min(3, Number(item.numTicks) - 1));
                      setStatusMessage(null);
                      setErrorMessage(null);
                      setPrivacyPerspective('public');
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
                          itemStatus === 2 ? 'text-[#10b981]' : itemStatus === 1 ? 'text-[#f0b90b]' : 'text-[#f4f5f7]'
                        }`}
                      >
                        {STATUS_LABELS[itemStatus]}
                      </span>
                    </div>

                    <div className="type-sm tabular mt-3 grid grid-cols-3 gap-2 text-[#9ca3af]">
                      <div>
                        <div className="text-[#9ca3af]">Supply</div>
                        <div className="font-medium text-[#f4f5f7]">{Number(item.totalLots).toLocaleString()}</div>
                      </div>
                      <div>
                        <div className="text-[#9ca3af]">Range</div>
                        <div className="font-medium text-[#f4f5f7]">
                          ${formatUsdc(Number(item.minPrice))} - ${formatUsdc(itemMax)}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[#9ca3af]">Sealed bids</div>
                        <div className="font-medium text-[#f4f5f7]">{Number(item.activeBidCount)}</div>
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
                  disabled={status !== 0 || activeBidCount === 0 || busy}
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
                  disabled={status !== 1 || busy}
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
                  disabled={status !== 2 || !userBid || userBid.claimed || busy}
                  onClick={handleClaim}
                  className="interactive-control type-sm shrink-0 rounded-md bg-[#10b981] px-3 py-1.5 font-semibold text-[#0a0b0d] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {userBid?.claimed ? 'Claimed' : 'Claim settlement'}
                </button>
              </div>

              {isIssuer && (
                <div className="border-t border-white/8 pt-3">
                  <div className="type-body font-medium text-[#f4f5f7]">4. Issuer settlement</div>
                  <div className="type-sm text-[#9ca3af]">
                    {auction.dustSwept
                      ? 'Rounding dust swept · 100% solvency'
                      : auction.proceedsClaimed
                        ? allClaimed
                          ? 'All bidders claimed · dust ready to sweep'
                          : `Awaiting bidders: ${claimedCount} of ${activeBidCount} claimed`
                        : 'Guaranteed proceeds + exact rounding dust'}
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={status !== 2 || auction.proceedsClaimed || busy}
                      onClick={handleClaimProceeds}
                      className="interactive-control type-sm rounded-md border border-white/15 bg-[#171a21] px-3 py-1.5 font-medium text-[#f4f5f7] hover:border-[#f0b90b] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {auction.proceedsClaimed ? 'Proceeds claimed' : 'Claim proceeds'}
                    </button>
                    <button
                      type="button"
                      disabled={status !== 2 || !auction.proceedsClaimed || !allClaimed || auction.dustSwept || busy}
                      onClick={handleSweepDust}
                      className="interactive-control type-sm rounded-md border border-white/15 bg-[#171a21] px-3 py-1.5 font-medium text-[#f4f5f7] hover:border-[#f0b90b] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {auction.dustSwept ? 'Dust swept' : 'Sweep rounding dust'}
                    </button>
                  </div>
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
                <p className="type-body mt-1 max-w-[65ch] text-[#9ca3af]">
                  {DESCRIPTIONS[auction.name] ?? 'Confidential sealed-bid auction settled in FHE.'}
                </p>
              </div>
              <div className="type-sm shrink-0 text-right">
                <div className="text-[#9ca3af]">Status</div>
                <div className={`font-semibold ${status === 2 ? 'text-[#10b981]' : 'text-[#f0b90b]'}`}>{statusLabel}</div>
              </div>
            </div>

            <div className="tabular mt-5 grid grid-cols-2 gap-4 border-t border-white/10 pt-4 sm:grid-cols-4">
              <div>
                <div className="type-sm text-[#9ca3af]">Total allocation</div>
                <div className="type-heading mt-0.5 font-semibold text-[#f4f5f7]">
                  {Number(auction.totalLots).toLocaleString()} {auction.symbol}
                </div>
              </div>
              <div>
                <div className="type-sm text-[#9ca3af]">Price band</div>
                <div className="type-heading mt-0.5 font-semibold text-[#f4f5f7]">
                  ${formatUsdc(Number(auction.minPrice))} to ${formatUsdc(maxPrice)}
                </div>
              </div>
              <div>
                <div className="type-sm text-[#9ca3af]">Uniform clearing price</div>
                <div className="type-heading mt-0.5 font-semibold text-[#10b981]">
                  {finalized ? `$${formatUsdc(clearingPrice)} cUSDC` : 'Encrypted'}
                </div>
              </div>
              <div>
                <div className="type-sm text-[#9ca3af]">Clearing-tick fill</div>
                <div className="type-heading mt-0.5 font-semibold text-[#f4f5f7]">
                  {finalized ? `${(fillBps / 100).toFixed(2)}%` : 'Encrypted'}
                </div>
              </div>
            </div>

            <div className="type-sm tabular mt-4 border-t border-white/8 pt-3 text-[#9ca3af]">
              Synced with BSC Testnet on-chain state: active bids = {activeBidCount}, status = {statusLabel}.
              {auction.allowlistEnabled && (
                <span> Allowlist enforced{isConnected ? (allowlisted ? ' · you are allowlisted' : ' · not allowlisted') : ''}.</span>
              )}
              {finalized && (
                <span>
                  {' '}
                  Clearing tick {clearingTick} · sold {Number(auction.totalSold).toLocaleString()} {auction.symbol}.
                </span>
              )}
            </div>
          </div>

          {/* Interactive Price-Tick Ladder + Sealed Bid Ticket */}
          <div className="surface-panel rounded-lg p-5 sm:p-6">
            <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
              {/* Price-Tick Ladder */}
              <div className="md:col-span-7">
                <h3 className="type-heading font-semibold text-[#f4f5f7]">Encrypted price-tick ladder</h3>
                <p className="type-sm mt-1 text-[#9ca3af]">
                  Select your maximum willingness-to-pay tick. Every bid updates all {numTicks} buckets with uniform FHE work.
                </p>

                <div className="mt-4 space-y-1.5" role="radiogroup" aria-label="Price tick selection">
                  {Array.from({ length: numTicks }, (_, idx) => numTicks - 1 - idx).map((tick) => {
                    const priceMicro = tickPrice(tick);
                    const isSelected = tick === safeSelectedTick;
                    const isClearing = finalized && clearingTick === tick;
                    const isAboveClearing = finalized && tick > clearingTick;
                    const isBelowClearing = finalized && tick < clearingTick;
                    return (
                      <button
                        key={tick}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        disabled={status !== 0}
                        onClick={() => setSelectedTick(tick)}
                        className={`interactive-control tabular flex w-full items-center justify-between rounded-md border px-3.5 py-2.5 text-left ${
                          isClearing
                            ? 'border-[#10b981] bg-[#10b981]/12'
                            : isSelected && status === 0
                              ? 'border-[#f0b90b] bg-[#f0b90b]/12'
                              : 'border-white/8 bg-[#171a21]/70 hover:border-white/20'
                        } disabled:cursor-default`}
                      >
                        <div className="flex shrink-0 items-center gap-2.5 whitespace-nowrap sm:gap-3">
                          <span className="type-sm w-11 font-medium text-[#9ca3af]">Tick {tick}</span>
                          <span className="type-body font-semibold text-[#f4f5f7]">${formatUsdc(priceMicro)} cUSDC</span>
                        </div>

                        <div className="type-sm text-right">
                          {isClearing ? (
                            <span className="font-semibold text-[#10b981]">
                              Clearing tick ({(fillBps / 100).toFixed(1)}% fill)
                            </span>
                          ) : isAboveClearing ? (
                            <span className="text-[#10b981]">100% filled at clearing price</span>
                          ) : isBelowClearing ? (
                            <span className="text-[#9ca3af]">Unfilled · Bucket stays encrypted</span>
                          ) : (
                            <span className="text-[#9ca3af]">Demand bucket: sealed euint64</span>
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
                        max={Number(auction.maxLotsPerBid)}
                        disabled={status !== 0}
                        value={lotsInput}
                        onChange={(e) => setLotsInput(e.target.value)}
                        className="interactive-control type-body tabular mt-1.5 w-full rounded-md border border-white/15 bg-[#0a0b0d] px-3 py-2.5 text-[#f4f5f7] focus:border-[#f0b90b] focus:outline-none disabled:opacity-50"
                      />
                      <div className="type-sm tabular mt-1 text-[#9ca3af]">
                        Max per bid: {Number(auction.maxLotsPerBid).toLocaleString()} {auction.symbol}
                      </div>
                    </div>

                    <div className="space-y-2 border-t border-white/8 pt-3">
                      <div className="type-sm tabular flex justify-between">
                        <span className="text-[#9ca3af]">Encrypted limit price</span>
                        <span className="font-medium text-[#f4f5f7]">${formatUsdc(tickPrice(safeSelectedTick))} cUSDC</span>
                      </div>
                      <div className="type-sm tabular flex justify-between">
                        <span className="text-[#9ca3af]">Encrypted cUSDC escrow</span>
                        <span className="font-semibold text-[#f0b90b]">${formatUsdc(requiredEscrow)} cUSDC</span>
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
                    disabled={status !== 0 || busy || Boolean(userBid)}
                    onClick={handleSubmitBid}
                    className="interactive-control type-body flex w-full items-center justify-center gap-2 rounded-md bg-[#f0b90b] px-4 py-2.5 font-semibold text-[#0a0b0d] hover:bg-[#f8ca33] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Lock className="h-4 w-4" />
                    <span>
                      {busy && status === 0
                        ? 'Encrypting & submitting...'
                        : userBid
                          ? 'Active sealed bid submitted'
                          : 'Encrypt & submit sealed bid'}
                    </span>
                  </button>

                  {userBid && status === 0 && (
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
                  onClick={() => {
                    setPrivacyPerspective('authorized');
                    if (userBid) setWantDecrypt(true);
                  }}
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
                  {(() => {
                    const rows = bidderLogs.filter((r) => !address || r.bidder.toLowerCase() !== address.toLowerCase());
                    const userRow = userBid && address ? { bidder: address, txHash: null as Hex | null, blockNumber: 0n } : null;
                    const all = userRow ? [userRow, ...rows] : rows;
                    if (all.length === 0) {
                      return (
                        <tr>
                          <td colSpan={5} className="py-4 text-[#9ca3af]">
                            No sealed bids on this auction yet. Connect your wallet and submit the first encrypted bid.
                          </td>
                        </tr>
                      );
                    }
                    return all.map((row, i) => {
                      const isUser = Boolean(address && row.bidder.toLowerCase() === address.toLowerCase());
                      const shortAddr = `${row.bidder.slice(0, 6)}...${row.bidder.slice(-4)}`;
                      const canDecrypt = privacyPerspective === 'authorized' && isUser;
                      return (
                        <tr key={`${row.bidder}-${i}`} className={isUser ? 'bg-[#f0b90b]/[0.06]' : ''}>
                          <td className="py-3 pr-4">
                            <div className="font-medium text-[#f4f5f7]">
                              {isUser ? 'Your wallet' : 'Sealed bidder'} {isUser ? '(You)' : ''}
                            </div>
                            <div className="text-[#9ca3af]">
                              {shortAddr}
                              {row.txHash ? ` · tx ${shortHandle(row.txHash)}` : ''}
                            </div>
                          </td>
                          <td className="py-3 pr-4">
                            {isUser ? (
                              canDecrypt && plain ? (
                                <span className="font-semibold text-[#f0b90b]">
                                  Tick {plain.tick} (${formatUsdc(tickPrice(plain.tick))})
                                </span>
                              ) : canDecrypt && decryptingBid ? (
                                <span className="text-[#9ca3af]">Decrypting...</span>
                              ) : canDecrypt && decryptBidError ? (
                                <span className="text-[#fca5a5]">Permit required</span>
                              ) : (
                                <span className="text-[#9ca3af]">enc({shortHandle(userBid?.tickHandle ?? ZERO_HANDLE)})</span>
                              )
                            ) : (
                              <span className="text-[#9ca3af]">sealed · euint8</span>
                            )}
                          </td>
                          <td className="py-3 pr-4">
                            {isUser ? (
                              canDecrypt && plain ? (
                                <span className="font-semibold text-[#f4f5f7]">
                                  {plain.lots.toLocaleString()} {auction.symbol}
                                </span>
                              ) : canDecrypt && decryptingBid ? (
                                <span className="text-[#9ca3af]">Decrypting...</span>
                              ) : (
                                <span className="text-[#9ca3af]">enc({shortHandle(userBid?.lotsHandle ?? ZERO_HANDLE)})</span>
                              )
                            ) : (
                              <span className="text-[#9ca3af]">sealed · euint64</span>
                            )}
                          </td>
                          <td className="py-3 pr-4">
                            {isUser ? (
                              canDecrypt && plain ? (
                                <span className="font-medium text-[#f4f5f7]">${formatUsdc(Number(plain.deposit))} cUSDC</span>
                              ) : canDecrypt && decryptingBid ? (
                                <span className="text-[#9ca3af]">Decrypting...</span>
                              ) : (
                                <span className="text-[#9ca3af]">enc({shortHandle(userBid?.depositHandle ?? ZERO_HANDLE)})</span>
                              )
                            ) : (
                              <span className="text-[#9ca3af]">sealed · euint64</span>
                            )}
                          </td>
                          <td className="py-3 text-right">
                            {isUser ? (
                              !userBid?.claimed ? (
                                <span className="text-[#9ca3af]">{finalized ? 'Ready to claim' : 'Locked in FHE'}</span>
                              ) : canDecrypt && plainClaim ? (
                                <span className="font-semibold text-[#10b981]">
                                  {plainClaim.lots.toLocaleString()} {auction.symbol} · Refund ${formatUsdc(Number(plainClaim.refund))}
                                </span>
                              ) : canDecrypt && decryptingClaim ? (
                                <span className="text-[#9ca3af]">Decrypting settlement...</span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[#9ca3af]">
                                  <ShieldCheck className="h-3.5 w-3.5 text-[#10b981]" />
                                  <span>Claimed (amount hidden)</span>
                                </span>
                              )
                            ) : (
                              <span className="text-[#9ca3af]">{finalized ? 'Private (ACL)' : 'Locked in FHE'}</span>
                            )}
                          </td>
                        </tr>
                      );
                    });
                  })()}
                </tbody>
              </table>
            </div>

            {status >= 1 && clearingHandles && clearingHandles.length === 4 && (
              <div className="type-sm mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/8 pt-3 text-[#9ca3af]">
                <span className="inline-flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5 text-[#f0b90b]" />
                  <span>
                    KMS public decryption proof (4 aggregate handles only): {shortHandle(clearingHandles[0])} ·{' '}
                    {shortHandle(clearingHandles[1])} · {shortHandle(clearingHandles[2])} · {shortHandle(clearingHandles[3])}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1 text-[#10b981]">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Individual bids never decrypted</span>
                </span>
              </div>
            )}

            {privacyPerspective === 'authorized' && !userBid && (
              <div className="type-sm mt-4 text-[#9ca3af]">
                No sealed bid from your wallet on this auction yet — place a bid to decrypt your own order via EIP-712 permit.
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
