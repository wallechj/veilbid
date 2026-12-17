# VeilBid — X (Twitter) Submission Thread

> Tip: Post as a 4-tweet thread on X, attach a 45–60s screen recording of VeilBid clearing an encrypted auction on Tweet 1, and copy the Tweet 1 URL into your HackQuest submission form.

---

## English Version (Recommended for Global Judges)

### Tweet 1 (Hook + Product Demo Video / Screenshot)
Public on-chain token launches & OTC block sales are broken.

Every bid in the mempool is a free lunch for MEV snipers, and even commit-reveal leaks deposit sizes.

Meet **VeilBid** — a Confidential Sealed-Bid Launchpad & Institutional Dark Pool on @BNBCHAIN, built with @zama FHEVM & ERC-7984 cUSDC. 🧵👇

#ZamaDeveloperProgram #BNBPrivacyHackathon

### Tweet 2 (How FHE Clearing Works — Without Leaking Losing Bids)
How VeilBid keeps every order confidential end-to-end:

1️⃣ Bidders encrypt limit price (`euint8`) + quantity (`euint64`) in-browser via `@zama-fhe/react-sdk` and escrow ERC-7984 `cUSDC` in ONE atomic tx.
2️⃣ Every bid updates all price-tick buckets uniformly — zero gas or storage side channels.
3️⃣ After close, our O(T) homomorphic sweep computes the uniform clearing price on-chain.

Only 4 aggregate clearing metrics are threshold-decrypted via Zama KMS (`FHE.checkSignatures`). Losing bids & individual sizes are NEVER revealed.

### Tweet 3 (Security & Institutional Dark Pool Mode)
Built for Mainnet Readiness on BSC:

✅ Dual venues: Public Launchpad + Allowlisted Institutional OTC Dark Pool
✅ Branchless `claim()` via `FHE.select` — winners, pro-rata fills & losers follow identical execution paths
✅ Homomorphic ERC-7984 zero-balance exploit defense (`actualTransferred == encDeposit`)
✅ 100% solvency & exact rounding-dust conservation verified in FHEVM tests

### Tweet 4 (Try Live Demo + Repo)
Try VeilBid right now (both live BSC Testnet with official `cUSDCMock` & instant Interactive FHE Demo):

🌐 Live App: <YOUR_VERCEL_URL>
💻 GitHub: <YOUR_GITHUB_URL>
🎥 3-Min Pitch: <YOUR_VIDEO_URL>

Built for @zama Developer Program Season 6 x @BNBCHAIN Privacy Hackathon.

---

## 中文补充宣发版（可选发中文社区 / 引用转发）

在公开链上做打新和机构大宗 OTC，明文报价等于给科学家送钱，连 Commit-Reveal 也会暴露押金规模。

我们基于 @zama 全同态加密（FHEVM）和 ERC-7984 `cUSDC`，在 @BNBCHAIN 上打造了 **VeilBid**：全保密密封竞价发射台与机构暗池撮合协议。

- 单笔交易原子提交密文报价 + 密文锁仓，无 Reveal 恶意弃单风险
- 截标后 O(T) 密文统一清算价算法，仅通过 Zama KMS 链上验签公开 4 个聚合清算指标，落选出价与个人仓位永不解密
- 无分支 `claim()` 结算，赢家与落选者链上执行路径完全一致

欢迎体验 Demo 并围观开源代码！ #ZamaDeveloperProgram #BNBPrivacyHackathon
