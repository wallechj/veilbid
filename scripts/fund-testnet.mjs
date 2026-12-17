// Funds the deployer wallet for live BSC Testnet demos:
//   1) mints test USDCMock, 2) wraps (shields) it into ERC-7984 cUSDCMock via the official wrapper,
//   3) approves VeilBidLaunchpad as a confidential operator.
// Usage: set -a && . ./.env && set +a && node scripts/fund-testnet.mjs
import { readFileSync } from 'node:fs';
import { createWalletClient, createPublicClient, http, parseUnits, maxUint256 } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

const deployment = JSON.parse(readFileSync(new URL('../deployments/chain-97.json', import.meta.url), 'utf8'));
const key = process.env.DEPLOYER_PRIVATE_KEY;
const account = privateKeyToAccount(key.startsWith('0x') ? key : '0x' + key);
const transport = http(process.env.BSC_TESTNET_RPC_URL || undefined);
const pub = createPublicClient({ chain: bscTestnet, transport });
const wallet = createWalletClient({ chain: bscTestnet, transport, account });

const USDC = process.env.USDC_MOCK_ADDRESS || deployment.usdcMock || '0xf468c93b4f9c5fc72698d0674b7c5c61ced124dc';
const CUSDC = process.env.CUSDC_MOCK_ADDRESS || deployment.paymentToken || '0xbD875FBC6048461f703691793049Da082CeF9e78';
const LP = process.env.LAUNCHPAD_ADDRESS || deployment.launchpad;

const erc20 = [
  { name: 'approve', type: 'function', stateMutability: 'nonpayable', inputs: [{ name: 's', type: 'address' }, { name: 'v', type: 'uint256' }], outputs: [{ name: '', type: 'bool' }] },
  { name: 'balanceOf', type: 'function', stateMutability: 'view', inputs: [{ name: 'a', type: 'address' }], outputs: [{ name: '', type: 'uint256' }] },
  { name: 'allowance', type: 'function', stateMutability: 'view', inputs: [{ name: 'o', type: 'address' }, { name: 's', type: 'address' }], outputs: [{ name: '', type: 'uint256' }] },
];
const wrapper = [
  { name: 'wrap', type: 'function', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [{ name: '', type: 'bytes32' }] },
  { name: 'setOperator', type: 'function', stateMutability: 'nonpayable', inputs: [{ name: 'operator', type: 'address' }, { name: 'until', type: 'uint48' }], outputs: [] },
  { name: 'isOperator', type: 'function', stateMutability: 'view', inputs: [{ name: 'holder', type: 'address' }, { name: 'spender', type: 'address' }], outputs: [{ name: '', type: 'bool' }] },
];

async function send(label, fn) {
  const { request } = await pub.simulateContract({ account, ...fn });
  const hash = await wallet.writeContract({ ...request, gas: request.gas ?? 500000n });
  const rc = await pub.waitForTransactionReceipt({ hash, timeout: 90000 });
  console.log(`${label}: ${rc.status} tx=${hash} gas=${rc.gasUsed}`);
  if (rc.status !== 'success') throw new Error(label + ' failed');
}

const shieldAmount = parseUnits('100000', 6);
const allowance = await pub.readContract({ address: USDC, abi: erc20, functionName: 'allowance', args: [account.address, CUSDC] });
if (allowance < shieldAmount) {
  await send('approve USDCMock', { address: USDC, abi: erc20, functionName: 'approve', args: [CUSDC, maxUint256] });
}
await send('wrap 100,000 USDCMock -> cUSDCMock', { address: CUSDC, abi: wrapper, functionName: 'wrap', args: [account.address, shieldAmount] });
const op = await pub.readContract({ address: CUSDC, abi: wrapper, functionName: 'isOperator', args: [account.address, LP] });
if (!op) await send('setOperator(launchpad) on cUSDCMock', { address: CUSDC, abi: wrapper, functionName: 'setOperator', args: [LP, 4000000000] });
console.log('isOperator(launchpad) =', await pub.readContract({ address: CUSDC, abi: wrapper, functionName: 'isOperator', args: [account.address, LP] }));
console.log('USDCMock left =', (await pub.readContract({ address: USDC, abi: erc20, functionName: 'balanceOf', args: [account.address] })).toString());
