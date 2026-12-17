import fs from 'node:fs';
import path from 'node:path';

import { network } from 'hardhat';

// Official Zama Protocol BSC Testnet (Chain ID 97) Confidential Token Addresses
const BSC_TESTNET_CUSDC = '0xbD875FBC6048461f703691793049Da082CeF9e78' as const;
const BSC_TESTNET_USDC = '0xf468c93b4f9c5fc72698d0674b7c5c61ced124dc' as const;
const FAR_FUTURE = 4_000_000_000;
const LOT_SIZE = 1_000_000n;

async function main() {
  const connection = await network.create();
  const { viem } = connection;
  const [deployer] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();
  const chainId = await publicClient.getChainId();

  console.log(`Deploying VeilBid on chainId=${chainId} with deployer=${deployer.account.address}`);

  // Hardhat 3 viem write calls may return a hash, a transaction object, or a mined receipt.
  const waitTx = async (res: unknown) => {
    if (res && typeof res === 'object' && 'blockNumber' in res) return res; // already a receipt
    const hash = (typeof res === 'string' ? res : (res as { hash?: string })?.hash) as `0x${string}` | undefined;
    if (!hash) throw new Error(`Unexpected write result: ${String(res)}`);
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') throw new Error(`Transaction reverted: ${hash}`);
    return receipt;
  };

  const startBlock = await publicClient.getBlockNumber();
  const launchpad = await viem.deployContract('VeilBidLaunchpad');
  console.log(`VeilBidLaunchpad deployed at: ${launchpad.address}`);

  // Deploy two demo confidential launch tokens (ERC-7984)
  const cNova = await viem.deployContract('ConfidentialLaunchToken', [
    'Nova Protocol',
    'cNOVA',
    6,
    deployer.account.address,
  ]);
  const cBscx = await viem.deployContract('ConfidentialLaunchToken', [
    'BSCX Institutional',
    'cBSCX',
    6,
    deployer.account.address,
  ]);
  console.log(`cNOVA deployed at: ${cNova.address}`);
  console.log(`cBSCX deployed at: ${cBscx.address}`);

  // Use official Zama cUSDCMock on BSC Testnet (97); deploy local mock cUSDC otherwise
  let paymentTokenAddress: `0x${string}` = BSC_TESTNET_CUSDC;
  if (chainId !== 97) {
    const mockCusdc = await viem.deployContract('ConfidentialLaunchToken', [
      'Confidential USD Coin',
      'cUSDC',
      6,
      deployer.account.address,
    ]);
    paymentTokenAddress = mockCusdc.address;
    console.log(`Local mock cUSDC deployed at: ${paymentTokenAddress}`);
  }

  // Mint initial confidential token supply & approve VeilBidLaunchpad as ERC-7984 operator
  await waitTx(await cNova.write.mint([deployer.account.address, 500_000n * LOT_SIZE], { account: deployer.account }));
  await waitTx(await cNova.write.setOperator([launchpad.address, FAR_FUTURE], { account: deployer.account }));

  await waitTx(await cBscx.write.mint([deployer.account.address, 250_000n * LOT_SIZE], { account: deployer.account }));
  await waitTx(await cBscx.write.setOperator([launchpad.address, FAR_FUTURE], { account: deployer.account }));

  // Seed Auction #0: Public Sealed-Bid Launchpad (7 days duration, earlyCloseAllowed=true for live demos)
  const createAuction0Hash = await launchpad.write.createAuction(
    [
      {
        saleToken: cNova.address,
        paymentToken: paymentTokenAddress,
        name: 'Nova Protocol Genesis Launch',
        symbol: 'cNOVA',
        metadataURI: 'https://veilbid.xyz/launches/nova-genesis',
        totalLots: 45_000n,
        lotSize: LOT_SIZE,
        maxLotsPerBid: 25_000n,
        minPrice: 1_000_000n, // $1.00 cUSDC
        priceStep: 250_000n, // +$0.25 per tick
        numTicks: 8, // $1.00 .. $2.75
        biddingDuration: 7n * 24n * 3600n,
        allowlistEnabled: false,
        earlyCloseAllowed: true,
      },
    ],
    { account: deployer.account },
  );
  await waitTx(createAuction0Hash);

  // Seed Auction #1: Institutional Dark Pool OTC Block
  const createAuction1Hash = await launchpad.write.createAuction(
    [
      {
        saleToken: cBscx.address,
        paymentToken: paymentTokenAddress,
        name: 'BSCX Treasury OTC Block #4',
        symbol: 'cBSCX',
        metadataURI: 'https://veilbid.xyz/darkpool/bscx-block-4',
        totalLots: 50_000n,
        lotSize: LOT_SIZE,
        maxLotsPerBid: 20_000n,
        minPrice: 4_000_000n, // $4.00 cUSDC
        priceStep: 500_000n, // +$0.50 per tick
        numTicks: 6, // $4.00 .. $6.50
        biddingDuration: 7n * 24n * 3600n,
        allowlistEnabled: true,
        earlyCloseAllowed: true,
      },
    ],
    { account: deployer.account },
  );
  await waitTx(createAuction1Hash);

  // Allowlist deployer on Dark Pool #1 for immediate demo testing
  await waitTx(
    await launchpad.write.setAllowlist([1n, [deployer.account.address], true], { account: deployer.account }),
  );

  const deploymentRecord = {
    chainId,
    deployedAt: new Date().toISOString(),
    deployBlock: Number(startBlock),
    launchpad: launchpad.address,
    paymentToken: paymentTokenAddress,
    usdcMock: chainId === 97 ? BSC_TESTNET_USDC : null,
    sampleTokens: {
      cNOVA: cNova.address,
      cBSCX: cBscx.address,
    },
  };

  const outPath = path.resolve(process.cwd(), 'deployments', `chain-${chainId}.json`);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(deploymentRecord, null, 2));
  console.log(`Deployment manifest written to ${outPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
