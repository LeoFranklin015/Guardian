/**
 * SPIKE — 1Shot relay of a MetaMask delegation redemption on Base Sepolia (.dev).
 *
 * Step 1 (this file, first pass): prove our guardian->agent delegation + USDC
 * transfer is ACCEPTED by the relayer and get the fee quote — via getCapabilities
 * -> getFeeData -> estimate7710Transaction. No signing of a 7702 auth or send yet;
 * estimate validates the payload shape and reveals requiredPaymentAmount.
 */
import { encodeFunctionData, erc20Abi, parseUnits, formatUnits } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { getGuardianAccount } from '../chain/smartAccounts.js';
import { grantUsdcDelegation, usdcBalance } from '../chain/delegation.js';
import { CHAIN, USDC_BASE_SEPOLIA, USDC_DECIMALS } from '../chain/config.js';
import {
  getCapabilities,
  getFeeData,
  estimate7710,
  send7710,
  getStatus,
  type RelayerDelegation,
  type RelayerExecution,
} from '../oneshot/relayer.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const agentKey = process.env.AGENT_PRIVATE_KEY as `0x${string}`;
const agentEoa = privateKeyToAccount(agentKey);

console.log(`Chain:     ${CHAIN.name} (${CHAIN.id})`);
console.log(`Agent EOA: ${agentEoa.address}  (delegate + 7702 account)`);

// 1) Capabilities for Base Sepolia on the testnet relayer.
const caps = await getCapabilities(CHAIN.id);
const cap = caps[String(CHAIN.id)];
if (!cap) throw new Error(`Relayer has no capabilities for chain ${CHAIN.id}`);
const usdc = cap.tokens.find((t) => t.address.toLowerCase() === USDC_BASE_SEPOLIA.toLowerCase());
console.log(`\nRelayer feeCollector:  ${cap.feeCollector}`);
console.log(`Relayer targetAddress: ${cap.targetAddress}  (7702 stateless-delegator impl)`);
console.log(`USDC accepted:         ${usdc ? usdc.address : 'NOT FOUND'}`);
if (!usdc) throw new Error('Relayer does not accept our USDC on this chain');

// 2) Fee quote (also returns the signed `context` we pass to send).
const fee = await getFeeData(CHAIN.id, USDC_BASE_SEPOLIA);
console.log(`\nFee quote: minFee=${fee.minFee} rate=${fee.rate} gasPrice=${fee.gasPrice}`);
console.log(`context present: ${Boolean(fee.context)}`);

// 3) Guardian grants a 10-USDC-capped delegation whose DELEGATE is the 1Shot
//    relayer target wallet (the relayer redeems it, bounded by the caveats).
const guardian = await getGuardianAccount();
const delegation = await grantUsdcDelegation(guardian, cap.targetAddress, parseUnits('10', USDC_DECIMALS));
console.log(`\nDelegation: delegator=${delegation.delegator} delegate=${delegation.delegate} caveats=${delegation.caveats.length}`);

// 4) Executions, both drawn from the guardian via the delegation (within the cap):
//    (a) the actual payment: 1 USDC to the agent EOA;
//    (b) the relayer fee: USDC to the feeCollector (generous for estimate; tuned for send).
const usdcTransfer = (to: `0x${string}`, amount: bigint): RelayerExecution => ({
  target: USDC_BASE_SEPOLIA,
  value: '0x0',
  data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [to, amount] }),
});

const payment = usdcTransfer(agentEoa.address, parseUnits('1', USDC_DECIMALS));
const feePaymentEstimate = usdcTransfer(cap.feeCollector, parseUnits('1', USDC_DECIMALS)); // generous; estimate is a sim
const executions = [payment, feePaymentEstimate];

const permissionContext: RelayerDelegation[] = [
  {
    delegate: delegation.delegate,
    delegator: delegation.delegator,
    authority: delegation.authority,
    caveats: delegation.caveats.map((c) => ({ enforcer: c.enforcer, terms: c.terms, args: c.args })),
    salt: delegation.salt,
    signature: delegation.signature,
  },
];

// 5) Estimate (validates payload + returns required fee + signed context).
console.log('\n[estimate7710] submitting payload...');
const est = await estimate7710({
  chainId: String(CHAIN.id),
  transactions: [{ permissionContext, executions }],
});
if (!est.success || !est.requiredPaymentAmount || !est.context) {
  throw new Error(`estimate failed: ${est.error ?? JSON.stringify(est)}`);
}
const feeAmount = BigInt(est.requiredPaymentAmount);
console.log(`✅ estimate ok — relayer fee = ${formatUnits(feeAmount, USDC_DECIMALS)} USDC, gas covered in USDC`);

// 6) Real send: fee payment set to the EXACT requiredPaymentAmount.
const sendExecutions = [payment, usdcTransfer(cap.feeCollector, feeAmount)];

const gBefore = await usdcBalance(guardian.address);
const aBefore = await usdcBalance(agentEoa.address);
console.log(`\nBalances before — guardian ${formatUnits(gBefore, USDC_DECIMALS)} | agent ${formatUnits(aBefore, USDC_DECIMALS)}`);

console.log('[send7710] relaying redemption (gas paid in USDC)...');
const taskId = await send7710({
  chainId: String(CHAIN.id),
  transactions: [{ permissionContext, executions: sendExecutions }],
  context: est.context,
  memo: 'gwa-1shot-spike',
});
console.log(`TaskId: ${taskId}`);

// 7) Poll status to a terminal state. status 200 + receipt == Confirmed.
let terminal = '';
for (let i = 0; i < 40; i++) {
  await sleep(3000);
  const st = await getStatus(taskId);
  process.stdout.write(`  status code: ${st.status}\r`);
  if (st.receipt?.blockNumber || st.status >= 400) {
    terminal = st.status === 200 && st.receipt?.blockNumber ? 'Confirmed' : `Failed(${st.status})`;
    console.log(`\n  terminal: ${terminal}  block=${st.receipt?.blockNumber ?? '-'}  gasUsed=${st.receipt?.gasUsed ?? '-'}`);
    if (st.error) console.log(`  error: ${st.error}`);
    break;
  }
}
if (!terminal) throw new Error('timed out waiting for terminal status');

const gAfter = await usdcBalance(guardian.address);
const aAfter = await usdcBalance(agentEoa.address);
console.log(`\nBalances after  — guardian ${formatUnits(gAfter, USDC_DECIMALS)} | agent ${formatUnits(aAfter, USDC_DECIMALS)}`);

if (terminal.toLowerCase() === 'confirmed') {
  const spent = gBefore - gAfter;
  const received = aAfter - aBefore;
  console.log(`\nGuardian spent ${formatUnits(spent, USDC_DECIMALS)} USDC (1 payment + ${formatUnits(feeAmount, USDC_DECIMALS)} relayer fee)`);
  console.log(`Agent received ${formatUnits(received, USDC_DECIMALS)} USDC`);
  if (received === parseUnits('1', USDC_DECIMALS) && spent === parseUnits('1', USDC_DECIMALS) + feeAmount) {
    console.log('\n✅ 1SHOT RELAY VERIFIED E2E — MetaMask delegation redeemed via 1Shot on Base Sepolia, gas paid in USDC.');
  } else {
    console.log('\n⚠️ settled, but balance deltas differ from expectation — inspect above.');
  }
} else {
  console.log(`\n❌ relay ended ${terminal} — see status payload above.`);
}
