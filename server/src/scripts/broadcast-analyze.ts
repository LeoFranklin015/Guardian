/**
 * Broadcast a real settlement on Base Sepolia, then FORENSICALLY verify the tx
 * does exactly what we intended: 1 USDC moves guardian → fresh recipient, a USDC
 * fee goes to the relayer's feeCollector, gas is paid by the relayer (not us),
 * and nothing else happens. Reads the chain directly — not the relayer's report.
 */
import { parseAbiItem, parseUnits, formatUnits, decodeEventLog, erc20Abi, getAddress, type Address, type Hex } from 'viem';
import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts';
import { publicClient } from '../chain/clients.js';
import { getGuardianAccount, getAgentAccount } from '../chain/smartAccounts.js';
import { grantUsdcDelegation, ensureDeployed } from '../chain/delegation.js';
import { getCapabilities } from '../oneshot/relayer.js';
import { settleViaOneShot } from '../oneshot/settle.js';
import { CHAIN, USDC_BASE_SEPOLIA, USDC_DECIMALS } from '../chain/config.js';

const AMOUNT = '1';
const recipient = privateKeyToAccount(generatePrivateKey()).address; // fresh → only OUR transfer lands here
const fmt = (b: bigint) => formatUnits(b, USDC_DECIMALS);
const eq = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const TRANSFER = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)');

const guardian = await getGuardianAccount();
const agent = await getAgentAccount();
const caps = await getCapabilities(CHAIN.id);
const target = caps[String(CHAIN.id)]?.targetAddress as Address;
const feeCollector = caps[String(CHAIN.id)]?.feeCollector as Address;

await ensureDeployed(guardian);
const delegation = await grantUsdcDelegation(guardian, target, parseUnits('10', USDC_DECIMALS));

console.log('=== INTENDED ===');
console.log(`  move ${AMOUNT} USDC: guardian ${guardian.address} → recipient ${recipient}`);
console.log(`  relayer fee in USDC → feeCollector ${feeCollector}`);
console.log(`  gas paid by the 1Shot relayer (NOT guardian/agent)`);
console.log(`  bounded by a 10-USDC-cap delegation (delegator=guardian, delegate=1Shot target ${target})\n`);

console.log('Broadcasting via 1Shot...');
const result = await settleViaOneShot(delegation, recipient, AMOUNT);
console.log(`  confirmed=${result.confirmed} status=${result.status} block=${result.blockNumber}\n`);
if (!result.blockNumber) throw new Error('no block — settlement did not confirm');

// Find OUR tx on-chain: the USDC Transfer to the fresh recipient in that block.
const block = BigInt(result.blockNumber);
const hits = await publicClient.getLogs({
  address: USDC_BASE_SEPOLIA,
  event: TRANSFER,
  args: { to: recipient },
  fromBlock: block,
  toBlock: block,
});
const txHash = hits[0]?.transactionHash as Hex;
if (!txHash) throw new Error('could not find our transfer in the settled block');

const tx = await publicClient.getTransaction({ hash: txHash });
const receipt = await publicClient.getTransactionReceipt({ hash: txHash });

// Decode every USDC Transfer in the tx.
const usdcTransfers = receipt.logs
  .filter((l) => eq(l.address, USDC_BASE_SEPOLIA))
  .map((l) => {
    const d = decodeEventLog({ abi: erc20Abi, data: l.data, topics: l.topics });
    return d.eventName === 'Transfer'
      ? { from: getAddress(d.args.from), to: getAddress(d.args.to), value: d.args.value }
      : null;
  })
  .filter((x): x is { from: Address; to: Address; value: bigint } => x !== null);

console.log(`=== OBSERVED (tx ${txHash}, block ${receipt.blockNumber}) ===`);
console.log(`  https://sepolia.basescan.org/tx/${txHash}`);
console.log(`  receipt status: ${receipt.status}`);
console.log(`  gas payer (tx.from): ${tx.from}`);
console.log(`  gas used: ${receipt.gasUsed} @ ${receipt.effectiveGasPrice} wei  (paid in ETH by the relayer)`);
console.log(`  USDC transfers in this tx:`);
for (const t of usdcTransfers) console.log(`    ${t.from} → ${t.to} : ${fmt(t.value)} USDC`);

const toRecipient = usdcTransfers.find((t) => eq(t.to, recipient));
const toFee = usdcTransfers.find((t) => eq(t.to, feeCollector));
const recipientBal = await publicClient.readContract({ address: USDC_BASE_SEPOLIA, abi: erc20Abi, functionName: 'balanceOf', args: [recipient] });

const checks: [string, boolean][] = [
  ['tx confirmed successfully', receipt.status === 'success'],
  ['exactly 2 USDC transfers (payment + fee, no surprises)', usdcTransfers.length === 2],
  ['payment: guardian → recipient', !!toRecipient && eq(toRecipient.from, guardian.address)],
  [`payment amount is exactly ${AMOUNT} USDC`, !!toRecipient && toRecipient.value === parseUnits(AMOUNT, USDC_DECIMALS)],
  ['fee: guardian → feeCollector (relayer compensated in USDC)', !!toFee && eq(toFee.from, guardian.address)],
  ['funds left the GUARDIAN (delegator), never the agent', usdcTransfers.every((t) => eq(t.from, guardian.address))],
  ['gas payer is the relayer, NOT guardian or agent (gas abstraction)', !eq(tx.from, guardian.address) && !eq(tx.from, agent.address)],
  ['recipient actually holds the 1 USDC now', recipientBal === parseUnits(AMOUNT, USDC_DECIMALS)],
];

console.log(`\n=== CHECKS: intended vs observed ===`);
let allOk = true;
for (const [label, ok] of checks) {
  if (!ok) allOk = false;
  console.log(`  ${ok ? '✅' : '❌'} ${label}`);
}
console.log(`\n${allOk ? '✅ TX MATCHES INTENT — every property verified on-chain.' : '❌ MISMATCH — see failed checks above.'}`);
process.exit(allOk ? 0 : 1);
