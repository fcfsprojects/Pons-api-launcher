import { createPublicClient, createWalletClient, formatEther, http, parseAbi } from "viem";
import { privateKeyToAccount } from "viem/accounts";

export const ROBINHOOD_CHAIN_ID = 4663;
export const ROBINHOOD_RPC = "https://rpc.mainnet.chain.robinhood.com";
export const FEE_ESCROW = "0xBb7CfC31ce0f041D8C63C6A21d8C1076e29EE95C";

export const robinhoodChain = {
  id: ROBINHOOD_CHAIN_ID,
  name: "Robinhood Chain",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [ROBINHOOD_RPC] } },
  blockExplorers: {
    default: { name: "Blockscout", url: "https://robinhoodchain.blockscout.com" },
  },
};

const escrowAbi = parseAbi([
  "function balanceOf(address recipient) view returns (uint256)",
  "function balanceOfToken(address recipient, address token) view returns (uint256)",
  "function claim()",
  "function claim(uint256 amount)",
  "function claimTo(address to, uint256 amount)",
  "function claimToken(address token)",
  "function claimToken(address token, uint256 amount)",
  "function claimTokenTo(address token, address to, uint256 amount)",
]);

export function publicClient() {
  return createPublicClient({
    chain: robinhoodChain,
    transport: http(ROBINHOOD_RPC),
  });
}

export async function readFeeBalances(address, token) {
  const client = publicClient();
  const eth = await client.readContract({
    address: FEE_ESCROW,
    abi: escrowAbi,
    functionName: "balanceOf",
    args: [address],
  });
  let tokenBalance = null;
  if (token) {
    tokenBalance = await client.readContract({
      address: FEE_ESCROW,
      abi: escrowAbi,
      functionName: "balanceOfToken",
      args: [address, token],
    });
  }
  const walletEth = await client.getBalance({ address });
  return {
    wallet: address,
    escrow: FEE_ESCROW,
    claimable_eth_wei: eth.toString(),
    claimable_eth: formatEther(eth),
    claimable_token_wei: tokenBalance == null ? null : tokenBalance.toString(),
    wallet_eth: formatEther(walletEth),
    note:
      "Fees appear here only after a Pons operator sweep. An unswept balance of 0 is normal. Claiming needs a little ETH on Robinhood Chain for gas.",
  };
}

export async function claimEthFees(privateKey) {
  const account = privateKeyToAccount(privateKey);
  const client = publicClient();
  const owed = await client.readContract({
    address: FEE_ESCROW,
    abi: escrowAbi,
    functionName: "balanceOf",
    args: [account.address],
  });
  if (owed === 0n) {
    return { claimed: false, reason: "No claimable ETH in escrow yet", wallet: account.address };
  }
  const wallet = createWalletClient({
    account,
    chain: robinhoodChain,
    transport: http(ROBINHOOD_RPC),
  });
  const hash = await wallet.writeContract({
    address: FEE_ESCROW,
    abi: escrowAbi,
    functionName: "claim",
  });
  return {
    claimed: true,
    wallet: account.address,
    amount_eth: formatEther(owed),
    tx_hash: hash,
    explorer: `https://robinhoodchain.blockscout.com/tx/${hash}`,
  };
}
