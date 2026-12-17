import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';
import { encodeAbiParameters } from 'viem';

const LOT_SIZE = 1_000_000n; // 1.000000 launch token (6 decimals)
const ONE_USDC = 1_000_000n; // 1.000000 cUSDC (6 decimals)
const FAR_FUTURE = 4_000_000_000; // uint48 operator expiry

void describe('VeilBidLaunchpad', async function () {
  const connection = await network.create();
  const { fhevm, viem } = connection;
  const publicClient = await viem.getPublicClient();
  const [issuer, alice, bob, carol, dave, eve, attacker] = await viem.getWalletClients();

  async function deployFixture() {
    const cUsdc = await viem.deployContract('ConfidentialLaunchToken', [
      'Confidential USD Coin',
      'cUSDC',
      6,
      issuer.account.address,
    ]);
    const launchToken = await viem.deployContract('ConfidentialLaunchToken', [
      'Nova Protocol',
      'cNOVA',
      6,
      issuer.account.address,
    ]);
    const launchpad = await viem.deployContract('VeilBidLaunchpad');

    // Mint 1,000,000 cNOVA to issuer and approve launchpad as ERC-7984 operator
    await launchToken.write.mint([issuer.account.address, 1_000_000n * LOT_SIZE], {
      account: issuer.account,
    });
    await launchToken.write.setOperator([launchpad.address, FAR_FUTURE], {
      account: issuer.account,
    });

    // Fund bidders with 1,000 cUSDC each (except attacker who keeps 0)
    for (const wallet of [alice, bob, carol, dave, eve]) {
      await cUsdc.write.mint([wallet.account.address, 1_000n * ONE_USDC], {
        account: issuer.account,
      });
      await cUsdc.write.setOperator([launchpad.address, FAR_FUTURE], {
        account: wallet.account,
      });
    }
    await cUsdc.write.setOperator([launchpad.address, FAR_FUTURE], {
      account: attacker.account,
    });

    return { cUsdc, launchToken, launchpad };
  }

  async function submitEncryptedBid(
    launchpad: Awaited<ReturnType<typeof deployFixture>>['launchpad'],
    auctionId: bigint,
    bidder: typeof alice,
    tick: number,
    lots: bigint,
  ) {
    const encrypted = await fhevm.client.encryptValues({
      values: [
        { type: 'euint8', value: tick },
        { type: 'euint64', value: lots },
      ],
      contractAddress: launchpad.address,
      userAddress: bidder.account.address,
    });

    await launchpad.write.placeBid(
      [auctionId, encrypted.encryptedValues[0], encrypted.encryptedValues[1], encrypted.inputProof],
      { account: bidder.account },
    );
  }

  async function clearAndFinalize(
    launchpad: Awaited<ReturnType<typeof deployFixture>>['launchpad'],
    auctionId: bigint,
    caller: typeof issuer,
  ) {
    await launchpad.write.computeClearing([auctionId], { account: caller.account });
    const handles = await launchpad.read.getClearingHandles([auctionId]);
    const result = await fhevm.client.decryptPublicValuesWithSignatures({
      encryptedValues: [...handles],
    });
    await launchpad.write.finalizeClearing(
      [auctionId, result.checkSignaturesArgs.abiEncodedCleartexts, result.checkSignaturesArgs.decryptionProof],
      { account: caller.account },
    );
    return result.clearValues;
  }

  async function decryptBalance(
    token: Awaited<ReturnType<typeof deployFixture>>['cUsdc'],
    holder: typeof alice,
  ): Promise<bigint> {
    const handle = await token.read.confidentialBalanceOf([holder.account.address]);
    return fhevm.helpers.decryptUint64({
      euint64: handle,
      contractAddress: token.address,
      userAddress: holder.account.address,
    });
  }

  void it('executes oversubscribed uniform-price clearing, pro-rata fill, price-improvement refunds, and ACL privacy', async function () {
    const { cUsdc, launchToken, launchpad } = await deployFixture();

    // 100 lots, ticks 0..5 => $1.00, $1.25, $1.50, $1.75, $2.00, $2.25
    await launchpad.write.createAuction(
      [
        {
          saleToken: launchToken.address,
          paymentToken: cUsdc.address,
          name: 'Nova Protocol Genesis Launch',
          symbol: 'cNOVA',
          metadataURI: 'ipfs://veilbid-nova-genesis',
          totalLots: 100n,
          lotSize: LOT_SIZE,
          maxLotsPerBid: 60n,
          minPrice: 1_000_000n,
          priceStep: 250_000n,
          numTicks: 6,
          biddingDuration: 3600n,
          allowlistEnabled: false,
          earlyCloseAllowed: true,
        },
      ],
      { account: issuer.account },
    );

    const auctionId = 0n;

    // Alice: tick 4 ($2.00) x 30 lots => $60 escrow -> 100% fill at $1.50 ($45), refund $15
    await submitEncryptedBid(launchpad, auctionId, alice, 4, 30n);
    // Bob: tick 3 ($1.75) x 40 lots => $70 escrow -> 100% fill at $1.50 ($60), refund $10
    await submitEncryptedBid(launchpad, auctionId, bob, 3, 40n);
    // Carol: tick 2 ($1.50) x 30 lots => $45 escrow -> 60% fill (18 lots, $27), refund $18
    await submitEncryptedBid(launchpad, auctionId, carol, 2, 30n);
    // Dave: tick 2 ($1.50) x 20 lots => $30 escrow -> 60% fill (12 lots, $18), refund $12
    await submitEncryptedBid(launchpad, auctionId, dave, 2, 20n);
    // Eve: tick 1 ($1.25) x 50 lots => $62.50 escrow -> 0% fill, refund $62.50
    await submitEncryptedBid(launchpad, auctionId, eve, 1, 50n);

    // ACL check: Carol must NOT be able to decrypt Alice's bid quantity
    const aliceBid = await launchpad.read.getUserBid([auctionId, alice.account.address]);
    await assert.rejects(
      async () => {
        await fhevm.helpers.decryptUint64({
          euint64: aliceBid[3],
          contractAddress: launchpad.address,
          userAddress: carol.account.address,
        });
      },
      'Unauthorized user must not decrypt another bidder’s bid',
    );

    // Alice CAN decrypt her own encrypted bid
    const aliceClearLots = await fhevm.helpers.decryptUint64({
      euint64: aliceBid[3],
      contractAddress: launchpad.address,
      userAddress: alice.account.address,
    });
    assert.equal(aliceClearLots, 30n);

    // Trigger homomorphic clearing & KMS signature-verified finalization
    await clearAndFinalize(launchpad, auctionId, issuer);

    const view = await launchpad.read.getAuction([auctionId]);
    assert.equal(view.status, 2); // FINALIZED
    assert.equal(view.clearingTick, 2); // $1.50
    assert.equal(view.clearingPrice, 1_500_000n);
    assert.equal(view.totalSold, 100n);
    assert.equal(view.clearingFillBps, 6_000n); // 30 / 50 = 60%
    assert.equal(view.unsoldLots, 0n);

    // All 5 bidders call identical branchless claim()
    for (const bidder of [alice, bob, carol, dave, eve]) {
      await launchpad.write.claim([auctionId], { account: bidder.account });
    }

    // Verify exact confidential launch token allocations
    assert.equal(await decryptBalance(launchToken, alice), 30n * LOT_SIZE);
    assert.equal(await decryptBalance(launchToken, bob), 40n * LOT_SIZE);
    assert.equal(await decryptBalance(launchToken, carol), 18n * LOT_SIZE);
    assert.equal(await decryptBalance(launchToken, dave), 12n * LOT_SIZE);
    assert.equal(await decryptBalance(launchToken, eve), 0n);

    // Verify exact cUSDC balances (started with 1,000 cUSDC each)
    assert.equal(await decryptBalance(cUsdc, alice), 1_000n * ONE_USDC - 45n * ONE_USDC);
    assert.equal(await decryptBalance(cUsdc, bob), 1_000n * ONE_USDC - 60n * ONE_USDC);
    assert.equal(await decryptBalance(cUsdc, carol), 1_000n * ONE_USDC - 27n * ONE_USDC);
    assert.equal(await decryptBalance(cUsdc, dave), 1_000n * ONE_USDC - 18n * ONE_USDC);
    assert.equal(await decryptBalance(cUsdc, eve), 1_000n * ONE_USDC);

    // Issuer claims guaranteed proceeds + sweeps rounding dust -> exact $150.00 total
    await launchpad.write.claimProceeds([auctionId], { account: issuer.account });
    await launchpad.write.sweepRoundingDust([auctionId], { account: issuer.account });

    assert.equal(await decryptBalance(cUsdc, issuer), 150n * ONE_USDC);
  });

  void it('guarantees 100% solvency & dust conservation under prime pro-rata floor rounding', async function () {
    const { cUsdc, launchToken, launchpad } = await deployFixture();

    await launchpad.write.createAuction(
      [
        {
          saleToken: launchToken.address,
          paymentToken: cUsdc.address,
          name: 'Prime Rounding Test',
          symbol: 'cNOVA',
          metadataURI: '',
          totalLots: 30n,
          lotSize: LOT_SIZE,
          maxLotsPerBid: 30n,
          minPrice: 1_000_000n,
          priceStep: 500_000n,
          numTicks: 4,
          biddingDuration: 3600n,
          allowlistEnabled: false,
          earlyCloseAllowed: true,
        },
      ],
      { account: issuer.account },
    );

    const auctionId = 0n;
    // 3 bidders at tick 1 ($1.50): 17 + 17 + 16 = 50 lots for 30 supply => 60% fill
    // Individual floors: floor(17*0.6)=10, floor(17*0.6)=10, floor(16*0.6)=9 => sum = 29 (1 lot rounding dust!)
    await submitEncryptedBid(launchpad, auctionId, alice, 1, 17n);
    await submitEncryptedBid(launchpad, auctionId, bob, 1, 17n);
    await submitEncryptedBid(launchpad, auctionId, carol, 1, 16n);

    await clearAndFinalize(launchpad, auctionId, issuer);

    // Issuer claims safeProceeds BEFORE bidders claim (must never cause bidder claim insolvency!)
    await launchpad.write.claimProceeds([auctionId], { account: issuer.account });

    await launchpad.write.claim([auctionId], { account: alice.account });
    await launchpad.write.claim([auctionId], { account: bob.account });
    await launchpad.write.claim([auctionId], { account: carol.account });

    assert.equal(await decryptBalance(launchToken, alice), 10n * LOT_SIZE);
    assert.equal(await decryptBalance(launchToken, bob), 10n * LOT_SIZE);
    assert.equal(await decryptBalance(launchToken, carol), 9n * LOT_SIZE);

    // Sweep rounding dust -> issuer recovers exact 29 * $1.50 = $43.50 AND the 1 unallocated dust token!
    const issuerTokensBeforeSweep = await decryptBalance(launchToken, issuer);
    await launchpad.write.sweepRoundingDust([auctionId], { account: issuer.account });

    assert.equal(await decryptBalance(cUsdc, issuer), 43_500_000n); // $43.50 exact
    assert.equal(await decryptBalance(launchToken, issuer), issuerTokensBeforeSweep + 1n * LOT_SIZE);
  });

  void it('clears undersubscribed auctions at minPrice with 100% fill and returns unsold tokens', async function () {
    const { cUsdc, launchToken, launchpad } = await deployFixture();

    await launchpad.write.createAuction(
      [
        {
          saleToken: launchToken.address,
          paymentToken: cUsdc.address,
          name: 'Undersubscribed Launch',
          symbol: 'cNOVA',
          metadataURI: '',
          totalLots: 100n,
          lotSize: LOT_SIZE,
          maxLotsPerBid: 100n,
          minPrice: 1_000_000n,
          priceStep: 500_000n,
          numTicks: 4,
          biddingDuration: 3600n,
          allowlistEnabled: false,
          earlyCloseAllowed: true,
        },
      ],
      { account: issuer.account },
    );

    const auctionId = 0n;
    // Alice bids tick 3 ($2.50) x 25 lots, Bob bids tick 1 ($1.50) x 35 lots => total 60 < 100
    await submitEncryptedBid(launchpad, auctionId, alice, 3, 25n);
    await submitEncryptedBid(launchpad, auctionId, bob, 1, 35n);

    await clearAndFinalize(launchpad, auctionId, issuer);
    const view = await launchpad.read.getAuction([auctionId]);
    assert.equal(view.clearingTick, 0);
    assert.equal(view.clearingPrice, 1_000_000n);
    assert.equal(view.totalSold, 60n);
    assert.equal(view.clearingFillBps, 10_000n);
    assert.equal(view.unsoldLots, 40n);

    await launchpad.write.claim([auctionId], { account: alice.account });
    await launchpad.write.claim([auctionId], { account: bob.account });

    assert.equal(await decryptBalance(launchToken, alice), 25n * LOT_SIZE);
    assert.equal(await decryptBalance(launchToken, bob), 35n * LOT_SIZE);
    // Both paid minPrice ($1.00) and got full price improvement refund
    assert.equal(await decryptBalance(cUsdc, alice), 1_000n * ONE_USDC - 25n * ONE_USDC);
    assert.equal(await decryptBalance(cUsdc, bob), 1_000n * ONE_USDC - 35n * ONE_USDC);

    const issuerTokensBefore = await decryptBalance(launchToken, issuer);
    await launchpad.write.claimProceeds([auctionId], { account: issuer.account });
    assert.equal(await decryptBalance(cUsdc, issuer), 60n * ONE_USDC);
    assert.equal(await decryptBalance(launchToken, issuer), issuerTokensBefore + 40n * LOT_SIZE);
  });

  void it('supports bid cancellation and re-bidding before close without corrupting orderbook', async function () {
    const { cUsdc, launchToken, launchpad } = await deployFixture();

    await launchpad.write.createAuction(
      [
        {
          saleToken: launchToken.address,
          paymentToken: cUsdc.address,
          name: 'Cancellable Auction',
          symbol: 'cNOVA',
          metadataURI: '',
          totalLots: 50n,
          lotSize: LOT_SIZE,
          maxLotsPerBid: 50n,
          minPrice: 1_000_000n,
          priceStep: 500_000n,
          numTicks: 4,
          biddingDuration: 3600n,
          allowlistEnabled: false,
          earlyCloseAllowed: true,
        },
      ],
      { account: issuer.account },
    );

    const auctionId = 0n;
    // Alice bids high at tick 3 ($2.50) x 50 lots, then cancels
    await submitEncryptedBid(launchpad, auctionId, alice, 3, 50n);
    assert.equal(await decryptBalance(cUsdc, alice), 1_000n * ONE_USDC - 125n * ONE_USDC);

    await launchpad.write.cancelBid([auctionId], { account: alice.account });
    assert.equal(await decryptBalance(cUsdc, alice), 1_000n * ONE_USDC);

    // Alice re-bids at tick 0 ($1.00) x 40 lots; Bob bids tick 0 ($1.00) x 10 lots -> exact clear at $1.00
    await submitEncryptedBid(launchpad, auctionId, alice, 0, 40n);
    await submitEncryptedBid(launchpad, auctionId, bob, 0, 10n);

    await clearAndFinalize(launchpad, auctionId, issuer);
    const view = await launchpad.read.getAuction([auctionId]);
    assert.equal(view.clearingTick, 0);
    assert.equal(view.totalSold, 50n);
  });

  void it('enforces institutional dark-pool allowlist and defeats adversarial zero-balance & overflow bids', async function () {
    const { cUsdc, launchToken, launchpad } = await deployFixture();

    await launchpad.write.createAuction(
      [
        {
          saleToken: launchToken.address,
          paymentToken: cUsdc.address,
          name: 'Institutional OTC Block #1',
          symbol: 'cNOVA',
          metadataURI: 'ipfs://otc-darkpool',
          totalLots: 50n,
          lotSize: LOT_SIZE,
          maxLotsPerBid: 50n,
          minPrice: 2_000_000n,
          priceStep: 500_000n,
          numTicks: 4,
          biddingDuration: 60n,
          allowlistEnabled: true,
          earlyCloseAllowed: true,
        },
      ],
      { account: issuer.account },
    );

    const auctionId = 0n;

    // Non-allowlisted user is rejected
    await assert.rejects(async () => {
      await submitEncryptedBid(launchpad, auctionId, alice, 2, 30n);
    });

    // Issuer allowlists Alice, Bob, and Attacker
    await launchpad.write.setAllowlist([auctionId, [alice.account.address, bob.account.address, attacker.account.address], true], {
      account: issuer.account,
    });

    // Attacker has 0 cUSDC and submits a max-price 50-lot bid -> silently zeroes to 0 accepted lots!
    await submitEncryptedBid(launchpad, auctionId, attacker, 3, 50n);

    // Bob submits out-of-range tick (99 >= 4) -> silently clamped to 0 accepted lots, 0 deposit pulled!
    await submitEncryptedBid(launchpad, auctionId, bob, 99, 50n);
    assert.equal(await decryptBalance(cUsdc, bob), 1_000n * ONE_USDC);

    // Alice submits legitimate bid: tick 1 ($2.50) x 40 lots
    await submitEncryptedBid(launchpad, auctionId, alice, 1, 40n);

    // Clearing must NOT be distorted by attacker or invalid tick!
    await clearAndFinalize(launchpad, auctionId, issuer);
    const view = await launchpad.read.getAuction([auctionId]);
    assert.equal(view.clearingTick, 0); // Undersubscribed (40 < 50) -> clears at minPrice $2.00
    assert.equal(view.totalSold, 40n);

    await launchpad.write.claim([auctionId], { account: alice.account });
    await launchpad.write.claim([auctionId], { account: attacker.account });
    await launchpad.write.claim([auctionId], { account: bob.account });

    assert.equal(await decryptBalance(launchToken, alice), 40n * LOT_SIZE);
    assert.equal(await decryptBalance(launchToken, attacker), 0n);
    assert.equal(await decryptBalance(launchToken, bob), 0n);
    assert.equal(await decryptBalance(cUsdc, attacker), 0n);
  });

  void it('rejects forged KMS decryption results and handles zero-bid expiry cleanly', async function () {
    const { cUsdc, launchToken, launchpad } = await deployFixture();

    await launchpad.write.createAuction(
      [
        {
          saleToken: launchToken.address,
          paymentToken: cUsdc.address,
          name: 'Zero Bid & KMS Check',
          symbol: 'cNOVA',
          metadataURI: '',
          totalLots: 50n,
          lotSize: LOT_SIZE,
          maxLotsPerBid: 50n,
          minPrice: 1_000_000n,
          priceStep: 500_000n,
          numTicks: 4,
          biddingDuration: 10n,
          allowlistEnabled: false,
          earlyCloseAllowed: false,
        },
      ],
      { account: issuer.account },
    );

    const auctionId = 0n;

    // Cannot computeClearing before biddingEnd
    await assert.rejects(async () => {
      await launchpad.write.computeClearing([auctionId], { account: issuer.account });
    });

    // Fast-forward chain time past biddingEnd
    await publicClient.request({ method: 'evm_increaseTime' as never, params: [20] as never });
    await publicClient.request({ method: 'evm_mine' as never, params: [] as never });

    await launchpad.write.computeClearing([auctionId], { account: alice.account });
    const handles = await launchpad.read.getClearingHandles([auctionId]);
    const validProof = await fhevm.client.decryptPublicValuesWithSignatures({
      encryptedValues: [...handles],
    });

    // Forged cleartext with valid proof must revert inside FHE.checkSignatures
    const forgedCleartexts = encodeAbiParameters(
      [{ type: 'uint8' }, { type: 'uint64' }, { type: 'uint64' }, { type: 'uint64' }],
      [3, 50n, 0n, 50n],
    );
    await assert.rejects(async () => {
      await launchpad.write.finalizeClearing(
        [auctionId, forgedCleartexts, validProof.checkSignaturesArgs.decryptionProof],
        { account: attacker.account },
      );
    });

    // Valid proof succeeds cleanly for zero-bid auction
    await launchpad.write.finalizeClearing(
      [auctionId, validProof.checkSignaturesArgs.abiEncodedCleartexts, validProof.checkSignaturesArgs.decryptionProof],
      { account: alice.account },
    );

    const view = await launchpad.read.getAuction([auctionId]);
    assert.equal(view.totalSold, 0n);
    assert.equal(view.unsoldLots, 50n);

    // Issuer reclaims 100% of unsold tokens
    const before = await decryptBalance(launchToken, issuer);
    await launchpad.write.claimProceeds([auctionId], { account: issuer.account });
    assert.equal(await decryptBalance(launchToken, issuer), before + 50n * LOT_SIZE);
  });
});
