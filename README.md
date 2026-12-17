# VeilBid

**Confidential Sealed-Bid Launchpad & Institutional Dark Pool on BNB Chain**, powered by **Zama Protocol (FHEVM)** and **ERC-7984** confidential tokens.

Built for the **BNB Privacy Hackathon (Zama Track)** / **Zama Developer Program Mainnet Season 6**.

**Demo video (2:58, 1080p, recorded live on BSC Testnet):** [`submission/VeilBid_Demo_2m58.mp4`](submission/VeilBid_Demo_2m58.mp4) · **Repo:** https://github.com/wallechj/veilbid

---

## 1. Why Confidentiality Is Essential (Use Case)

Public on-chain token launches, treasury sales, and institutional OTC block auctions break when bid prices and sizes are visible:

- **MEV & tick-jumping**: Bots inspect mempool limit orders and outbid whales by 1 tick right before close.
- **Commit-reveal collateral leakage**: Hash-based commit-reveal schemes still leak plaintext ERC-20 deposits and suffer from non-reveal griefing.
- **Post-auction demand leakage**: Publishing individual losing bids exposes institutional reserve prices and orderbook depth to competitors.

**VeilBid** solves all three on BNB Smart Chain using Fully Homomorphic Encryption (FHE):

1. **Single-transaction sealed bidding**: Bidders encrypt their price tick (`euint8`) and lot quantity (`euint64`) client-side via `@zama-fhe/react-sdk` and atomically escrow confidential `cUSDC` (ERC-7984) in one transaction — no reveal step, no plaintext collateral leak.
2. **Homomorphic O(T) uniform-price clearing**: After bidding closes, `VeilBidLaunchpad` sweeps encrypted discrete price-tick buckets from ceiling to floor homomorphically to compute a single uniform market-clearing price and marginal pro-rata fill ratio.
3. **Minimal aggregate disclosure**: Only **4 aggregate clearing handles** (`clearingTick`, `totalSold`, `demandAbove`, `demandAt`) are marked `FHE.makePubliclyDecryptable` and verified on-chain with `FHE.checkSignatures`. Individual bids and unfilled losing price buckets are **never decrypted**.
4. **Branchless confidential settlement**: Winners, pro-rata fills, and losers all execute the exact same `claim()` code path using `FHE.select` and ERC-7984 confidential transfers (allocating confidential sale tokens + refunding cUSDC price-improvement surplus or 100% refund for losers).
5. **Dual venue modes**: Supports both **Public Sealed-Bid Launchpads** and **Allowlisted Institutional OTC Dark Pools** (`allowlistEnabled = true`).

---

## 2. Confidentiality & ACL Design

| State Variable | Encryption Type | Who Can Decrypt (ACL) | Post-Clearing Exposure |
| --- | --- | --- | --- |
| Bidder limit price tick | `euint8` | Contract + Bidder only (`FHE.allow`) | Permanently encrypted |
| Bidder lot quantity & cUSDC escrow | `euint64` | Contract + Bidder only (`FHE.allow`) | Permanently encrypted |
| Per-tick demand buckets | `euint64` | Contract only (`FHE.allowThis`) | Losing buckets never decrypted |
| Clearing outputs (4 handles) | `euint8`, `euint64` × 3 | Public via Zama KMS threshold signatures | Verified on-chain via `FHE.checkSignatures` |
| Claimed allocation & refund | `euint64` | Contract + Bidder only (`FHE.allow`) | Hidden via branchless ERC-7984 transfers |

### Mainnet-Readiness Security Defenses

- **ERC-7984 zero-balance exploit immunity**: ERC-7984 `confidentialTransferFrom` silently transfers encrypted `0` on insufficient balance rather than reverting. `placeBid` homomorphically verifies `actualTransferred == encDeposit && actualTransferred > 0` before crediting any tick bucket.
- **Pre-multiplication adversarial clamping**: Ciphertext `rawTick` and `rawLots` are validated against `numTicks` and `maxLotsPerBid` via `FHE.select` before computing `lots * price`, eliminating `uint64` modular overflow vectors.
- **Uniform gas & storage profile**: Every `placeBid` and `cancelBid` updates all `numTicks` encrypted demand buckets regardless of the bidder's chosen tier.
- **Storage-derived KMS verification**: `finalizeClearing` reconstructs the 4 expected handles directly from contract storage before invoking `FHE.checkSignatures`.
- **100% solvency under pro-rata floor rounding**: `safeProceeds` reserves a strict per-bidder floor bound so every bidder claim is guaranteed solvent; `sweepRoundingDust` reconciles exact remaining micro-units once all claims finish.

---

## 3. Official BSC Testnet Integration (Chain ID `97`)

`VeilBidLaunchpad` inherits `ZamaMultiChainConfig` (`@fhevm/solidity ^0.14.9`), which automatically configures Zama's official BNB Smart Chain Testnet coprocessor:

- **Zama ACL**: `0x9Adac873Ae2f737AF011f0778305Cff0B220ac36`
- **FHE Coprocessor**: `0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08`
- **KMS Verifier**: `0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB`
- **Confidential Token Registry**: `0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43`
- **Official `cUSDCMock` (ERC-7984)**: `0xbD875FBC6048461f703691793049Da082CeF9e78`
- **Official `USDCMock` (ERC-20)**: `0xf468c93b4f9c5fc72698d0674b7c5c61ced124dc`

---

## 4. Quick Start

### Contracts & FHE Simulation Tests

```bash
npm install
npm run compile
npm test
```

All 6 FHEVM test suites verify:
1. Oversubscribed uniform-price clearing, pro-rata fills, price-improvement refunds, and strict cross-user ACL isolation.
2. Exact solvency & dust conservation under prime pro-rata floor rounding.
3. Undersubscribed auctions clearing at `minPrice` with full unsold supply recovery.
4. Pre-close bid cancellation and re-bidding without corrupting encrypted tick buckets.
5. Institutional dark-pool allowlist enforcement + adversarial zero-balance & out-of-range tick defenses.
6. Rejection of forged KMS decryption cleartexts (`FHE.checkSignatures`) and zero-bid auction expiry.

### Deploy to BSC Testnet

1. Configure Hardhat secret `DEPLOYER_PRIVATE_KEY` (funded with tBNB):
   ```bash
   npx hardhat vars set DEPLOYER_PRIVATE_KEY
   ```
2. Deploy `VeilBidLaunchpad`, sample ERC-7984 launch tokens (`cNOVA`, `cBSCX`), and seed two live venues connected to official `cUSDCMock`:
   ```bash
   npx hardhat run scripts/deploy-bsc-testnet.ts --network bscTestnet
   ```
3. Copy the deployed `launchpad` address from `deployments/chain-97.json` into `frontend/.env` as `VITE_LAUNCHPAD_ADDRESS`.

### Frontend Web App

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. The app includes both:
- **Interactive demo mode** (zero gas, exact mirror of `VeilBidLaunchpad.sol` for instant review)
- **BSC Testnet mode** (powered by `@zama-fhe/sdk` + `@zama-fhe/react-sdk` `bscTestnet` preset, `useEncrypt`, `useDecryptPublicValues`, `useShield`, and `useConfidentialSetOperator`)

---

## 5. Project Structure

```text
veilbid/
├── contracts/
│   ├── interfaces/IERC7984.sol            # Standard ERC-7984 confidential token interface
│   ├── tokens/ConfidentialLaunchToken.sol # ERC-7984 confidential token implementation
│   └── VeilBidLaunchpad.sol               # Core FHE sealed-bid launchpad & dark pool
├── test/VeilBidLaunchpad.ts               # 6 end-to-end FHEVM & security test suites
├── scripts/deploy-bsc-testnet.ts          # One-command BSC Testnet deploy & seed script
├── ignition/modules/VeilBid.ts            # Hardhat Ignition deployment module
├── frontend/                              # Vite + React + Wagmi + @zama-fhe/react-sdk UI
└── submission/                            # X launch thread & 3-minute video pitch script
```
