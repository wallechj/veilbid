// Exact TypeScript mirror of VeilBidLaunchpad.sol for instant zero-gas Sandbox simulation.
// Uses identical O(T) downward homomorphic sweep, pro-rata fillBps, and branchless settlement formulas.

export type AuctionStatus = 0 | 1 | 2; // 0: OPEN, 1: CLEARING_PENDING, 2: FINALIZED

export interface SimulatedBid {
  id: string;
  bidder: string;
  label: string;
  isCurrentUser: boolean;
  tick: number;
  lots: number;
  depositMicro: number;
  tickHandle: string;
  lotsHandle: string;
  depositHandle: string;
  claimed: boolean;
  claimedLots: number;
  claimedRefundMicro: number;
  timestamp: string;
}

export interface SimulatedAuction {
  id: number;
  name: string;
  symbol: string;
  description: string;
  issuer: string;
  saleToken: string;
  paymentToken: string;
  totalLots: number;
  maxLotsPerBid: number;
  minPriceMicro: number; // 1_000_000 = $1.00 cUSDC
  priceStepMicro: number;
  numTicks: number;
  biddingEndLabel: string;
  allowlistEnabled: boolean;
  status: AuctionStatus;
  bids: SimulatedBid[];
  clearingTick: number | null;
  clearingPriceMicro: number | null;
  totalSold: number;
  clearingFillBps: number;
  demandAbove: number;
  demandAt: number;
  safeProceedsMicro: number;
  unsoldLots: number;
  proceedsClaimed: boolean;
  kmsProofHex: string | null;
}

export function deterministicHandle(seed: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x12345678;
  for (let i = 0; i < seed.length; i++) {
    h1 ^= seed.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= seed.charCodeAt(i) + i;
    h2 = Math.imul(h2, 0x27d4eb2d);
  }
  const partA = (h1 >>> 0).toString(16).padStart(8, '0');
  const partB = (h2 >>> 0).toString(16).padStart(8, '0');
  const partC = ((h1 ^ h2) >>> 0).toString(16).padStart(8, '0');
  const partD = ((h1 + h2) >>> 0).toString(16).padStart(8, '0');
  return `0x${partA}${partB}${partC}${partD}${partA}${partB}${partC}${partD}`;
}

export function shortHandle(handle: string): string {
  if (handle.length <= 14) return handle;
  return `${handle.slice(0, 8)}...${handle.slice(-6)}`;
}

export function formatUsdc(micro: number): string {
  return (micro / 1_000_000).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function tickPriceMicro(auction: Pick<SimulatedAuction, 'minPriceMicro' | 'priceStepMicro'>, tick: number): number {
  return auction.minPriceMicro + tick * auction.priceStepMicro;
}

export function createInitialSandboxAuctions(): SimulatedAuction[] {
  const novaBids: SimulatedBid[] = [
    {
      id: 'b-1',
      bidder: '0x71C9...4A82',
      label: 'Desk Alpha',
      isCurrentUser: false,
      tick: 5, // $2.25
      lots: 25000,
      depositMicro: 25000 * 2_250_000,
      tickHandle: deterministicHandle('nova-b1-tick'),
      lotsHandle: deterministicHandle('nova-b1-lots'),
      depositHandle: deterministicHandle('nova-b1-dep'),
      claimed: false,
      claimedLots: 0,
      claimedRefundMicro: 0,
      timestamp: '14m ago',
    },
    {
      id: 'b-2',
      bidder: '0x3F8A...9E11',
      label: 'Quant Vault',
      isCurrentUser: false,
      tick: 4, // $2.00
      lots: 35000,
      depositMicro: 35000 * 2_000_000,
      tickHandle: deterministicHandle('nova-b2-tick'),
      lotsHandle: deterministicHandle('nova-b2-lots'),
      depositHandle: deterministicHandle('nova-b2-dep'),
      claimed: false,
      claimedLots: 0,
      claimedRefundMicro: 0,
      timestamp: '9m ago',
    },
    {
      id: 'b-3',
      bidder: '0xA92D...10C4',
      label: 'Meridian Capital',
      isCurrentUser: false,
      tick: 3, // $1.75
      lots: 30000,
      depositMicro: 30000 * 1_750_000,
      tickHandle: deterministicHandle('nova-b3-tick'),
      lotsHandle: deterministicHandle('nova-b3-lots'),
      depositHandle: deterministicHandle('nova-b3-dep'),
      claimed: false,
      claimedLots: 0,
      claimedRefundMicro: 0,
      timestamp: '6m ago',
    },
    {
      id: 'b-4',
      bidder: '0xE41B...77F0',
      label: 'Retail Syndicate',
      isCurrentUser: false,
      tick: 1, // $1.25
      lots: 25000,
      depositMicro: 25000 * 1_250_000,
      tickHandle: deterministicHandle('nova-b4-tick'),
      lotsHandle: deterministicHandle('nova-b4-lots'),
      depositHandle: deterministicHandle('nova-b4-dep'),
      claimed: false,
      claimedLots: 0,
      claimedRefundMicro: 0,
      timestamp: '2m ago',
    },
  ];

  const bscxBids: SimulatedBid[] = [
    {
      id: 'd-1',
      bidder: '0x94A0...C31E',
      label: 'GSR Institutional',
      isCurrentUser: false,
      tick: 4, // $6.00
      lots: 18000,
      depositMicro: 18000 * 6_000_000,
      tickHandle: deterministicHandle('bscx-d1-tick'),
      lotsHandle: deterministicHandle('bscx-d1-lots'),
      depositHandle: deterministicHandle('bscx-d1-dep'),
      claimed: false,
      claimedLots: 0,
      claimedRefundMicro: 0,
      timestamp: '22m ago',
    },
    {
      id: 'd-2',
      bidder: '0x52C1...88B9',
      label: 'Wintermute OTC',
      isCurrentUser: false,
      tick: 3, // $5.50
      lots: 20000,
      depositMicro: 20000 * 5_500_000,
      tickHandle: deterministicHandle('bscx-d2-tick'),
      lotsHandle: deterministicHandle('bscx-d2-lots'),
      depositHandle: deterministicHandle('bscx-d2-dep'),
      claimed: false,
      claimedLots: 0,
      claimedRefundMicro: 0,
      timestamp: '11m ago',
    },
    {
      id: 'd-3',
      bidder: '0x18F4...6D2A',
      label: 'Amber Treasury',
      isCurrentUser: false,
      tick: 2, // $5.00
      lots: 16000,
      depositMicro: 16000 * 5_000_000,
      tickHandle: deterministicHandle('bscx-d3-tick'),
      lotsHandle: deterministicHandle('bscx-d3-lots'),
      depositHandle: deterministicHandle('bscx-d3-dep'),
      claimed: false,
      claimedLots: 0,
      claimedRefundMicro: 0,
      timestamp: '4m ago',
    },
  ];

  return [
    {
      id: 0,
      name: 'Nova Protocol Genesis Launch',
      symbol: 'cNOVA',
      description:
        'Public sealed-bid token launch on BNB Chain. Bidders encrypt limit price and lot size with Zama FHE and settle in confidential cUSDC at a single uniform clearing price.',
      issuer: '0x8B20...F19D',
      saleToken: '0x4E19...82A0',
      paymentToken: '0xbD875FBC6048461f703691793049Da082CeF9e78',
      totalLots: 100000,
      maxLotsPerBid: 40000,
      minPriceMicro: 1_000_000,
      priceStepMicro: 250_000,
      numTicks: 8,
      biddingEndLabel: 'Closes in 6d 14h (early close enabled for demo)',
      allowlistEnabled: false,
      status: 0,
      bids: novaBids,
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
    },
    {
      id: 1,
      name: 'BSCX Treasury OTC Block #4',
      symbol: 'cBSCX',
      description:
        'Allowlisted institutional dark-pool block auction. Counterparties submit encrypted price and block size without telegraphing order flow to public liquidity pools.',
      issuer: '0x8B20...F19D',
      saleToken: '0x7C91...31B4',
      paymentToken: '0xbD875FBC6048461f703691793049Da082CeF9e78',
      totalLots: 50000,
      maxLotsPerBid: 25000,
      minPriceMicro: 4_000_000,
      priceStepMicro: 500_000,
      numTicks: 6,
      biddingEndLabel: 'Closes in 2d 08h (early close enabled for demo)',
      allowlistEnabled: true,
      status: 0,
      bids: bscxBids,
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
    },
  ];
}

export function runSimulatedClearing(auction: SimulatedAuction): SimulatedAuction {
  const tickDemand = new Array<number>(auction.numTicks).fill(0);
  for (const bid of auction.bids) {
    tickDemand[bid.tick] += bid.lots;
  }

  let clearingTick = 0;
  let found = false;
  let cum = 0;
  let demandAbove = 0;
  let demandAt = 0;

  for (let t = auction.numTicks - 1; t >= 0; t--) {
    const prevCum = cum;
    cum += tickDemand[t];
    if (cum >= auction.totalLots && !found) {
      clearingTick = t;
      demandAbove = prevCum;
      demandAt = tickDemand[t];
      found = true;
    }
  }

  const totalSold = Math.min(cum, auction.totalLots);
  const clearingPriceMicro = tickPriceMicro(auction, clearingTick);
  let fillBps = 0;
  let guaranteedSoldLots = 0;

  if (totalSold === 0) {
    fillBps = 0;
    guaranteedSoldLots = 0;
  } else if (found && demandAt > 0) {
    const remaining = auction.totalLots - demandAbove;
    fillBps = Math.min(10000, Math.floor((remaining * 10000) / demandAt));
    const upperAtTick = Math.floor((demandAt * fillBps) / 10000);
    const lowerAtTick = upperAtTick > auction.bids.length ? upperAtTick - auction.bids.length : 0;
    guaranteedSoldLots = demandAbove + lowerAtTick;
  } else {
    fillBps = 10000;
    guaranteedSoldLots = totalSold;
  }

  return {
    ...auction,
    status: 1,
    clearingTick,
    clearingPriceMicro,
    totalSold,
    clearingFillBps: fillBps,
    demandAbove: found ? demandAbove : 0,
    demandAt: found ? demandAt : 0,
    safeProceedsMicro: guaranteedSoldLots * clearingPriceMicro,
    unsoldLots: auction.totalLots - totalSold,
    kmsProofHex: deterministicHandle(`kms-proof-${auction.id}-${totalSold}-${clearingTick}`),
  };
}

export function claimSimulatedBid(auction: SimulatedAuction, bidId: string): SimulatedAuction {
  if (auction.status !== 2 || auction.clearingTick === null || auction.clearingPriceMicro === null) {
    return auction;
  }
  const cTick = auction.clearingTick;
  const cPrice = auction.clearingPriceMicro;
  const fillBps = auction.clearingFillBps;

  return {
    ...auction,
    bids: auction.bids.map((b) => {
      if (b.id !== bidId || b.claimed) return b;
      let allocated = 0;
      if (b.tick > cTick) {
        allocated = b.lots;
      } else if (b.tick === cTick) {
        allocated = Math.floor((b.lots * fillBps) / 10000);
      }
      const cost = allocated * cPrice;
      const refund = Math.max(0, b.depositMicro - cost);
      return {
        ...b,
        claimed: true,
        claimedLots: allocated,
        claimedRefundMicro: refund,
      };
    }),
  };
}
