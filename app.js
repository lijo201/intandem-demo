import { contractsData, topics } from "./contracts-data.js";
import {
  addressFromWord, addressWord, calldata, chainId, formatToken, isAddress,
  positiveInteger, quantity, readWords, rpcUrl, sameAddress, tokenAmount, uint, waitForReceipt
} from "./chain.js";

const $ = (id) => document.getElementById(id);
const configKey = "intandem.demo.config.v1";
const signatureKey = "intandem.demo.signatures.v1";
const defaults = {
  client: "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266",
  freelancer: "0x70997970c51812dc3a010c7d01b50e0d17dc79c8",
  token: "0x5fc8d32690cc91d4c39d9d3abcbd16989f875707",
  escrow: "0x0165878a594ca255338adfa4d48449f69242eb8f",
  testEscrow: "",
  channel: ""
};
const deploymentNames = {
  token: "MockUSDC",
  escrow: "FreelancerEscrow",
  testEscrow: "FreelancerEscrowTest",
  channel: "PaymentChannel"
};
const provider = window.ethereum?.providers?.find((candidate) => candidate.isMetaMask) ?? window.ethereum;
let configs = { ...defaults, ...load(configKey) };
let signatures = load(signatureKey);
let account = "";
let network = "";
let busy = false;

function load(key) {
  try { return JSON.parse(localStorage.getItem(key) || "{}") ?? {}; }
  catch { return {}; }
}

function setConfigs(next) {
  configs = next;
  localStorage.setItem(configKey, JSON.stringify(configs));
  fillConfigFields();
}

function fillConfigFields() {
  for (const name of Object.keys(defaults)) $(name).value = configs[name] ?? "";
}

function notice(message, tone = "") {
  $("notice").textContent = message;
  $("notice").dataset.tone = tone;
}

function addActivity(title, detail, badge, receipt) {
  const log = $("activity-log");
  log.querySelector(".empty")?.remove();
  const row = document.createElement("div");
  row.className = "entry";
  const info = document.createElement("div");
  const heading = document.createElement("strong");
  heading.textContent = title;
  const description = document.createElement("p");
  description.className = "detail";
  description.textContent = detail;
  if (receipt) {
    const link = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "Transaction details";
    const hash = document.createElement("p");
    hash.textContent = receipt.transactionHash;
    link.append(summary, hash);
    description.append(link);
  }
  info.append(heading, description);
  const tag = document.createElement("span");
  tag.textContent = badge;
  tag.className = "detail";
  row.append(info, tag);
  log.prepend(row);
}

function request(method, params = []) {
  if (!provider) throw new Error("Open this page in the browser with the MetaMask extension installed.");
  return provider.request({ method, params });
}

function requireNetwork() {
  if (!account) throw new Error("Connect MetaMask first.");
  if (network !== chainId) throw new Error("Select Anvil Local (chain 31337) in MetaMask.");
}

function requireRole(role) {
  requireNetwork();
  if (!sameAddress(account, configs[role])) {
    throw new Error("Switch to the " + (role === "client" ? "Client" : "Freelancer") + " wallet in MetaMask.");
  }
}

function requireContract(key) {
  const address = configs[key];
  if (!isAddress(address)) throw new Error("Deploy " + deploymentNames[key] + " or enter its address in Wallet and contracts.");
  return address;
}

function renderWallet() {
  const role = sameAddress(account, configs.client) ? "Client"
    : sameAddress(account, configs.freelancer) ? "Freelancer"
    : account ? "Connected account" : "Disconnected";
  $("active").textContent = role;
  $("active-address").textContent = account ? short(account) : "MetaMask";
  $("network").textContent = account && network !== chainId ? "Switch to Anvil" : "Anvil Local";
  $("connect").textContent = account && network === chainId ? "Manage wallet" : "Connect MetaMask";
}

function short(value) {
  return value.slice(0, 6) + "…" + value.slice(-4);
}

async function refreshWallet() {
  [network, account] = await Promise.all([
    request("eth_chainId"),
    request("eth_accounts").then((accounts) => accounts[0] ?? "")
  ]);
  renderWallet();
}

async function switchNetwork() {
  if (await request("eth_chainId") === chainId) return;
  try { await request("wallet_switchEthereumChain", [{ chainId }]); }
  catch (error) {
    if (Number(error.code ?? error.data?.originalError?.code) !== 4902 &&
        Number(error.data?.originalError?.code) !== 4902) throw error;
    await request("wallet_addEthereumChain", [{
      chainId, chainName: "Anvil Local", rpcUrls: [rpcUrl],
      nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }
    }]);
    if (await request("eth_chainId") !== chainId) {
      await request("wallet_switchEthereumChain", [{ chainId }]);
    }
  }
}

async function connect() {
  const accounts = await request("eth_accounts");
  if (accounts.length && network === chainId) {
    await request("wallet_requestPermissions", [{ eth_accounts: {} }]);
  } else {
    await request("eth_requestAccounts");
  }
  await switchNetwork();
  await refreshWallet();
  await refreshBalances();
  notice("MetaMask is connected to Anvil Local.", "success");
}

async function refreshBalances() {
  if (!provider || !account || network !== chainId || !isAddress(configs.token)) {
    $("client-balance").textContent = "—";
    $("freelancer-balance").textContent = "—";
    return;
  }
  const token = configs.token;
  const balance = async (role) => {
    const [value] = await readWords(request, token, "MockUSDC", "balanceOf(address)", [configs[role]]);
    return formatToken(uint(value)) + " mUSDC";
  };
  const [client, freelancer] = await Promise.all([balance("client"), balance("freelancer")]);
  if (token === configs.token && network === chainId && account) {
    $("client-balance").textContent = client;
    $("freelancer-balance").textContent = freelancer;
  }
}

async function refreshVisuals() {
  try {
    await refreshBalances();
    $("setup-status").textContent = configs.token && configs.escrow && configs.testEscrow && configs.channel
      ? "Four contract addresses are configured." : "Deploy with the Client wallet or enter addresses from Remix.";
  } catch {
    $("client-balance").textContent = "—";
    $("freelancer-balance").textContent = "—";
    $("setup-status").textContent = "The configured MockUSDC is unavailable. Check the address or deploy on this Anvil session.";
  }
}

async function saveAddresses() {
  requireNetwork();
  const next = Object.fromEntries(Object.keys(defaults).map((name) => [name, $(name).value.trim()]));
  for (const name of Object.keys(next)) {
    if ((name === "client" || name === "freelancer" || next[name]) && !isAddress(next[name])) {
      throw new Error("Check the address for " + (deploymentNames[name] ?? name) + ".");
    }
  }
  if (sameAddress(next.client, next.freelancer)) throw new Error("Client and Freelancer must use different accounts.");
  if (!next.token && (next.escrow || next.testEscrow || next.channel)) {
    throw new Error("Enter the MockUSDC token address used by the payment contracts.");
  }
  if (next.token) {
    const [decimals] = await readWords(request, next.token, "MockUSDC", "decimals()");
    if (uint(decimals) !== 6n) throw new Error("MockUSDC must use six decimal places.");
  }
  for (const key of ["escrow", "testEscrow", "channel"]) {
    if (!next[key]) continue;
    const [token] = await readWords(request, next[key], deploymentNames[key], "stablecoin()");
    if (!sameAddress(addressFromWord(token), next.token)) {
      throw new Error(deploymentNames[key] + " points to a different token address.");
    }
    if (key !== "channel") {
      const [period] = await readWords(request, next[key], deploymentNames[key], "REVIEW_PERIOD()");
      if (uint(period) !== (key === "testEscrow" ? 10n : 604800n)) {
        throw new Error("Check the review period for " + deploymentNames[key] + ".");
      }
    }
  }
  setConfigs(next);
  renderWallet();
  resetBooking();
  resetChannel();
  notice("Contract addresses saved on this browser.", "success");
}

async function transact(title, detail, role, transaction) {
  requireRole(role);
  const from = account;
  const activeChain = await request("eth_chainId");
  if (activeChain !== chainId || from !== account) throw new Error("Check the active wallet and Anvil network.");
  notice("Confirm " + title.toLowerCase() + " in MetaMask.");
  const hash = await request("eth_sendTransaction", [{ ...transaction, from }]);
  notice("Waiting for confirmation in Anvil.");
  const receipt = await waitForReceipt(request, hash);
  addActivity(title, detail + " · Block " + Number(receipt.blockNumber), "On-chain", receipt);
  return receipt;
}

async function invoke(key, signature, args, role, title, detail) {
  return transact(title, detail, role, {
    to: requireContract(key),
    data: calldata(deploymentNames[key], signature, args)
  });
}

async function deployContracts() {
  requireRole("client");
  $("setup-status").textContent = "Approve each deployment in MetaMask. Confirmed addresses are saved as you go.";
  let token = "";
  for (const [key, name] of Object.entries(deploymentNames)) {
    const data = contractsData[name].bytecode + (key === "token" ? "" : addressWord(token));
    const receipt = await transact("Deploy " + name, "Client deployed " + name, "client", { data });
    if (!isAddress(receipt.contractAddress)) throw new Error("Could not find " + name + " in the deployment receipt.");
    if (key === "token") {
      token = receipt.contractAddress;
      setConfigs({ ...configs, token, escrow: "", testEscrow: "", channel: "" });
      resetBooking();
      resetChannel();
    } else {
      setConfigs({ ...configs, [key]: receipt.contractAddress });
    }
  }
  notice("All four contracts are deployed. You can start either payment demo.", "success");
}

async function sendEth() {
  await transact("Send test ETH", "Client sent 0.01 test ETH to Freelancer", "client", {
    to: configs.freelancer, value: quantity(10n ** 16n)
  });
  notice("Test ETH transfer confirmed.", "success");
}

async function approveAllowance(key, amount) {
  requireRole("client");
  const spender = requireContract(key);
  const [allowance] = await readWords(request, requireContract("token"), "MockUSDC", "allowance(address,address)", [
    configs.client, spender
  ]);
  if (uint(allowance) < amount) {
    await invoke("token", "approve(address,uint256)", [spender, amount], "client", "Approve token spending",
      "Client approved " + formatToken(amount) + " mUSDC for " + deploymentNames[key]);
  }
}

function creationId(receipt, topic, address) {
  const event = receipt.logs.find((log) => sameAddress(log.address, address) && log.topics[0] === topic);
  if (!event?.topics[1]) throw new Error("The transaction confirmed. Use Load to view the new record ID.");
  return BigInt(event.topics[1]).toString();
}

function currentBooking() {
  return { key: $("escrow-type").value, id: positiveInteger($("booking-id").value, "Booking ID") };
}

function currentChannel() {
  return positiveInteger($("channel-id").value, "Channel ID");
}

function stateTag(id, state) {
  $(id).textContent = state;
  $(id).dataset.state = state;
}

function resetBooking() {
  stateTag("booking-status", "No booking loaded");
  $("booking-detail").textContent = "Booking details will appear here.";
}

function resetChannel() {
  stateTag("channel-status", "No channel loaded");
  $("channel-detail").textContent = "Channel details will appear here.";
  showAuthorization();
}

function dateLabel(unixSeconds) {
  return new Date(Number(unixSeconds) * 1000).toLocaleString([], {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit"
  });
}

async function loadBooking() {
  requireNetwork();
  const { key, id } = currentBooking();
  const address = requireContract(key);
  const [booking, period] = await Promise.all([
    readWords(request, address, deploymentNames[key], "getBooking(uint256)", [id]),
    readWords(request, address, deploymentNames[key], "REVIEW_PERIOD()")
  ]);
  const status = ["Funded", "Submitted", "Released", "Refunded"][Number(uint(booking[6]))];
  const detail = ["Booking #" + id, formatToken(uint(booking[2])) + " mUSDC",
    "Work due " + dateLabel(uint(booking[3]))];
  if (status === "Submitted") detail.push("Claim available " + dateLabel(uint(booking[4]) + uint(period[0])));
  stateTag("booking-status", status);
  $("booking-detail").textContent = detail.join(" · ");
}

async function fund() {
  const { value: key } = $("escrow-type");
  const amount = tokenAmount($("booking-amount").value.trim());
  const duration = positiveInteger($("booking-duration").value, "Work deadline");
  if (amount === 0n) throw new Error("The booking amount must be greater than zero.");
  await approveAllowance(key, amount);
  const receipt = await invoke(key, "createBooking(address,uint256,uint256)", [configs.freelancer, amount, duration],
    "client", "Fund booking", "Client deposited " + formatToken(amount) + " mUSDC");
  $("booking-id").value = creationId(receipt, topics.BookingCreated, requireContract(key));
  await loadBooking();
  notice("Booking funded.", "success");
}

async function submitWork() {
  const { key, id } = currentBooking();
  const hash = $("work-hash").value.trim();
  if (!/^0x[0-9a-f]{64}$/i.test(hash) || BigInt(hash) === 0n) throw new Error("Enter a nonzero 32-byte work hash.");
  await invoke(key, "submitWork(uint256,bytes32)", [id, hash], "freelancer", "Submit work",
    "Freelancer submitted work for booking #" + id);
  await loadBooking();
  notice("Work submitted.", "success");
}

async function completeBooking(method, role, title) {
  const { key, id } = currentBooking();
  await invoke(key, method + "(uint256)", [id], role, title,
    (role === "client" ? "Client" : "Freelancer") + " called " + method + " for booking #" + id);
  await loadBooking();
  notice(title + " confirmed.", "success");
}

function authKey(id) {
  return [chainId, configs.channel?.toLowerCase(), id].join(":");
}

function showAuthorization() {
  const id = $("channel-id").value;
  const auth = signatures[authKey(id)];
  $("authorization").textContent = auth
    ? "Signed authorization saved · " + formatToken(auth.amount) + " mUSDC · Client " + short(auth.client)
    : "No off-chain authorization saved for this channel.";
}

async function loadChannel() {
  requireNetwork();
  const id = currentChannel();
  const data = await readWords(request, requireContract("channel"), "PaymentChannel", "getChannel(uint256)", [id]);
  const status = ["Open", "Closed", "Refunded"][Number(uint(data[5]))];
  const deposit = uint(data[2]);
  const paid = uint(data[4]);
  const detail = ["Channel #" + id, formatToken(deposit) + " mUSDC deposit"];
  if (status === "Open") detail.push("Expires " + dateLabel(uint(data[3])));
  if (status === "Closed") detail.push(formatToken(paid) + " paid to Freelancer", formatToken(deposit - paid) + " returned to Client");
  if (status === "Refunded") detail.push(formatToken(deposit) + " returned to Client");
  stateTag("channel-status", status);
  $("channel-detail").textContent = detail.join(" · ");
  showAuthorization();
}

async function openChannel() {
  const amount = tokenAmount($("channel-deposit").value.trim());
  const duration = positiveInteger($("channel-duration").value, "Channel expiry");
  if (amount === 0n) throw new Error("The channel deposit must be greater than zero.");
  await approveAllowance("channel", amount);
  const receipt = await invoke("channel", "openChannel(address,uint256,uint256)", [configs.freelancer, amount, duration],
    "client", "Open channel", "Client deposited " + formatToken(amount) + " mUSDC");
  $("channel-id").value = creationId(receipt, topics.ChannelOpened, requireContract("channel"));
  await loadChannel();
  notice("Payment channel opened.", "success");
}

async function verifyAuthorization(address, id, amount, signature) {
  const [valid] = await readWords(request, address, "PaymentChannel", "verifySignature(uint256,uint256,bytes)", [id, amount, signature]);
  if (uint(valid) !== 1n) throw new Error("The signature did not verify for this Client, channel and amount.");
}

async function signAuthorization() {
  requireRole("client");
  const id = currentChannel();
  const amount = tokenAmount($("channel-amount").value.trim());
  const address = requireContract("channel");
  const [channel, [hash]] = await Promise.all([
    readWords(request, address, "PaymentChannel", "getChannel(uint256)", [id]),
    readWords(request, address, "PaymentChannel", "getMessageHash(uint256,uint256)", [id, amount])
  ]);
  const signer = addressFromWord(channel[0]);
  if (!sameAddress(signer, account) || uint(channel[5]) !== 0n) throw new Error("Switch to the Client who owns this open channel.");
  if (amount > uint(channel[2])) throw new Error("The authorization exceeds the channel deposit.");
  notice("Sign the off-chain payment authorization in MetaMask.");
  const signature = await request("personal_sign", ["0x" + hash, signer]);
  await verifyAuthorization(address, id, amount, signature);
  signatures[authKey(id)] = { amount: amount.toString(), signature, client: signer };
  localStorage.setItem(signatureKey, JSON.stringify(signatures));
  addActivity("Sign authorization", "Client authorized a cumulative " + formatToken(amount) + " mUSDC for channel #" + id, "Off-chain");
  showAuthorization();
  notice("Client signature verified. Switch to Freelancer to settle.", "success");
}

async function settleChannel() {
  requireRole("freelancer");
  const id = currentChannel();
  const auth = signatures[authKey(id)];
  if (!auth) throw new Error("Sign a Client authorization for this channel first.");
  await verifyAuthorization(requireContract("channel"), id, auth.amount, auth.signature);
  await invoke("channel", "closeChannel(uint256,uint256,bytes)", [id, auth.amount, auth.signature],
    "freelancer", "Settle signed payment", "Freelancer settled " + formatToken(auth.amount) + " mUSDC for channel #" + id);
  await loadChannel();
  notice("Recurring payment settled.", "success");
}

async function refundChannel() {
  const id = currentChannel();
  await invoke("channel", "refundExpiredChannel(uint256)", [id], "client", "Refund expired channel",
    "Client recovered the deposit for channel #" + id);
  await loadChannel();
  notice("Channel deposit refunded.", "success");
}

const actions = {
  connect, save: saveAddresses, deploy: deployContracts, sendEth,
  fund, loadBooking, submitWork,
  approveWork: () => completeBooking("approveWork", "client", "Approve & release"),
  claimPayment: () => completeBooking("claimPayment", "freelancer", "Claim after review"),
  refundClient: () => completeBooking("refundClient", "client", "Refund missed deadline"),
  openChannel, loadChannel, sign: signAuthorization, settle: settleChannel, refundChannel,
  refresh: async () => { requireNetwork(); await refreshBalances(); notice("Balances refreshed.", "success"); }
};

function errorMessage(error) {
  if (Number(error?.code) === 4001) return "You declined the request in MetaMask.";
  return error?.data?.originalError?.message ?? error?.data?.message ?? error?.message ?? "The action failed.";
}

async function run(action) {
  if (busy) return;
  busy = true;
  const buttons = Array.from(document.querySelectorAll("[data-action]"));
  for (const button of buttons) button.disabled = true;
  try { await actions[action](); }
  catch (error) { notice(errorMessage(error), "error"); }
  finally {
    busy = false;
    for (const button of buttons) button.disabled = false;
    await refreshVisuals();
  }
}

function selectTab(selected, focus = false) {
  for (const name of ["booking", "channel"]) {
    const isSelected = name === selected;
    const tab = $(name + "-tab");
    tab.setAttribute("aria-selected", isSelected);
    tab.tabIndex = isSelected ? 0 : -1;
    $(name + "-panel").hidden = !isSelected;
  }
  if (focus) $(selected + "-tab").focus();
}

for (const name of ["booking", "channel"]) {
  const tab = $(name + "-tab");
  tab.addEventListener("click", () => selectTab(name));
  tab.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    selectTab(event.key === "Home" ? "booking" : event.key === "End" ? "channel" : name === "booking" ? "channel" : "booking", true);
  });
}
document.querySelectorAll("[data-action]").forEach((button) => {
  button.addEventListener("click", () => run(button.dataset.action));
});
$("escrow-type").addEventListener("change", resetBooking);
$("booking-id").addEventListener("input", resetBooking);
$("channel-id").addEventListener("input", resetChannel);
fillConfigFields();
if (provider) {
  const update = async () => {
    try { await refreshWallet(); await refreshVisuals(); }
    catch (error) { if (!busy) notice(errorMessage(error), "error"); }
  };
  provider.on?.("accountsChanged", update);
  provider.on?.("chainChanged", update);
  update();
} else {
  notice("Open this page in Chrome with MetaMask installed to connect to Anvil Local.");
}
