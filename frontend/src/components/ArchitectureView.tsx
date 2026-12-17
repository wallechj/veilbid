import { ZAMA_BSC_TESTNET } from '../config/contracts';

const ACL_MATRIX = [
  {
    field: 'Bid limit price tick (euint8)',
    encrypted: 'Always encrypted on-chain',
    canDecrypt: 'Bidder only (EIP-712 user permit)',
    publicExposure: 'Never decrypted, even after auction ends',
  },
  {
    field: 'Bid quantity & cUSDC escrow (euint64)',
    encrypted: 'Always encrypted on-chain',
    canDecrypt: 'Bidder only (EIP-712 user permit)',
    publicExposure: 'Never decrypted; zero-balance checks stay silent',
  },
  {
    field: 'Per-tick orderbook demand buckets',
    encrypted: 'Accumulated uniformly across all ticks',
    canDecrypt: 'Contract coprocessor only (FHE.allowThis)',
    publicExposure: 'Losing tick buckets remain permanently encrypted',
  },
  {
    field: 'Uniform clearing tick & fill ratio',
    encrypted: 'Encrypted during bidding & sweep',
    canDecrypt: 'Public KMS threshold decryption after close',
    publicExposure: 'Only 4 aggregate metrics verified via FHE.checkSignatures',
  },
  {
    field: 'Claimed token allocation & refund',
    encrypted: 'Branchless ERC-7984 transfers',
    canDecrypt: 'Bidder only (EIP-712 user permit)',
    publicExposure: 'Winners and losers execute identical claim() path',
  },
];

export function ArchitectureView() {
  return (
    <main className="mx-auto max-w-[1160px] px-4 py-6 sm:px-6">
      <div className="mb-6 border-b border-white/10 pb-5">
        <h1 className="font-display text-3xl font-bold text-[#f4f5f7]">Confidentiality & FHE clearing design</h1>
        <p className="type-body mt-1.5 max-w-[65ch] text-[#9ca3af]">
          Why public chains break token launches and institutional OTC block sales, and how VeilBid enforces end-to-end
          cryptographic privacy on BNB Chain.
        </p>
      </div>

      {/* Why confidentiality is essential */}
      <section className="surface-panel rounded-lg p-6">
        <h2 className="type-heading font-semibold text-[#f4f5f7]">Why public blockchains fail sealed-bid clearing</h2>
        <div className="mt-4 grid grid-cols-1 gap-6 border-t border-white/10 pt-4 md:grid-cols-3">
          <div>
            <h3 className="type-body font-semibold text-[#f0b90b]">MEV sniping & tick jumping</h3>
            <p className="type-sm mt-1.5 text-[#9ca3af]">
              Public limit orders expose whale reserve prices in the mempool, letting bots outbid by one tick right
              before close. VeilBid encrypts price ticks and lot sizes before transactions leave the browser.
            </p>
          </div>
          <div>
            <h3 className="type-body font-semibold text-[#f0b90b]">Commit-reveal collateral leakage</h3>
            <p className="type-sm mt-1.5 text-[#9ca3af]">
              Hash-based commit-reveal still exposes ERC-20 deposits in plaintext and suffers from selective non-reveal
              griefing. VeilBid locks ERC-7984 cUSDC atomically in one transaction with no reveal phase.
            </p>
          </div>
          <div>
            <h3 className="type-body font-semibold text-[#f0b90b]">Post-auction strategy leakage</h3>
            <p className="type-sm mt-1.5 text-[#9ca3af]">
              Revealing losing bids leaks institutional demand curves to competitors. VeilBid clears homomorphically in
              O(T) across encrypted buckets and never decrypts individual orders or unfilled price tiers.
            </p>
          </div>
        </div>
      </section>

      {/* ACL Matrix */}
      <section className="surface-panel mt-6 rounded-lg p-6">
        <h2 className="type-heading font-semibold text-[#f4f5f7]">Access control list (ACL) & disclosure matrix</h2>
        <p className="type-sm mt-1 text-[#9ca3af]">
          Every ciphertext handle in VeilBidLaunchpad.sol has explicit FHE.allow / FHE.allowThis scoping.
        </p>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="type-sm border-b border-white/10 text-[#9ca3af]">
                <th className="py-2.5 pr-4 font-medium">State variable</th>
                <th className="py-2.5 pr-4 font-medium">On-chain state</th>
                <th className="py-2.5 pr-4 font-medium">Authorized reader</th>
                <th className="py-2.5 font-medium">Post-clearing disclosure</th>
              </tr>
            </thead>
            <tbody className="type-sm divide-y divide-white/8">
              {ACL_MATRIX.map((row) => (
                <tr key={row.field}>
                  <td className="py-3 pr-4 font-medium text-[#f4f5f7]">{row.field}</td>
                  <td className="py-3 pr-4 text-[#9ca3af]">{row.encrypted}</td>
                  <td className="py-3 pr-4 text-[#f0b90b]">{row.canDecrypt}</td>
                  <td className="py-3 text-[#10b981]">{row.publicExposure}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Security guarantees */}
      <section className="surface-panel mt-6 rounded-lg p-6">
        <h2 className="type-heading font-semibold text-[#f4f5f7]">Mainnet readiness & cryptographic safeguards</h2>
        <div className="mt-4 grid grid-cols-1 gap-5 border-t border-white/10 pt-4 md:grid-cols-2">
          <div>
            <h3 className="type-body font-semibold text-[#f4f5f7]">ERC-7984 zero-balance exploit defense</h3>
            <p className="type-sm mt-1 text-[#9ca3af]">
              Because ERC-7984 transfers silently return encrypted zero on insufficient balance, placeBid homomorphically
              verifies actualTransferred == encDeposit and actualTransferred &gt; 0 before crediting any demand bucket.
            </p>
          </div>
          <div>
            <h3 className="type-body font-semibold text-[#f4f5f7]">Pre-multiplication adversarial clamping</h3>
            <p className="type-sm mt-1 text-[#9ca3af]">
              Ciphertext ticks and quantities are validated against numTicks and maxLotsPerBid before computing
              lots * price, making uint64 modular wrap-around attacks mathematically impossible.
            </p>
          </div>
          <div>
            <h3 className="type-body font-semibold text-[#f4f5f7]">Storage-derived KMS signature verification</h3>
            <p className="type-sm mt-1 text-[#9ca3af]">
              finalizeClearing reconstructs the 4 expected ciphertext handles directly from contract storage and runs
              FHE.checkSignatures, preventing forged handles or tampered cleartexts.
            </p>
          </div>
          <div>
            <h3 className="type-body font-semibold text-[#f4f5f7]">Exact pro-rata rounding dust conservation</h3>
            <p className="type-sm mt-1 text-[#9ca3af]">
              Issuer immediate proceeds subtract a strict per-bidder floor bound so every bidder claim is 100% solvent;
              sweepRoundingDust reconciles the exact remaining micro-units once all claims complete.
            </p>
          </div>
        </div>

        <div className="type-sm tabular mt-5 border-t border-white/8 pt-4 text-[#9ca3af]">
          Target network: BNB Smart Chain Testnet (Chain ID 97) · Zama Coprocessor:{' '}
          {ZAMA_BSC_TESTNET.coprocessor} · KMS Verifier: {ZAMA_BSC_TESTNET.kmsVerifier}
        </div>
      </section>
    </main>
  );
}
