# InTandem demo

[Open the live demo](https://lijo201.github.io/intandem-demo/)

A static demo for the Group 4 booking escrow and recurring payment channel. The page sends wallet requests through MetaMask to the Anvil node on the presentation laptop.

## Open locally

1. Keep Anvil running in a Terminal window. Use Anvil Local in MetaMask. The default RPC URL is `http://127.0.0.1:8545`, and the chain ID is `31337`.
2. From this folder, run `python3 -m http.server 8765 --bind 127.0.0.1`. Open `http://127.0.0.1:8765` in the browser with MetaMask.
3. Select **Connect MetaMask** and grant the site access to both Anvil demo accounts. The default account 0 is Client and account 1 is Freelancer. Use the profile circles at the top of the page to switch roles. If MetaMask requires its active account to match, select the same account in the extension before retrying.
4. Open **Wallet and contract setup**. To deploy live, select **Deploy demo contracts** and approve four transactions with the Client wallet. The page records each address and displays the deployment receipts. To use contracts deployed in Remix, enter their addresses and select **Use these addresses**. Both escrows and the channel must reference the same MockUSDC.
5. Use **Send 0.01 test ETH** as the Client to show a local transfer to the Freelancer.

The starting MockUSDC and booking escrow addresses point to the rehearsal deployment. They apply only while that Anvil chain state is available. Use a fresh deployment or update the fields on any other Anvil session.

## Payment scenarios

- **Single payment:** Client selects **Fund new booking** for 100 mUSDC. Switch to Freelancer and select **Submit work**. Switch back to Client and select **Release payment**. Verify **Released** and the Freelancer’s balance. The booking stays loaded when you switch profiles.
- **Delayed approval:** Client selects **Demo · 10 seconds** as the review window and funds a separate booking. Freelancer submits work and selects **Claim payment** once the review window ends.
- **Missed deadline:** Client funds a separate booking with a short work deadline. After the deadline passes without a submission, Client selects **Refund booking**.
- **Recurring payment:** Client opens a 100 mUSDC channel. Switch to Freelancer, enter a work reference, and select **Submit work**. Switch to Client, select the submission, enter 20 mUSDC in **Additional payment**, and select **Approve work & sign**. Repeat for a second submission with 40 mUSDC. The running authorized total is 60 mUSDC. Switch to Freelancer and select **Settle payment**. Anvil pays 60 mUSDC to the Freelancer and returns 40 mUSDC to the Client. Work submissions and approval history are stored in the demo browser.
- **Channel refund:** Client opens a separate channel with a short expiry and selects **Refund deposit** once it expires.

For time-based cases, Anvil uses block timestamps. You can advance the local clock from a second Terminal tab, mine a block, and select **Refresh** in the demo:

```bash
cast rpc --rpc-url http://127.0.0.1:8545 evm_increaseTime 30
cast rpc --rpc-url http://127.0.0.1:8545 evm_mine
```

## GitHub Pages

The files in this folder can be served directly from a GitHub Pages repository. Put them in the selected publishing directory and enable deployment from that branch and folder in **Settings → Pages**. Open the live link in the browser on the laptop running Anvil. MetaMask makes the requests to Anvil on that laptop. The hosted page serves only the interface.

`contracts-data.js` contains compiled bytecode and function selectors from the existing Group 4 Remix artifacts. The page uses the wallet extension for transaction approvals and off-chain message signatures.
