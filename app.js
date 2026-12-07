import { contractsData, topics } from "./contracts-data.js";
import {
  addressFromWord, addressWord, calldata, chainId, formatGasFee, formatToken, isAddress,
  positiveInteger, quantity, readWords, rpcUrl, sameAddress, tokenAmount, uint, waitForReceipt
} from "./chain.js?v=451fce50db55";

const $ = (id) => document.getElementById(id);
const configKey = "intandem.demo.config.v1";
const signatureKey = "intandem.demo.signatures.v1";
const channelNamePrefix = "intandem.demo.channelName.v1:";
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
const roleNames = { client: "Client", freelancer: "Freelancer" };
const actionButtons = Object.fromEntries(Array.from(document.querySelectorAll("[data-action]"),
  (button) => [button.dataset.action, button]));
const profileButtons = document.querySelectorAll(".profile");
const walletSetup = $("wallet-setup");
const noticeToast = $("notice-toast");
const noticeText = $("notice");
const noticeMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const openDialogs = [];
const settingsTrigger = $("settings-trigger");
const channelNameTrigger = $("channel-name-trigger");
const channelNameDialog = $("channel-name-dialog");
const channelFinder = $("channel-find");
const channelSearch = $("channel-id");
const channelArchiveDialog = $("channel-archive-dialog");
const channelHistoryToggle = $("channel-history-toggle");
const channelHistoryList = $("channel-history-list");
let profile = "client";
let accounts = [];
let network = "";
let busy = false;
let noticeTimer;
let noticeAnimation;
let pendingProfile;
let bookingRecord;
let channelRecord;
let archivedChannel;
let channelBeingNamed;
let listedChannels;
let renderedAuthorization;
let renderedWork;
let channelHistoryRequest = 0;
let blockTimestamp = 0n;
let clockReadAt = 0;

function load(key) {
  try { return JSON.parse(localStorage.getItem(key) || "{}") ?? {}; }
  catch { return {}; }
}

function setConfigs(next) {
  configs = next;
  localStorage.setItem(configKey, JSON.stringify(configs));
  fillConfigFields();
  resetChannelHistory();
}

function fillConfigFields() {
  for (const name of Object.keys(defaults)) $(name).value = configs[name] ?? "";
}

function setNotice(element, message, tone = "") {
  element.textContent = message;
  element.dataset.tone = tone;
  element.hidden = !message;
}

function placeNotice() {
  // A popover enters the top layer without taking focus from its modal dialog.
  const host = openDialogs.findLast((dialog) => dialog.open) ?? document.body;
  if (noticeToast.parentElement === host) return;
  if (!noticeToast.hidden) noticeToast.hidePopover?.();
  host.append(noticeToast);
  if (!noticeToast.hidden) noticeToast.showPopover?.();
}

function showDialog(dialog) {
  dialog.showModal();
  openDialogs.push(dialog);
  placeNotice();
  dialog.addEventListener("close", () => {
    openDialogs.splice(openDialogs.indexOf(dialog), 1);
    placeNotice();
  }, { once: true });
}

function hideNotice() {
  noticeToast.hidePopover?.();
  noticeToast.hidden = true;
  noticeText.textContent = "";
  noticeAnimation?.cancel();
  noticeAnimation = undefined;
}

function dismissNotice() {
  if (noticeToast.hidden) return;
  if (noticeMotion.matches) {
    hideNotice();
    return;
  }

  const { opacity, transform } = window.getComputedStyle(noticeText);
  noticeAnimation?.cancel();
  const exit = noticeText.animate([
    { opacity: Number(opacity), transform },
    { opacity: 0, transform: "translateY(24px)" }
  ], { duration: 230, easing: "ease-in", fill: "forwards" });
  noticeAnimation = exit;
  exit.onfinish = () => {
    if (noticeAnimation === exit) hideNotice();
  };
}

function notice(message, tone = "") {
  window.clearTimeout(noticeTimer);
  if (!message) {
    dismissNotice();
    return;
  }

  noticeAnimation?.cancel();
  placeNotice();
  if (noticeToast.hidden) {
    noticeToast.hidden = false;
    noticeToast.showPopover?.();
  }
  noticeText.dataset.tone = tone;
  noticeText.textContent = message;
  if (!noticeMotion.matches) {
    noticeAnimation = noticeText.animate([
      { opacity: 0, transform: "translateY(32px)", easing: "ease-out" },
      { offset: .48, opacity: 1, transform: "translateY(1px)" },
      { offset: .60, opacity: 1, transform: "translateY(-4px)", easing: "ease-in-out" },
      { offset: .81, opacity: 1, transform: "translateY(1px)", easing: "ease-in-out" },
      { opacity: 1, transform: "translateY(0)" }
    ], { duration: 500 });
  }
  noticeTimer = window.setTimeout(dismissNotice, 10_000);
}

function showWalletSetup() {
  if (busy || walletSetup.open) return;
  showDialog(walletSetup);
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
  const gas = document.createElement("p");
  gas.className = "detail";
  gas.textContent = "No gas fee";
  if (receipt) {
    const fee = formatGasFee(receipt);
    gas.textContent = fee === null ? "Gas fee unavailable" : "Gas fee · " + fee + " test ETH";
    const link = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "Transaction details";
    const hash = document.createElement("p");
    hash.textContent = receipt.transactionHash;
    link.append(summary, hash);
    info.append(link);
  }
  info.prepend(heading, description, gas);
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
  if (!accounts.length) throw new Error("Connect MetaMask first.");
  if (network !== chainId) throw new Error("Select Anvil Local (chain 31337) in MetaMask.");
}

function hasRole(role) {
  return accounts.some((address) => sameAddress(address, configs[role]));
}

function requireRole(role) {
  requireNetwork();
  if (!hasRole(role)) {
    throw new Error("Connect the " + roleNames[role] + " demo wallet in MetaMask.");
  }
  return configs[role];
}

function requireContract(key) {
  const address = configs[key];
  if (!isAddress(address)) throw new Error("Deploy " + deploymentNames[key] + " or enter its address in Wallet and contract setup.");
  return address;
}

async function checkMockUSDC(address) {
  const [decimals] = await readWords(request, address, "MockUSDC", "decimals()");
  if (uint(decimals) !== 6n) throw new Error("MockUSDC must use six decimal places.");
}

function renderWallet() {
  const wrongNetwork = accounts.length > 0 && network !== chainId;
  const bothConnected = hasRole("client") && hasRole("freelancer");
  $("network").textContent = wrongNetwork ? "Switch to Anvil" : "Anvil Local";
  $("network").dataset.tone = wrongNetwork ? "warning" : "";
  $("connection").textContent = wrongNetwork ? "Wrong network"
    : bothConnected ? "Connected" : accounts.length ? "Accounts needed" : "Disconnected";
  $("connection").dataset.tone = bothConnected && !wrongNetwork ? "success" : "";
  $("connect").textContent = wrongNetwork ? "Switch to Anvil" : accounts.length ? "Manage MetaMask accounts" : "Connect MetaMask";
  document.querySelector(".wallet").dataset.ready = bothConnected && !wrongNetwork;
  for (const role of Object.keys(roleNames)) {
    $(role + "-wallet").textContent = hasRole(role) ? short(configs[role]) : "Not connected";
  }
  $("wallet-hint").textContent = wrongNetwork ? "Use Anvil Local (chain 31337)."
    : bothConnected ? "" : "Connect both demo accounts in MetaMask.";
  renderControls();
}

function short(value) {
  return value.slice(0, 6) + "…" + value.slice(-4);
}

async function refreshWallet() {
  const [nextNetwork, nextAccounts] = await Promise.all([request("eth_chainId"), request("eth_accounts")]);
  if (nextNetwork !== network && network) {
    blockTimestamp = 0n;
    resetBooking();
    resetChannel();
    resetChannelHistory();
  }
  network = nextNetwork;
  accounts = nextAccounts;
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
  const connected = await request("eth_accounts");
  if (connected.length && network === chainId) {
    await request("wallet_requestPermissions", [{ eth_accounts: {} }]);
  } else if (!connected.length) {
    await request("eth_requestAccounts");
  }
  await switchNetwork();
  await refreshWallet();
  if (hasRole("client") && hasRole("freelancer")) {
    notice("Both demo wallets are connected. Switch roles with the profile circles.", "success");
  } else {
    notice("Open Manage MetaMask accounts and give this site access to both demo wallets.");
  }
}

async function refreshBalances() {
  if (!accounts.length || network !== chainId || !isAddress(configs.token)) {
    showBalances("—", "—");
    return;
  }
  const current = configs;
  const balance = async (role) => {
    const [value] = await readWords(request, current.token, "MockUSDC", "balanceOf(address)", [current[role]]);
    return formatToken(uint(value));
  };
  const [client, freelancer] = await Promise.all([balance("client"), balance("freelancer")]);
  if (current === configs && network === chainId && accounts.length) {
    showBalances(client, freelancer);
  }
}

function showBalances(client, freelancer) {
  $("client-balance").textContent = client;
  $("freelancer-balance").textContent = freelancer;
  $("hero-balance").textContent = $(profile + "-balance").textContent;
}

async function refreshVisuals() {
  try {
    await refreshBalances();
    $("setup-status").textContent = accounts.length && network === chainId &&
        configs.token && configs.escrow && configs.testEscrow && configs.channel
      ? "Contracts configured" : "Deploy or enter demo contract addresses";
  } catch {
    showBalances("—", "—");
    $("setup-status").textContent = "Deploy contracts on this Anvil session";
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
  if (next.token) await checkMockUSDC(next.token);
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
  const from = requireRole(role);
  if (await request("eth_chainId") !== chainId || !sameAddress(from, requireRole(role))) {
    throw new Error("Check the selected demo wallet and Anvil network.");
  }
  notice("Confirm " + title.toLowerCase() + " in MetaMask.");
  const hash = await request("eth_sendTransaction", [{ ...transaction, from }]);
  notice("Waiting for confirmation in Anvil.");
  const receipt = await waitForReceipt(request, hash);
  const block = Number(receipt.blockNumber);
  if (BigInt(receipt.status) !== 1n) {
    addActivity(title, "Block " + block, "Reverted", receipt);
    throw new Error("The transaction reverted in block " + block + ".");
  }
  addActivity(title, detail + " · Block " + block, "On-chain", receipt);
  return receipt;
}

async function invoke(key, signature, args, role, title, detail) {
  return transact(title, detail, role, {
    to: requireContract(key),
    data: calldata(deploymentNames[key], signature, args)
  });
}

async function deployContract(key, token) {
  const name = deploymentNames[key];
  const data = contractsData[name].bytecode + (key === "token" ? "" : addressWord(token));
  const receipt = await transact("Deploy " + name, "Client deployed " + name, "client", { data });
  if (!isAddress(receipt.contractAddress)) throw new Error("Could not find " + name + " in the deployment receipt.");
  return receipt.contractAddress;
}

async function deployContracts() {
  requireRole("client");
  $("setup-status").textContent = "Approve each deployment in MetaMask. Confirmed addresses are saved as you go.";
  let token = "";
  for (const key of Object.keys(deploymentNames)) {
    const address = await deployContract(key, token);
    if (key === "token") {
      token = address;
      setConfigs({ ...configs, token, escrow: "", testEscrow: "", channel: "" });
      resetBooking();
      resetChannel();
    } else {
      setConfigs({ ...configs, [key]: address });
    }
  }
  notice("All four contracts are deployed. You can start either payment demo.", "success");
}

async function deployPaymentChannel() {
  requireRole("client");
  const token = requireContract("token");
  await checkMockUSDC(token);
  const channel = await deployContract("channel", token);
  setConfigs({ ...configs, channel });
  resetChannel();
  notice("Payment channel contract deployed. You can now open a payment channel.", "success");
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
  if (!channelRecord) throw new Error("Choose an open channel first.");
  return channelRecord.id;
}

function stateTag(id, state) {
  if ($(id).dataset.state === state) return;
  $(id).textContent = state;
  $(id).dataset.state = state;
}

function resetBooking() {
  bookingRecord = undefined;
  renderBooking();
}

function resetChannel() {
  channelRecord = undefined;
  renderChannel();
  markLoadedChannel();
}

function dateLabel(unixSeconds) {
  const date = new Date(Number(unixSeconds) * 1000);
  if (!Number.isFinite(date.getTime())) return "at timestamp " + unixSeconds;
  return date.toLocaleString([], {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit"
  });
}

async function refreshClock() {
  const block = await request("eth_getBlockByNumber", ["latest", false]);
  if (block?.timestamp && network === chainId) {
    const timestamp = BigInt(block.timestamp);
    if (timestamp !== blockTimestamp) {
      blockTimestamp = timestamp;
      clockReadAt = Date.now();
    }
  }
}

async function loadBooking() {
  requireNetwork();
  const { key, id } = currentBooking();
  const address = requireContract(key);
  resetBooking();
  const [booking, period] = await Promise.all([
    readWords(request, address, deploymentNames[key], "getBooking(uint256)", [id]),
    readWords(request, address, deploymentNames[key], "REVIEW_PERIOD()"),
    refreshClock()
  ]);
  if (network !== chainId) return;
  bookingRecord = {
    id, client: addressFromWord(booking[0]), freelancer: addressFromWord(booking[1]),
    amount: uint(booking[2]), deadline: uint(booking[3]), claimTime: uint(booking[4]) + uint(period[0]),
    status: ["Funded", "Submitted", "Released", "Refunded"][Number(uint(booking[6]))]
  };
  renderBooking();
}

async function fund() {
  const { value: key } = $("booking-escrow");
  const amount = tokenAmount($("booking-amount").value.trim());
  const duration = positiveInteger($("booking-duration").value, "Work deadline");
  if (amount === 0n) throw new Error("The booking amount must be greater than zero.");
  await approveAllowance(key, amount);
  const receipt = await invoke(key, "createBooking(address,uint256,uint256)", [configs.freelancer, amount, duration],
    "client", "Fund booking", "Client deposited " + formatToken(amount) + " mUSDC");
  $("booking-id").value = creationId(receipt, topics.BookingCreated, requireContract(key));
  $("escrow-type").value = key;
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
  notice("Work submitted. Switch to Client to release the payment.", "success");
}

async function completeBooking(method, role, title) {
  const { key, id } = currentBooking();
  await invoke(key, method + "(uint256)", [id], role, title,
    roleNames[role] + " · Booking #" + id);
  await loadBooking();
  notice(title + " confirmed.", "success");
}

function authKey(id) {
  return [chainId, configs.channel?.toLowerCase(), id].join(":");
}

function channelAuthorizations(saved, client) {
  if (!sameAddress(saved?.client, client)) return [];
  return saved.history ?? (saved.signature ? [saved] : []);
}

function currentAuthorization() {
  if (!channelRecord) return;
  return channelAuthorizations(signatures[authKey(channelRecord.id)], channelRecord.client).at(-1);
}

function authorizationHistoryForSigning(key, client, expectedTotal) {
  signatures = load(signatureKey);
  const history = channelAuthorizations(signatures[key], client);
  if (BigInt(history.at(-1)?.amount ?? 0) !== expectedTotal) {
    throw new Error("The signed total changed. Review the updated total before authorizing another payment.");
  }
  return history;
}

async function readChannel(address, id) {
  const data = await readWords(request, address, "PaymentChannel", "getChannel(uint256)", [id]);
  return {
    id, client: addressFromWord(data[0]), freelancer: addressFromWord(data[1]),
    deposit: uint(data[2]), expiry: uint(data[3]), paid: uint(data[4]),
    status: ["Open", "Closed", "Refunded"][Number(uint(data[5]))]
  };
}

async function loadChannel(id = currentChannel(), previewArchive = false) {
  requireNetwork();
  const address = requireContract("channel");
  const [record] = await Promise.all([readChannel(address, id), refreshClock()]);
  if (network !== chainId || !sameAddress(configs.channel, address)) {
    throw new Error("The Anvil connection changed. Try loading the channel again.");
  }
  if (!record.status || record.client === "0x" + "0".repeat(40)) {
    throw new Error("Channel #" + id + " could not be found.");
  }
  if (record.status === "Open") {
    channelRecord = record;
    renderChannel();
    markLoadedChannel();
  } else {
    if (channelRecord?.id === id) {
      rememberChannel(record);
      resetChannel();
      revealChannelArchive();
    }
    if (previewArchive) {
      archivedChannel = record;
      renderArchivedChannel();
      showDialog(channelArchiveDialog);
    }
  }
  return record;
}

async function selectChannel(id) {
  const query = channelSearch.value.trim().replace(/^#/, "");
  const record = await loadChannel(id ?? positiveInteger(query, "Channel ID"), true);
  if (record.status !== "Open") return;
  $("channel-create").open = false;
  channelFinder.open = false;
  $("manage-channel-title").focus();
}

function channelDetails(record) {
  const detail = [formatToken(record.deposit) + " mUSDC deposit"];
  if (record.status === "Open") detail.push("Expires " + dateLabel(record.expiry));
  if (record.status === "Closed") detail.push(formatToken(record.paid) + " mUSDC paid", formatToken(record.deposit - record.paid) + " mUSDC returned");
  if (record.status === "Refunded") detail.push("Deposit returned to Client");
  return detail.join(" · ");
}

function setChannelHistoryStatus(message) {
  setText("channel-history-status", message);
  $("channel-history-status").hidden = !message;
}

function markLoadedChannel() {
  for (const list of [$("channel-open-list"), channelHistoryList]) {
    for (const button of list.querySelectorAll("button")) {
      button.setAttribute("aria-current", button.dataset.channelId === channelRecord?.id.toString());
      button.disabled = actionButtons.loadChannel.disabled;
    }
  }
  actionButtons.loadChannel.hidden = !/^#?[0-9]+$/.test(channelSearch.value.trim());
}

function channelListRow(record, name) {
  const row = document.createElement("li");
  const button = document.createElement("button");
  const details = document.createElement("span");
  const title = document.createElement("strong");
  const summary = document.createElement("span");
  const status = document.createElement("span");
  button.type = "button";
  button.className = "channel-history-record";
  button.dataset.channelId = record.id.toString();
  const label = "Channel #" + record.id;
  title.textContent = name || label;
  summary.className = "detail";
  summary.textContent = (name ? label + " · " : "") + channelDetails(record);
  status.className = "tag";
  status.textContent = record.status === "Open" && chainNow() > record.expiry ? "Expired" : record.status;
  if (record.status !== "Open") button.setAttribute("aria-haspopup", "dialog");
  details.append(title, summary);
  button.append(details, status);
  button.addEventListener("click", () => run("loadChannel", record.id));
  row.append(button);
  return row;
}

function renderChannelHistory() {
  const query = channelSearch.value.trim().toLowerCase();
  const idQuery = query.replace(/^#/, "").replace(/^0+(?=\d)/, "");
  const open = [];
  const archived = [];
  for (const record of listedChannels ?? []) {
    const name = channelName(record);
    if (query && !name.toLowerCase().includes(query) && record.id.toString() !== idQuery) continue;
    const list = record.status === "Open" ? open : archived;
    list.push(channelListRow(record, name));
  }
  $("channel-open-list").replaceChildren(...open);
  channelHistoryList.replaceChildren(...archived);
  recordHint("channel-open-empty", listedChannels && !open.length
    ? (query ? "No matching open channels." : "No open channels.") : "");
  recordHint("channel-archive-empty", listedChannels && !archived.length
    ? (query ? "No matching archived channels." : "No archived channels yet.") : "");
  if (query && archived.length) setChannelHistoryExpanded(true);
  $("channel-archive-count").hidden = !archived.length;
  setText("channel-archive-count", String(archived.length));
  markLoadedChannel();
}

async function refreshChannelHistory() {
  if (!channelFinder.open || $("channel-panel").hidden || !isAddress(configs.channel)) return;
  const requestId = ++channelHistoryRequest;
  const { channel: address, client, freelancer } = configs;
  if (!listedChannels) setChannelHistoryStatus("Loading channels…");
  try {
    requireNetwork();
    const [count] = await readWords(request, address, "PaymentChannel", "channelCount()");
    const records = [];
    for (let last = uint(count); last > 0n; last -= 8n) {
      if (requestId !== channelHistoryRequest) return;
      const size = Number(last < 8n ? last : 8n);
      const batch = await Promise.all(Array.from({ length: size }, (_, index) => readChannel(address, last - BigInt(index))));
      records.push(...batch.filter((record) => record.status && sameAddress(record.client, client) && sameAddress(record.freelancer, freelancer)));
    }
    if (requestId !== channelHistoryRequest) return;
    listedChannels = records;
    renderChannelHistory();
    setChannelHistoryStatus("");
  } catch (error) {
    if (requestId !== channelHistoryRequest) return;
    setChannelHistoryStatus("Could not load channels. " + errorMessage(error));
  }
}

function setChannelHistoryExpanded(expanded) {
  if (channelHistoryToggle.getAttribute("aria-expanded") === String(expanded)) return;
  channelHistoryToggle.setAttribute("aria-expanded", expanded);
  const panel = $("channel-history-panel");
  panel.setAttribute("aria-hidden", !expanded);
  panel.inert = !expanded;
}

function resetChannelHistory() {
  channelHistoryRequest++;
  listedChannels = undefined;
  if (channelArchiveDialog.open) channelArchiveDialog.close();
  archivedChannel = undefined;
  setChannelHistoryExpanded(false);
  setChannelHistoryStatus("");
  renderChannelHistory();
}

function revealChannelArchive() {
  $("channel-create").open = false;
  channelFinder.open = true;
  channelSearch.value = "";
  setChannelHistoryExpanded(true);
  renderChannelHistory();
}

function rememberChannel(record) {
  channelHistoryRequest++;
  setChannelHistoryStatus("");
  const others = (listedChannels ?? []).filter((item) => item.id !== record.id);
  listedChannels = [record, ...others].sort((left, right) => left.id > right.id ? -1 : 1);
}

function finishChannel(record, status, paid) {
  if (channelRecord !== record) return;
  rememberChannel({ ...record, status, paid });
  resetChannel();
  revealChannelArchive();
  channelHistoryToggle.focus();
}

async function openChannel() {
  const nameInput = $("new-channel-name");
  const name = readChannelName(nameInput);
  const amount = tokenAmount($("channel-deposit").value.trim());
  const duration = positiveInteger($("channel-duration").value, "Channel expiry");
  if (amount === 0n) throw new Error("The channel deposit must be greater than zero.");
  await approveAllowance("channel", amount);
  const receipt = await invoke("channel", "openChannel(address,uint256,uint256)", [configs.freelancer, amount, duration],
    "client", "Open channel", "Client deposited " + formatToken(amount) + " mUSDC");
  const id = BigInt(creationId(receipt, topics.ChannelOpened, requireContract("channel")));
  const record = await loadChannel(id);
  if (name) {
    try {
      saveChannelName(record, name);
      renderChannel();
    } catch {
      notice("Channel #" + id + " opened. The name could not be saved in this browser.", "error");
      return;
    }
  }
  nameInput.value = "";
  notice("Payment channel opened.", "success");
}

async function verifyAuthorization(address, id, amount, signature) {
  const [valid] = await readWords(request, address, "PaymentChannel", "verifySignature(uint256,uint256,bytes)", [id, amount, signature]);
  if (uint(valid) !== 1n) throw new Error("The signature did not verify for this Client, channel and amount.");
}

function channelIdentity(record) {
  return [authKey(record.id), record.client, record.freelancer, record.deposit, record.expiry].join(":");
}

function channelNameKey(record) {
  return channelNamePrefix + channelIdentity(record);
}

function channelName(record) {
  try { return localStorage.getItem(channelNameKey(record)) ?? ""; }
  catch { return ""; }
}

function readChannelName(input) {
  const name = input.value.trim();
  if (name.length > input.maxLength) {
    throw new Error("Use " + input.maxLength + " characters or fewer.");
  }
  return name;
}

function saveChannelName(record, name) {
  const key = channelNameKey(record);
  if (name) localStorage.setItem(key, name);
  else localStorage.removeItem(key);
}

function canNameChannel(record) {
  return record && profile === "client" && sameAddress(record.client, configs.client);
}

function showChannelNameDialog(record) {
  if (busy || channelNameDialog.open || !canNameChannel(record)) return;
  channelBeingNamed = record;
  $("channel-name-edit").value = channelName(record);
  setNotice($("channel-name-error"), "");
  showDialog(channelNameDialog);
}

function channelWork(saved, record) {
  return saved?.work?.channel === channelIdentity(record) ? saved.work.submissions : [];
}

function pendingChannelWork(saved, record, id) {
  const submitted = channelWork(saved, record).some((work) => work.id === id);
  const approved = channelAuthorizations(saved, record.client).some((auth) => auth.submissionId === id);
  if (!submitted || approved) throw new Error("This submission is no longer pending. Choose another submission.");
}

function saveChannelEntry(key, entry) {
  const next = { ...signatures, [key]: entry };
  localStorage.setItem(signatureKey, JSON.stringify(next));
  signatures = next;
}

function withChannelStorage(update) {
  return navigator.locks ? navigator.locks.request(signatureKey, update) : update();
}

async function submitChannelWork() {
  const freelancer = requireRole("freelancer");
  const id = currentChannel();
  const address = requireContract("channel");
  const key = authKey(id);
  const input = $("channel-work-reference");
  const reference = input.value.trim();
  if (!reference || reference.length > input.maxLength) {
    throw new Error("Enter a work reference within " + input.maxLength + " characters.");
  }

  await withChannelStorage(async () => {
    const record = await readChannel(address, id);
    if (!sameAddress(record.freelancer, freelancer) || record.status !== "Open" || chainNow() > record.expiry) {
      throw new Error("Load an open, unexpired channel assigned to the demo Freelancer.");
    }
    signatures = load(signatureKey);
    const saved = signatures[key];
    const submissions = channelWork(saved, record);
    const submission = { id: window.crypto.randomUUID(), reference, submittedAt: Date.now() };
    saveChannelEntry(key, {
      ...saved,
      work: { channel: channelIdentity(record), submissions: [...submissions, submission] }
    });
  });

  input.value = "";
  addActivity("Submit recurring work", "Freelancer submitted work for channel #" + id, "Off-chain");
  renderChannel();
  notice("Work submitted for Client approval.", "success");
}

async function signAuthorization() {
  const client = requireRole("client");
  const id = currentChannel();
  const added = tokenAmount($("channel-amount").value.trim());
  if (added === 0n) throw new Error("Enter a payment amount greater than zero.");
  const address = requireContract("channel");
  const key = authKey(id);
  const previousTotal = BigInt(currentAuthorization()?.amount ?? 0);
  const total = previousTotal + added;
  const selection = $("channel-work-selection");
  const submissionId = selection.value;
  if (selection.required && !submissionId) throw new Error("Select the work you want to approve.");

  await withChannelStorage(async () => {
    const record = await readChannel(address, id);
    if (!sameAddress(record.client, client) || record.status !== "Open" || chainNow() > record.expiry) {
      throw new Error("Load an open, unexpired channel owned by the demo Client.");
    }
    authorizationHistoryForSigning(key, client, previousTotal);
    if (submissionId) pendingChannelWork(signatures[key], record, submissionId);
    if (total > record.deposit) {
      const remaining = record.deposit > previousTotal ? record.deposit - previousTotal : 0n;
      throw new Error("Only " + formatToken(remaining) + " mUSDC remains available to authorize.");
    }

    const [hash] = await readWords(request, address, "PaymentChannel", "getMessageHash(uint256,uint256)", [id, total]);
    notice("Sign the new authorized total of " + formatToken(total) + " mUSDC in MetaMask.");
    const signature = await request("personal_sign", ["0x" + hash, client]);
    await verifyAuthorization(address, id, total, signature);

    const history = authorizationHistoryForSigning(key, client, previousTotal);
    if (submissionId) pendingChannelWork(signatures[key], record, submissionId);
    const authorization = {
      amount: total.toString(), paymentAmount: added.toString(), signature, client, signedAt: Date.now(),
      ...(submissionId ? { submissionId } : {})
    };
    const work = signatures[key]?.work;
    saveChannelEntry(key, { ...authorization, history: [...history, authorization], ...(work ? { work } : {}) });
  });

  const addedLabel = formatToken(added) + " mUSDC";
  const totalLabel = formatToken(total) + " mUSDC";
  $("channel-amount").value = "";
  addActivity(submissionId ? "Approve recurring work" : "Sign authorization",
    "Client added " + addedLabel + " to channel #" + id + " · " + totalLabel + " total", "Off-chain");
  renderChannel();
  notice((submissionId ? "Work approved and payment authorized." : "Payment authorized.") +
    " Total available to settle is " + totalLabel + ".", "success");
}

async function settleChannel() {
  requireRole("freelancer");
  const id = currentChannel();
  const record = channelRecord;
  const auth = currentAuthorization();
  if (!auth) throw new Error("Sign a Client authorization for this channel first.");
  await verifyAuthorization(requireContract("channel"), id, auth.amount, auth.signature);
  await invoke("channel", "closeChannel(uint256,uint256,bytes)", [id, auth.amount, auth.signature],
    "freelancer", "Settle signed payment", "Freelancer settled " + formatToken(auth.amount) + " mUSDC for channel #" + id);
  finishChannel(record, "Closed", BigInt(auth.amount));
  notice("Payment settled. Channel #" + id + " moved to Archived.", "success");
}

function confirmSettlement() {
  if (busy || actionButtons.settle.disabled || $("settlement-dialog")?.open) return;
  const record = channelRecord;
  const auth = currentAuthorization();
  if (!record || !auth) return;
  const payout = BigInt(auth.amount);
  const remainder = record.deposit - payout;
  if (remainder < 0n) {
    notice("The signed total exceeds the channel deposit. Load the channel again.", "error");
    return;
  }
  const dialog = $("settlement-dialog");
  const payoutLabel = formatToken(payout) + " mUSDC";
  const refundLabel = formatToken(remainder) + " mUSDC";
  const name = channelName(record);
  const label = "Channel #" + record.id;
  const description = (name ? name + " (" + label + ")" : label) + " closes as soon as settlement confirms.";
  if (!dialog) {
    if (window.confirm(description + "\nPaid to Freelancer: " + payoutLabel + "\nReturned to Client: " + refundLabel)) run("settle");
    return;
  }
  setText("settlement-description", description);
  setText("settlement-payout", payoutLabel);
  setText("settlement-refund", refundLabel);
  $("settlement-remainder").hidden = remainder === 0n;
  dialog.returnValue = "";
  dialog.addEventListener("close", () => {
    if (dialog.returnValue !== "settle") return;
    if (channelRecord !== record || currentAuthorization() !== auth || actionButtons.settle.disabled) {
      notice("The channel or wallet changed. Review the current settlement details.", "error");
      return;
    }
    run("settle");
  }, { once: true });
  showDialog(dialog);
}

async function refundChannel() {
  const id = currentChannel();
  const record = channelRecord;
  await invoke("channel", "refundExpiredChannel(uint256)", [id], "client", "Refund expired channel",
    "Client recovered the deposit for channel #" + id);
  finishChannel(record, "Refunded", 0n);
  notice("Deposit refunded. Channel #" + id + " moved to Archived.", "success");
}

function setText(id, value) {
  if ($(id).textContent !== value) $(id).textContent = value;
}

function chainNow() {
  const now = Date.now();
  const localTime = BigInt(Math.floor(now / 1000));
  const estimatedTime = blockTimestamp + BigInt(Math.floor((now - clockReadAt) / 1000));
  return estimatedTime > localTime ? estimatedTime : localTime;
}

function recordAction(action, role, record, available, hint = "", { visible = available } = {}) {
  const ownsRecord = record && sameAddress(record[role], configs[role]);
  const canSign = network === chainId && hasRole(role);
  const button = actionButtons[action];
  button.disabled = busy || !ownsRecord || !available || !canSign;
  button.parentElement.hidden = !visible;
  if (available && !ownsRecord) {
    hint = "Assigned to a different " + roleNames[role].toLowerCase() + " wallet.";
  } else if (available && !canSign) {
    hint = "Connect the " + roleNames[role] + " wallet on Anvil.";
  }
  recordHint(action + "-hint", hint);
}

function recordHint(id, text) {
  setText(id, text);
  $(id).hidden = !text;
}

function renderAuthorizationHistory(record, latest) {
  const list = $("authorization-list");
  $("authorization").hidden = !latest;
  if (!latest || latest === renderedAuthorization) return;
  renderedAuthorization = latest;
  if (!list) {
    setText("authorization", "Signed authorization · " + formatToken(latest.amount) + " mUSDC");
    return;
  }
  const history = channelAuthorizations(signatures[authKey(record.id)], record.client).slice().reverse();
  list.replaceChildren(...authorizationRows(history));
}

function authorizationRows(history) {
  return history.map((authorization, index) => {
    const row = document.createElement("li");
    const when = document.createElement("span");
    when.textContent = authorization.signedAt ? dateLabel(Math.floor(authorization.signedAt / 1000)) : "Previously saved";
    const amount = document.createElement("strong");
    const total = formatToken(authorization.amount) + " mUSDC total";
    amount.textContent = authorization.paymentAmount === undefined ? total
      : "+" + formatToken(authorization.paymentAmount) + " mUSDC · " + total;
    row.append(when);
    if (index === 0) {
      const badge = document.createElement("span");
      badge.className = "tag authorization-latest";
      badge.textContent = "Latest";
      row.append(badge);
    }
    row.append(amount);
    return row;
  });
}

function renderBooking() {
  const record = bookingRecord;
  $("booking-current").hidden = !record;
  if (!record) {
    for (const action of ["approveWork", "refundClient", "submitWork", "claimPayment"]) {
      recordAction(action, "client", undefined, false);
    }
    return;
  }

  const { id, status, amount, deadline, claimTime } = record;
  const now = chainNow();
  const funded = status === "Funded";
  const submitted = status === "Submitted";
  const pastDeadline = now > deadline;
  const reviewEnded = now >= claimTime;
  const detail = [formatToken(amount) + " mUSDC"];
  if (funded) detail.push("Work due " + dateLabel(deadline));
  if (submitted && !reviewEnded) detail.push("Review ends " + dateLabel(claimTime));
  if (status === "Released") detail.push("Paid to Freelancer");
  if (status === "Refunded") detail.push("Returned to Client");
  setText("manage-booking-title", "Booking #" + id);
  setText("booking-detail", detail.join(" · "));
  stateTag("booking-status", status);

  let next = "";
  if (profile === "client" && funded && !pastDeadline) next = "Waiting for the Freelancer to submit work.";
  if (profile === "freelancer" && funded && pastDeadline) next = "The submission deadline has passed.";
  if (profile === "freelancer" && submitted && !reviewEnded) next = "Waiting for the Client to release payment. You can claim it when review ends.";
  recordHint("booking-next", next);

  recordAction("approveWork", "client", record, submitted);
  recordAction("refundClient", "client", record, funded && pastDeadline, "The deadline passed without a submission.");
  recordAction("submitWork", "freelancer", record, funded && !pastDeadline, "Use the sample hash or enter your own.");
  recordAction("claimPayment", "freelancer", record, submitted && reviewEnded);
}

function workSubmissionRows(submissions, approvals, archived = false) {
  return submissions.map((work) => {
    const row = document.createElement("li");
    const info = document.createElement("div");
    const reference = document.createElement("span");
    reference.className = "work-reference";
    reference.textContent = work.reference;
    const date = document.createElement("time");
    date.className = "detail";
    date.dateTime = new Date(work.submittedAt).toISOString();
    date.textContent = dateLabel(Math.floor(work.submittedAt / 1000));
    info.append(reference, date);
    const status = document.createElement("strong");
    const approval = approvals.get(work.id);
    status.textContent = approval ? "Approved · " + formatToken(approval.paymentAmount) + " mUSDC" : archived ? "Not approved" : "Awaiting approval";
    row.append(info, status);
    return row;
  });
}

function channelWorkApprovals(authorizations) {
  return new Map(authorizations.filter((auth) => auth.submissionId).map((auth) => [auth.submissionId, auth]));
}

function renderArchivedChannel() {
  const record = archivedChannel;
  if (!record) return;
  const label = "Channel #" + record.id;
  const name = channelName(record);
  setText("archive-channel-title", name || label);
  setText("archive-channel-detail", (name ? label + " · " : "") + record.status);
  setText("archive-channel-deposit", formatToken(record.deposit) + " mUSDC");
  setText("archive-channel-paid", formatToken(record.paid) + " mUSDC");
  setText("archive-channel-returned", formatToken(record.deposit - record.paid) + " mUSDC");

  const saved = signatures[authKey(record.id)];
  const authorizations = channelAuthorizations(saved, record.client).slice().reverse();
  const submissions = channelWork(saved, record).slice().reverse();
  $("archive-authorization").hidden = !authorizations.length;
  $("archive-work").hidden = !submissions.length;
  $("archive-authorization-list").replaceChildren(...authorizationRows(authorizations));
  $("archive-work-list").replaceChildren(...workSubmissionRows(submissions, channelWorkApprovals(authorizations), true));
  $("archive-name-trigger").hidden = !canNameChannel(record);
  setText("archive-name-trigger", name ? "Rename" : "Name channel");
}

function renderChannelWork(record) {
  const identity = record && channelIdentity(record);
  const saved = record && signatures[authKey(record.id)];
  if (renderedWork && renderedWork.identity === identity && renderedWork.saved === saved) {
    return renderedWork.pending;
  }

  const submissions = record ? channelWork(saved, record).slice().reverse() : [];
  const approvals = channelWorkApprovals(channelAuthorizations(saved, record?.client));
  const pending = submissions.filter((work) => !approvals.has(work.id));
  const select = $("channel-work-selection");
  const list = $("channel-work-list");
  const selected = renderedWork?.identity === identity ? select.value : "";

  list.replaceChildren(...workSubmissionRows(submissions, approvals));

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "Select a submission";
  select.replaceChildren(placeholder, ...pending.map((work) => {
    const option = document.createElement("option");
    option.value = work.id;
    option.textContent = work.reference + " · " + dateLabel(Math.floor(work.submittedAt / 1000));
    return option;
  }));
  select.value = pending.some((work) => work.id === selected) ? selected : "";
  select.required = pending.length > 0;
  $("channel-work-choice").hidden = !select.required;
  $("channel-work").hidden = !submissions.length;
  renderedWork = { identity, saved, pending };
  return pending;
}

function renderChannel() {
  const record = channelRecord;
  $("channel-current").hidden = !record;
  $("dismiss-channel").disabled = busy;
  if (!record) {
    channelNameTrigger.hidden = true;
    for (const action of ["sign", "submitChannelWork", "settle", "refundChannel"]) {
      recordAction(action, "client", undefined, false);
    }
    renderAuthorizationHistory(record, undefined);
    renderChannelWork(record);
    return;
  }

  const { id, status, expiry, deposit, paid } = record;
  const open = status === "Open";
  const expired = open && chainNow() > expiry;
  const active = open && !expired;
  const auth = currentAuthorization();
  const authorized = BigInt(auth?.amount ?? 0);
  const remaining = deposit > authorized ? deposit - authorized : 0n;
  const pending = renderChannelWork(record);

  const label = "Channel #" + id;
  const name = channelName(record);
  const detail = [];
  if (name) detail.push(label);
  if (open) detail.push((expired ? "Expired " : "Expires ") + dateLabel(expiry));
  setText("manage-channel-title", name || label);
  recordHint("channel-detail", detail.join(" · "));
  channelNameTrigger.hidden = !canNameChannel(record);
  channelNameTrigger.disabled = busy;
  setText("channel-name-trigger", name ? "Rename" : "Name channel");
  stateTag("channel-status", expired ? "Expired" : status);
  setText("channel-total-deposit", formatToken(deposit) + " mUSDC");
  setText("channel-total-payment-label", open ? "Authorized" : "Paid");
  setText("channel-total-payment", formatToken(open ? authorized : paid) + " mUSDC");
  setText("channel-total-balance-label", open ? (expired ? "Held in channel" : "Available to authorize") : "Returned");
  setText("channel-total-balance", formatToken(open ? (expired ? deposit : remaining) : deposit - paid) + " mUSDC");
  renderAuthorizationHistory(record, auth);

  let next = "";
  if (profile === "client" && active && remaining === 0n) next = "The full deposit is authorized.";
  if (profile === "freelancer" && active && !auth) next = "Settlement is available after the Client signs a payment.";
  if (profile === "freelancer" && expired) next = "The channel expired before settlement.";
  recordHint("channel-next", next);

  const canSign = active && remaining > 0n;
  $("channel-work-selection").disabled = busy || !canSign;
  const signLabel = pending.length ? "Approve work & sign" : "Sign authorization";
  if (actionButtons.sign.textContent !== signLabel) actionButtons.sign.textContent = signLabel;
  recordAction("sign", "client", record, canSign);
  recordAction("submitChannelWork", "freelancer", record, active);
  recordAction("settle", "freelancer", record, active && Boolean(auth), "Closes the channel and pays the signed total.");
  recordAction("refundChannel", "client", record, expired,
    expired ? "Return the deposit to the Client." : "Available when the channel expires.",
    { visible: open });
}

function renderControls() {
  const connected = accounts.length > 0 && network === chainId;
  const clientReady = connected && hasRole("client");
  actionButtons.connect.disabled = busy;
  settingsTrigger.disabled = busy;
  for (const action of ["save", "loadBooking", "loadChannel", "refresh"]) {
    actionButtons[action].disabled = busy || !connected;
  }
  markLoadedChannel();
  for (const action of ["fund", "openChannel", "deploy", "sendEth"]) {
    actionButtons[action].disabled = busy || !clientReady;
  }
  if ($("channel-setup")) {
    const channelConfigured = isAddress(configs.channel);
    const tokenConfigured = isAddress(configs.token);
    const clientView = profile === "client";
    $("channel-setup").hidden = channelConfigured;
    $("manage-channel").hidden = !channelConfigured;
    actionButtons.deployChannel.hidden = !clientView;
    actionButtons.deployChannel.disabled = busy || !clientReady || !tokenConfigured || channelConfigured;
    if (!channelConfigured) setText("channel-setup-hint", !clientView
      ? "Switch to Client to set up a payment channel."
      : tokenConfigured ? "Use your existing MockUSDC to deploy a channel."
        : "Set a MockUSDC address in wallet setup first.");
  }
  renderBooking();
  renderChannel();
}

function selectProfile(role) {
  if (busy) return;
  profile = role;
  document.body.dataset.role = role;
  for (const button of profileButtons) {
    button.setAttribute("aria-pressed", button.dataset.role === role);
  }
  for (const section of document.querySelectorAll("[data-profile]")) {
    section.hidden = section.dataset.profile !== role;
  }
  for (const [name, record] of [["booking", bookingRecord], ["channel", channelRecord]]) {
    if (record) continue;
    $(name + "-create").open = role === "client";
    $(name + "-find").open = role === "freelancer";
  }
  $("hero-profile-name").textContent = roleNames[role];
  $("hero-balance").textContent = $(role + "-balance").textContent;
  renderControls();
}

async function switchProfile(role) {
  if (busy) return;
  if (pendingProfile !== undefined) {
    pendingProfile = role;
    return;
  }
  if (role === profile) return;
  const main = document.querySelector("#workspace > main");
  if (reduceProfileMotion.matches || typeof main?.animate !== "function") {
    selectProfile(role);
    return;
  }

  const clear = { filter: "blur(0px)", opacity: 1 };
  const blurred = { filter: "blur(8px)", opacity: .36 };
  pendingProfile = role;
  main.inert = true;
  let outgoing;
  let incoming;
  let next;
  try {
    outgoing = main.animate([clear, blurred], { duration: 145, easing: "ease-in", fill: "forwards" });
    await outgoing.finished.catch(() => {});
    if (pendingProfile !== profile) selectProfile(pendingProfile);
    incoming = main.animate([blurred, clear], { duration: 235, easing: "ease-out", fill: "both" });
    outgoing.cancel();
    await incoming.finished.catch(() => {});
  } finally {
    outgoing?.cancel();
    incoming?.cancel();
    main.inert = false;
    next = pendingProfile;
    pendingProfile = undefined;
  }
  if (next !== profile) await switchProfile(next);
}

async function enterWorkspace(button) {
  const screen = $("profile-screen");
  if (screen.dataset.entering === "true" || screen.hidden) return;

  const role = button.dataset.entryProfile;
  screen.dataset.entering = "true";
  selectProfile(role);

  const workspace = $("workspace");
  const content = $("profile-screen-content");
  const portrait = button.querySelector(".role-portrait");
  const shouldAnimate = typeof portrait.animate === "function" &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  workspace.hidden = false;
  let flying;
  try {
    if (!shouldAnimate) return;
    const start = portrait.getBoundingClientRect();
    const bounds = screen.getBoundingClientRect();
    const dx = bounds.left + (bounds.width - start.width) / 2 - start.left;
    const dy = bounds.top + (bounds.height - start.height) / 2 - start.top;
    const destination = "translate(" + dx + "px, " + dy + "px)";
    flying = portrait.cloneNode();
    flying.classList.add("portrait-flight");
    Object.assign(flying.style, {
      left: start.left + "px", top: start.top + "px",
      width: start.width + "px", height: start.height + "px"
    });
    screen.append(flying);
    portrait.style.visibility = "hidden";

    const animations = [
      content.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: "forwards" }),
      flying.animate([
        { transform: "translate(0, 0) scale(1)", offset: 0, easing: "cubic-bezier(.23, .72, .24, 1)" },
        { transform: destination + " scale(1.33)", offset: .66 },
        { transform: destination + " scale(1.55)", offset: 1 }
      ], { duration: 640, fill: "forwards" }),
      screen.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 280, delay: 360, fill: "forwards" })
    ];
    await Promise.allSettled(animations.map((animation) => animation.finished));
  } finally {
    flying?.remove();
    portrait.style.visibility = "";
    screen.hidden = true;
    workspace.inert = false;
    $("workspace-title").focus({ preventScroll: true });
  }
}

const actions = {
  connect, save: saveAddresses, deploy: deployContracts, deployChannel: deployPaymentChannel, sendEth,
  fund, loadBooking, submitWork,
  approveWork: () => completeBooking("approveWork", "client", "Release payment"),
  claimPayment: () => completeBooking("claimPayment", "freelancer", "Claim payment"),
  refundClient: () => completeBooking("refundClient", "client", "Refund booking"),
  openChannel, loadChannel: selectChannel, submitChannelWork, sign: signAuthorization, settle: settleChannel, refundChannel,
  refresh: async () => {
    requireNetwork();
    await Promise.all([
      refreshBalances(),
      bookingRecord && loadBooking(),
      channelRecord && loadChannel()
    ]);
    notice("Wallet balances and loaded records refreshed.", "success");
  }
};

function errorMessage(error) {
  if (Number(error?.code) === 4001) return "You declined the request in MetaMask.";
  const message = error?.data?.originalError?.message ?? error?.data?.message ?? error?.message ?? "The action failed.";
  if (Number(error?.code) === 4100 || /must match.*selected|not authorized/i.test(message)) {
    return "Select the " + roleNames[profile] + " demo account in MetaMask, then retry.";
  }
  return message;
}

async function run(action, value) {
  if (busy || actionButtons[action].disabled) return;
  busy = true;
  const controls = document.querySelectorAll(".profile, input, select");
  for (const control of controls) control.disabled = true;
  notice("");
  renderControls();
  try {
    await actions[action](value);
    const opened = { fund: "booking", loadBooking: "booking", openChannel: "channel" }[action];
    if (opened && !$(opened + "-current").hidden) {
      $(opened + "-create").open = false;
      $(opened + "-find").open = false;
      $("manage-" + opened + "-title").focus();
    }
  }
  catch (error) { notice(errorMessage(error), "error"); }
  finally {
    await refreshVisuals();
    busy = false;
    for (const control of controls) control.disabled = false;
    renderControls();
    if (["connect", "openChannel", "settle", "refundChannel", "refresh"].includes(action)) refreshChannelHistory();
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
  if (selected === "channel") refreshChannelHistory();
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
for (const button of Object.values(actionButtons)) {
  if (button.type !== "button") continue;
  const handler = button === actionButtons.settle ? confirmSettlement : () => run(button.dataset.action);
  button.addEventListener("click", handler);
}
for (const form of document.querySelectorAll("[data-submit]")) {
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const action = form.dataset.submit;
    if (action === "loadChannel" && actionButtons.loadChannel.hidden) return;
    run(action);
  });
}
const reduceProfileMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
for (const button of profileButtons) {
  button.addEventListener("click", () => switchProfile(button.dataset.role));
}
for (const button of document.querySelectorAll("[data-entry-profile]")) {
  const card = button.querySelector(".profile-card");
  function tiltProfile(event) {
    if (event.pointerType !== "mouse" || reduceProfileMotion.matches || button.disabled) return;
    const bounds = button.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, 2 * (event.clientX - bounds.left) / bounds.width - 1));
    const y = Math.max(-1, Math.min(1, 2 * (event.clientY - bounds.top) / bounds.height - 1));
    card.style.setProperty("--profile-x", (x * 8).toFixed(2) + "px");
    card.style.setProperty("--profile-y", (y * 6).toFixed(2) + "px");
    card.style.setProperty("--profile-rx", (-y * 8).toFixed(2) + "deg");
    card.style.setProperty("--profile-ry", (x * 9).toFixed(2) + "deg");
    button.dataset.tilting = "true";
  }
  function resetProfileTilt() {
    delete button.dataset.tilting;
  }
  button.addEventListener("pointerenter", tiltProfile);
  button.addEventListener("pointermove", tiltProfile);
  button.addEventListener("pointerleave", resetProfileTilt);
  button.addEventListener("pointercancel", resetProfileTilt);
  button.addEventListener("click", () => enterWorkspace(button));
}
channelHistoryToggle?.addEventListener("click", () => {
  setChannelHistoryExpanded(channelHistoryToggle.getAttribute("aria-expanded") !== "true");
});
$("escrow-type").addEventListener("change", resetBooking);
$("booking-id").addEventListener("input", resetBooking);
channelFinder.addEventListener("toggle", () => {
  if (channelFinder.open) {
    $("channel-create").open = false;
    refreshChannelHistory();
  } else {
    channelHistoryRequest++;
  }
});
$("channel-create").addEventListener("toggle", (event) => {
  if (event.currentTarget.open) channelFinder.open = false;
});
channelSearch.addEventListener("input", renderChannelHistory);
$("dismiss-channel").addEventListener("click", () => {
  if (busy) return;
  resetChannel();
  $("channel-create").open = false;
  channelFinder.open = true;
  $("channel-find-title").focus();
});
settingsTrigger.addEventListener("click", showWalletSetup);
channelNameTrigger.addEventListener("click", () => showChannelNameDialog(channelRecord));
$("archive-name-trigger").addEventListener("click", () => showChannelNameDialog(archivedChannel));
channelArchiveDialog.addEventListener("close", () => {
  const id = archivedChannel?.id.toString();
  archivedChannel = undefined;
  if (!id || channelFinder.hidden || !channelFinder.open || $("channel-panel").hidden) return;
  const row = Array.from(channelHistoryList.querySelectorAll("button")).find((button) => button.dataset.channelId === id);
  (row && channelHistoryToggle.getAttribute("aria-expanded") === "true" ? row : channelSearch).focus();
});
$("channel-name-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!channelNameDialog.open) return;
  const record = channelBeingNamed;
  if (!canNameChannel(record) || (record !== channelRecord && record !== archivedChannel)) {
    setNotice($("channel-name-error"), "The loaded channel changed. Reopen this dialog to try again.", "error");
    return;
  }
  let name;
  try {
    name = readChannelName($("channel-name-edit"));
  } catch (error) {
    setNotice($("channel-name-error"), error.message, "error");
    return;
  }
  try {
    saveChannelName(record, name);
  } catch {
    setNotice($("channel-name-error"), "This browser could not save the channel name.", "error");
    return;
  }
  channelNameDialog.close();
  renderChannel();
  renderArchivedChannel();
  renderChannelHistory();
});
for (const link of document.querySelectorAll(".setup-link")) {
  link.addEventListener("click", showWalletSetup);
}
walletSetup.addEventListener("click", (event) => {
  if (event.target !== walletSetup) return;
  const { left, right, top, bottom } = walletSetup.getBoundingClientRect();
  if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
    walletSetup.close();
  }
});
fillConfigFields();
selectProfile("client");
renderWallet();
window.addEventListener("storage", (event) => {
  const signaturesChanged = event.key === signatureKey || event.key === null;
  const namesChanged = event.key?.startsWith(channelNamePrefix) || event.key === null;
  if (signaturesChanged) signatures = load(signatureKey);
  if (signaturesChanged || namesChanged) {
    renderChannel();
    renderArchivedChannel();
  }
  if (namesChanged) renderChannelHistory();
});
window.setInterval(() => {
  if (busy) return;
  if (bookingRecord) renderBooking();
  if (channelRecord) renderChannel();
}, 1000);
if (provider) {
  const update = async () => {
    try { await refreshWallet(); await refreshVisuals(); await refreshChannelHistory(); }
    catch (error) { if (!busy) notice(errorMessage(error), "error"); }
  };
  provider.on?.("accountsChanged", update);
  provider.on?.("chainChanged", update);
  update();
} else {
  $("wallet-hint").textContent = "Open this demo in a browser with MetaMask installed.";
}
