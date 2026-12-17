# VeilBid — Demo Video Voiceover & Shot Timeline

**File:** `VeilBid_Demo_2m58.mp4` · 1920×1080 · 30 fps · H.264 + AAC · **2:58** (under the 3:00 HackQuest limit)

**Recorded on:** live BSC Testnet (chain 97) — every step in the demo is a real on-chain transaction: cUSDCMock shield, sealed bid placement, EIP-712 user decryption, `computeClearing`, KMS public decryption + `finalizeClearing`, branchless `claim`, issuer `claimProceeds` and `sweepRoundingDust`.

**Narration:** en-US neural voice (Andrew), background music bed, burned-in captions with chapter eyebrows, spotlight highlights and callouts.

**Captions:** `VeilBid_Demo.srt` (upload alongside the video if the platform supports separate captions).

## Chapters

- **0:00 – 0:28** · The Problem — why public chains break sealed-bid launches (title card + 3 leak cards)
- **0:28 – 1:04** · Live BSC Testnet demo — real wallet, single-tx encrypted bidding, uniform 8-bucket FHE updates & EIP-712 ACL isolation
- **1:05 – 1:59** · Live BSC Testnet demo — real O(T) homomorphic clearing, KMS proof via FHE.checkSignatures, ladder results, branchless claim & dust sweep
- **2:00 – 2:37** · cUSDC vault (useShield), institutional dark pool, ACL disclosure matrix & mainnet safeguards
- **2:38 – 2:56** · Wrap-up — ZamaMultiChainConfig mainnet path, 6/6 tests, links & thank you

## Timestamped voiceover

### 0:00 — The Problem — why public chains break sealed-bid launches (title card + 3 leak cards)

- `0:00` Hi judges — this is VeilBid: a confidential sealed-bid token launchpad & institutional dark pool on BNB Smart Chain, powered by Zama FHEVM and ERC-7984.
- `0:12` On public chains, token launches break.
- `0:14` Limit prices sit in the mempool, for MEV bots to snipe by one tick.
- `0:18` Commit-reveal still leaks deposit amounts on-chain, and invites selective non-reveal griefing.
- `0:23` And revealing losing bids exposes institutional demand curves to every competitor.

### 0:28 — Live BSC Testnet demo — real wallet, single-tx encrypted bidding, uniform 8-bucket FHE updates & EIP-712 ACL isolation

- `0:28` With VeilBid, bidders simply pick a price tier and a lot size.
- `0:32` Both are encrypted in the browser as 8-bit and 64-bit ciphertexts, and confidential cUSDC escrow is locked atomically in one transaction — no reveal phase, no deposit leak.
- `0:43` Every bid updates all 8 encrypted price buckets with uniform homomorphic work — so gas never reveals which tier you chose.
- `0:50` Here's the public BscScan view: every order is just an opaque ciphertext handle.
- `0:54` Now I switch to my authorized, EIP-712 decrypted view.
- `0:58` Only my own bid decrypts — Tick 4, $2.00, 15,000 cNOVA. Every competitor stays encrypted.

### 1:05 — Live BSC Testnet demo — real O(T) homomorphic clearing, KMS proof via FHE.checkSignatures, ladder results, branchless claim & dust sweep

- `1:05` `computeClearing` runs an O(T) downward homomorphic sweep over encrypted demand buckets, and marks only 4 aggregate handles as publicly decryptable.
- `1:14` `finalizeClearing` fetches the Zama KMS threshold decryption proof for those 4 handles, and verifies the signatures on-chain via `FHE.checkSignatures`.
- `1:24` The ladder now locks a uniform clearing price of $1.75 cUSDC.
- `1:28` Every tier above fills 100%, and the clearing tier fills pro-rata at 83.33%.
- `1:34` Every losing bucket below stays encrypted forever.
- `1:37` Now — the branchless claim.
- `1:39` Winners, pro-rata bidders and losers all execute the exact same path, using `FHE.select`.
- `1:45` I receive 15,000 cNOVA, plus an automatic $3,750 price-improvement refund.
- `1:52` After the issuer sweeps the exact rounding dust, the public view shows the same thing for everyone: Claimed (amount hidden).

### 2:00 — cUSDC vault (useShield), institutional dark pool, ACL disclosure matrix & mainnet safeguards

- `2:02` VeilBid plugs directly into Zama's official BSC Testnet USDCMock & cUSDCMock contracts, via `useShield` and confidential operator approvals.
- `2:13` Institutional dark pools are allowlisted out of the box.
- `2:16` And every ciphertext has explicit ACL scoping — as this disclosure matrix shows.
- `2:21` Under the hood, the contracts are mainnet-hardened.
- `2:24` We homomorphically verify actualTransferred == deposit to block zero-balance free bids, and clamp adversarial ciphertexts before multiplication to prevent 64-bit overflow.
- `2:34` And exact rounding-dust sweeping guarantees 100% solvency.

### 2:38 — Wrap-up — ZamaMultiChainConfig mainnet path, 6/6 tests, links & thank you

- `2:38` Because `VeilBidLaunchpad` inherits ZamaMultiChainConfig, moving from BSC Testnet to BNB Chain Mainnet is a single config change.
- `2:46` 6 of 6 FHEVM test suites pass, with zero build errors.
- `2:51` Try the live app and explore the full open-source code — links are in our HackQuest submission.
- `2:56` Thank you!
