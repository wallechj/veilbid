# VeilBid — 3-Minute Video Pitch Script & Shot List

**Target length:** 2:45 – 2:55 (strictly under the 3:00 HackQuest limit).
**Tools:** Screen recorder (Loom / OBS / QuickTime) at 1920×1080, clean browser window showing VeilBid (`http://localhost:5173` or your deployed Vercel URL).

---

## 0:00 – 0:25 | The Problem (Why Public Chains Break)
**Visual:** Open directly on the VeilBid Auction Workspace (`Nova Protocol Genesis Launch`).
**Voiceover:**
> "Hi judges, I'm introducing **VeilBid** — a confidential sealed-bid token launchpad and institutional dark pool built on BNB Smart Chain with Zama FHEVM and ERC-7984.
>
> On public blockchains, token launches and institutional OTC block sales break immediately: limit prices sit in the mempool for MEV bots to snipe by one tick, commit-reveal schemes still leak ERC-20 deposit amounts on-chain, and publishing losing bids exposes institutional demand curves to competitors."

## 0:25 – 1:10 | Live Demo: Single-Tx Encrypted Bidding & ACL Isolation
**Visual:**
1. Click **Tick 4 ($2.00 cUSDC)** on the Encrypted Price-Tick Ladder.
2. Enter `15000` lots (`$30,000 cUSDC` encrypted escrow) and click **Encrypt & submit sealed bid**.
3. Scroll down to the **Order book confidentiality inspector** — stay on **Public chain view** (showing every bid as `enc(0x...)` ciphertext handles).
4. Toggle to **My EIP-712 decrypted view** — ONLY your row decrypts to `Tick 4 ($2.00) / 15,000 cNOVA`, while all 4 competing institutional bids stay encrypted!

**Voiceover:**
> "With VeilBid, bidders pick a price tier and lot size, encrypt both as `euint8` and `euint64` in the browser with the Zama React SDK, and atomically lock ERC-7984 `cUSDC` in a single transaction — no reveal phase needed.
>
> Every bid updates all 8 encrypted price-tick buckets with uniform FHE work so gas never leaks which tier you picked. Looking at the public chain view, every bid is an opaque ciphertext handle. Switching to my EIP-712 authorized view decrypts only my own bid — never anyone else's."

## 1:10 – 2:00 | Live Demo: Homomorphic Clearing, KMS Proof & Branchless Claim
**Visual:**
1. Click **1. Compute clearing** on the Settlement lifecycle panel.
2. Point out the KMS proof banner (4 aggregate handles only).
3. Click **2. Finalize clearing** — the uniform clearing price locks on the ladder (`Tick 3`, `$1.75 cUSDC`, pro-rata fill at clearing tick, while ticks below clearing stay permanently encrypted!).
4. Click **3. Claim settlement** — highlight your decrypted allocation (`15,000 cNOVA`) AND automatic `$3,750 cUSDC` price-improvement refund!
5. Flip back to **Public chain view** — point out that every participant shows `Claimed (amount hidden)`.

**Voiceover:**
> "Once bidding closes, `computeClearing` runs an O(T) downward homomorphic sweep across the encrypted demand buckets and marks only 4 aggregate clearing handles publicly decryptable.
>
> Calling `finalizeClearing` verifies the Zama KMS threshold signatures on-chain via `FHE.checkSignatures`. Notice the price ladder: every tier above the uniform clearing price fills 100%, the clearing tier fills pro-rata, and every losing bucket below clearing remains encrypted forever.
>
> Finally, every participant calls the exact same branchless `claim()` function using `FHE.select`. Winners receive confidential tokens plus their price-improvement cUSDC refund, while losers get a 100% cUSDC refund — and public observers cannot even tell who won or lost."

## 2:00 – 2:35 | cUSDC Vault, Institutional Dark Pool & Security Architecture
**Visual:**
1. Click **cUSDC vault** tab — show direct integration with BSC Testnet official `USDCMock` & `cUSDCMock` (`0xbD87...9e78`) using `useShield` and `useConfidentialSetOperator`.
2. Click **FHE architecture** tab — highlight the ACL Disclosure Matrix and the 4 Mainnet-Readiness safeguards.

**Voiceover:**
> "VeilBid integrates directly with Zama's official BSC Testnet `USDCMock` and `cUSDCMock` via `useShield`, and supports allowlisted institutional OTC dark pools out of the box.
>
> Under the hood, our contracts are mainnet-hardened: we verify ERC-7984 `actualTransferred == encDeposit` homomorphically to block zero-balance free-bid exploits, clamp adversarial ciphertexts before multiplication to prevent `uint64` overflows, and guarantee 100% solvency with exact rounding-dust sweeping across all 6 FHEVM test suites."

## 2:35 – 2:55 | Wrap-Up & Mainnet Path
**Visual:** Return to the main workspace or show terminal with `6 passing` FHEVM test output.
**Voiceover:**
> "Because `VeilBidLaunchpad` inherits `ZamaMultiChainConfig`, deploying from BSC Testnet to BNB Chain Mainnet is a single config change. Thank you for watching — try the live app and full open-source codebase linked in our HackQuest submission!"
