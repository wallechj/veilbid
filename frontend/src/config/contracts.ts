import type { Address } from 'viem';

export const BSC_TESTNET_CHAIN_ID = 97;

// Official Zama Protocol contracts on BNB Smart Chain Testnet (Chain ID 97)
export const ZAMA_BSC_TESTNET = {
  acl: '0x9Adac873Ae2f737AF011f0778305Cff0B220ac36' as Address,
  coprocessor: '0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08' as Address,
  kmsVerifier: '0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB' as Address,
  confidentialTokenRegistry: '0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43' as Address,
  cUsdcMock: '0xbD875FBC6048461f703691793049Da082CeF9e78' as Address,
  usdcMock: '0xf468c93b4f9c5fc72698d0674b7c5c61ced124dc' as Address,
  explorerBase: 'https://testnet.bscscan.com',
} as const;

export const LAUNCHPAD_ADDRESS = (import.meta.env.VITE_LAUNCHPAD_ADDRESS ||
  '0x0000000000000000000000000000000000000000') as Address;

export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000' as Address;

export const VEILBID_ABI = [
  {
    type: 'function',
    name: 'getAuctionCount',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'getAuction',
    stateMutability: 'view',
    inputs: [{ name: 'auctionId', type: 'uint256' }],
    outputs: [
      {
        name: '',
        type: 'tuple',
        components: [
          { name: 'auctionId', type: 'uint256' },
          { name: 'issuer', type: 'address' },
          { name: 'saleToken', type: 'address' },
          { name: 'paymentToken', type: 'address' },
          { name: 'name', type: 'string' },
          { name: 'symbol', type: 'string' },
          { name: 'metadataURI', type: 'string' },
          { name: 'totalLots', type: 'uint64' },
          { name: 'lotSize', type: 'uint64' },
          { name: 'maxLotsPerBid', type: 'uint64' },
          { name: 'minPrice', type: 'uint64' },
          { name: 'priceStep', type: 'uint64' },
          { name: 'numTicks', type: 'uint8' },
          { name: 'biddingStart', type: 'uint64' },
          { name: 'biddingEnd', type: 'uint64' },
          { name: 'allowlistEnabled', type: 'bool' },
          { name: 'earlyCloseAllowed', type: 'bool' },
          { name: 'status', type: 'uint8' },
          { name: 'activeBidCount', type: 'uint32' },
          { name: 'claimedCount', type: 'uint32' },
          { name: 'proceedsClaimed', type: 'bool' },
          { name: 'dustSwept', type: 'bool' },
          { name: 'clearingTick', type: 'uint8' },
          { name: 'clearingPrice', type: 'uint64' },
          { name: 'totalSold', type: 'uint64' },
          { name: 'clearingFillBps', type: 'uint64' },
          { name: 'safeProceeds', type: 'uint64' },
          { name: 'unsoldLots', type: 'uint64' },
        ],
      },
    ],
  },
  {
    type: 'function',
    name: 'getClearingHandles',
    stateMutability: 'view',
    inputs: [{ name: 'auctionId', type: 'uint256' }],
    outputs: [{ name: 'handles', type: 'bytes32[4]' }],
  },
  {
    type: 'function',
    name: 'getUserBid',
    stateMutability: 'view',
    inputs: [
      { name: 'auctionId', type: 'uint256' },
      { name: 'bidder', type: 'address' },
    ],
    outputs: [
      { name: 'active', type: 'bool' },
      { name: 'claimed', type: 'bool' },
      { name: 'tick', type: 'bytes32' },
      { name: 'lots', type: 'bytes32' },
      { name: 'deposit', type: 'bytes32' },
      { name: 'claimedLots', type: 'bytes32' },
      { name: 'claimedRefund', type: 'bytes32' },
    ],
  },
  {
    type: 'function',
    name: 'isAllowlisted',
    stateMutability: 'view',
    inputs: [
      { name: 'auctionId', type: 'uint256' },
      { name: 'account', type: 'address' },
    ],
    outputs: [{ name: '', type: 'bool' }],
  },
  {
    type: 'function',
    name: 'createAuction',
    stateMutability: 'nonpayable',
    inputs: [
      {
        name: 'params',
        type: 'tuple',
        components: [
          { name: 'saleToken', type: 'address' },
          { name: 'paymentToken', type: 'address' },
          { name: 'name', type: 'string' },
          { name: 'symbol', type: 'string' },
          { name: 'metadataURI', type: 'string' },
          { name: 'totalLots', type: 'uint64' },
          { name: 'lotSize', type: 'uint64' },
          { name: 'maxLotsPerBid', type: 'uint64' },
          { name: 'minPrice', type: 'uint64' },
          { name: 'priceStep', type: 'uint64' },
          { name: 'numTicks', type: 'uint8' },
          { name: 'biddingDuration', type: 'uint64' },
          { name: 'allowlistEnabled', type: 'bool' },
          { name: 'earlyCloseAllowed', type: 'bool' },
        ],
      },
    ],
    outputs: [{ name: 'auctionId', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'setAllowlist',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'auctionId', type: 'uint256' },
      { name: 'accounts', type: 'address[]' },
      { name: 'allowed', type: 'bool' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'placeBid',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'auctionId', type: 'uint256' },
      { name: 'encryptedTick', type: 'bytes32' },
      { name: 'encryptedLots', type: 'bytes32' },
      { name: 'inputProof', type: 'bytes' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'cancelBid',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'auctionId', type: 'uint256' }],
    outputs: [],
  },
  {
    type: 'function',
    name: 'computeClearing',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'auctionId', type: 'uint256' }],
    outputs: [],
  },
  {
    type: 'function',
    name: 'finalizeClearing',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'auctionId', type: 'uint256' },
      { name: 'abiEncodedCleartexts', type: 'bytes' },
      { name: 'decryptionProof', type: 'bytes' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'claim',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'auctionId', type: 'uint256' }],
    outputs: [],
  },
  {
    type: 'function',
    name: 'claimProceeds',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'auctionId', type: 'uint256' }],
    outputs: [],
  },
  {
    type: 'function',
    name: 'sweepRoundingDust',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'auctionId', type: 'uint256' }],
    outputs: [],
  },
] as const;

export const ERC20_MOCK_ABI = [
  {
    type: 'function',
    name: 'balanceOf',
    stateMutability: 'view',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'decimals',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint8' }],
  },
  {
    type: 'function',
    name: 'approve',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'spender', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'bool' }],
  },
] as const;
