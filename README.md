# InTandem demo

[Open the live demo](https://lijo201.github.io/intandem-demo/)

A static demo for the Group 4 booking escrow and recurring payment channel. The page sends wallet requests through MetaMask to the Anvil node on the presentation laptop.

## Open locally

1. Keep Anvil running in a Terminal window. Use Anvil Local in MetaMask. The default RPC URL is `http://127.0.0.1:8545`, and the chain ID is `31337`.
2. From this folder, run `python3 -m http.server 8765 --bind 127.0.0.1`. Open `http://127.0.0.1:8765` in the browser with MetaMask.
3. Connect both Anvil demo accounts. The default account 0 is Client and account 1 is Freelancer. Switch the active account in MetaMask when a step calls for a different role.
4. Open **Wallet and contracts**. To deploy live, use **Deploy demo contracts** as Client and approve four transactions. The page records each address and displays the deployment receipts. To use contracts deployed in Remix, enter their addresses and click **Use these addresses**. Both escrows and the channel must reference the same MockUSDC.
5. Use **Send 0.01 test ETH** as the Client to show a local transfer to the Freelancer.

The starting MockUSDC and booking escrow addresses point to the rehearsal deployment. They apply only while that Anvil chain state is available. Use a fresh deployment or update the fields on any other Anvil session.

## Payment scenarios

- **Single payment:** Client funds 100 mUSDC. Freelancer submits the sample work hash. Client approves the payout. Verify **Released** and the Freelancer’s balance.
- **Delayed approval:** Select **Test · 10-second review**. Client funds a separate booking and Freelancer submits work. After the review window, Freelancer chooses **Claim after review**.
- **Missed deadline:** Client funds a separate booking with a short work deadline. After the deadline passes without a submission, Client chooses **Refund missed deadline**.
- **Recurring payment:** Client opens a 100 mUSDC channel and signs a cumulative authorization for 60 mUSDC. Freelancer chooses **Settle signed payment**. Verify that 60 mUSDC went to the Freelancer and 40 mUSDC returned to the Client.
- **Channel refund:** Client opens a separate short-expiry channel and uses **Refund expired channel** once it expires.

For time-based cases, Anvil uses block timestamps. You can advance the local clock from a second Terminal tab, then mine a block to make the updated timestamp visible:

```bash
cast rpc --rpc-url http://127.0.0.1:8545 evm_increaseTime 30
cast rpc --rpc-url http://127.0.0.1:8545 evm_mine
```

## GitHub Pages

The files in this folder can be served directly from a GitHub Pages repository. Put them in the selected publishing directory and enable deployment from that branch and folder in **Settings → Pages**. Open the live link in the browser on the laptop running Anvil. MetaMask makes the requests to Anvil on that laptop. The hosted page serves only the interface.

`contracts-data.js` contains compiled bytecode and function selectors from the existing Group 4 Remix artifacts. The page uses the wallet extension for transaction approvals and off-chain message signatures.
