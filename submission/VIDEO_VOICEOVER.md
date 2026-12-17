# VeilBid — Demo Video Voiceover & Shot Timeline

**File:** `VeilBid_Demo_2m52.mp4` · 1920×1080 · 30 fps · H.264 + AAC · **2:52** (under the 3:00 HackQuest limit)

**Narration:** en-US neural voice (Andrew), background music bed, burned-in captions with chapter eyebrows, spotlight highlights and callouts.

**Captions:** `VeilBid_Demo.srt` (upload alongside the video if the platform supports separate captions).

## Chapters

- **0:00 – 0:28** · The Problem — why public chains break sealed-bid launches (title card + 3 leak cards)
- **0:29 – 1:04** · Live demo — single-tx encrypted bidding, uniform 8-bucket FHE updates & EIP-712 ACL isolation
- **1:05 – 1:55** · Live demo — O(T) homomorphic clearing, KMS proof via FHE.checkSignatures, ladder results & branchless claim
- **1:56 – 2:31** · cUSDC vault (useShield), institutional dark pool, ACL disclosure matrix & mainnet safeguards
- **2:31 – 2:50** · Wrap-up — ZamaMultiChainConfig mainnet path, 6/6 tests, links & thank you

## Timestamped voiceover

### 0:00 — The Problem — why public chains break sealed-bid launches (title card + 3 leak cards)

- `0:00` Hi judges — this is VeilBid: a confidential sealed-bid token launchpad & institutional dark pool on BNB Smart Chain, powered by Zama FHEVM and ERC-7984.
- `0:12` On public chains, token launches break.
- `0:14` Limit prices sit in the mempool, for MEV bots to snipe by one tick.
- `0:18` Commit-reveal still leaks deposit amounts on-chain, and invites selective non-reveal griefing.
- `0:24` And revealing losing bids exposes institutional demand curves to every competitor.

### 0:29 — Live demo — single-tx encrypted bidding, uniform 8-bucket FHE updates & EIP-712 ACL isolation

- `0:29` With VeilBid, bidders simply pick a price tier and a lot size.
- `0:33` Both are encrypted in the browser as 8-bit and 64-bit ciphertexts, and confidential cUSDC escrow is locked atomically in one transaction — no reveal phase, no deposit leak.
- `0:43` Every bid updates all 8 encrypted price buckets with uniform homomorphic work — so gas never reveals which tier you chose.
- `0:50` Here's the public chain view: every order is just an opaque ciphertext handle.
- `0:54` Now I switch to my authorized, EIP-712 decrypted view.
- `0:58` Only my own bid decrypts — Tick 4, $2.00, 15,000 cNOVA. Every competitor stays encrypted.

### 1:05 — Live demo — O(T) homomorphic clearing, KMS proof via FHE.checkSignatures, ladder results & branchless claim

- `1:05` computeClearing runs an O(T) downward homomorphic sweep over encrypted demand buckets, and marks only 4 aggregate handles as publicly decryptable.
- `1:15` finalizeClearing verifies the Zama KMS threshold signatures on-chain via FHE.checkSignatures.
- `1:22` The ladder now locks a uniform clearing price of $1.75 cUSDC.
- `1:26` Every tier above fills 100%, and the clearing tier fills pro-rata at 83.33%.
- `1:32` Every losing bucket below stays encrypted forever.
- `1:35` Now — the branchless claim.
- `1:37` Winners, pro-rata bidders and losers all execute the exact same path, using FHE.select.
- `1:43` I receive 15,000 cNOVA, plus an automatic $3,750 price-improvement refund.
- `1:49` After the issuer sweeps the exact rounding dust, the public view shows the same thing for everyone: Claimed (amount hidden).

### 1:56 — cUSDC vault (useShield), institutional dark pool, ACL disclosure matrix & mainnet safeguards

- `1:56` VeilBid plugs directly into Zama's official BSC Testnet USDCMock & cUSDCMock contracts, via useShield and confidential operator approvals.
- `2:06` Institutional dark pools are allowlisted out of the box.
- `2:09` And every ciphertext has explicit ACL scoping — as this disclosure matrix shows.
- `2:14` Under the hood, the contracts are mainnet-hardened.
- `2:17` We homomorphically verify actualTransferred == deposit to block zero-balance free bids, and clamp adversarial ciphertexts before multiplication to prevent 64-bit overflow.
- `2:27` And exact rounding-dust sweeping guarantees 100% solvency.

### 2:31 — Wrap-up — ZamaMultiChainConfig mainnet path, 6/6 tests, links & thank you

- `2:31` Because VeilBidLaunchpad inherits ZamaMultiChainConfig, moving from BSC Testnet to BNB Chain Mainnet is a single config change.
- `2:40` 6 of 6 FHEVM test suites pass, with zero build errors.
- `2:44` Try the live app and explore the full open-source code — links are in our HackQuest submission.
- `2:49` Thank you!

