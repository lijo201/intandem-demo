import { contractsData } from "./contracts-data.js";

export const chainId = "0x7a69";
export const rpcUrl = "http://127.0.0.1:8545";
export const isAddress = (value) => /^0x[0-9a-f]{40}$/i.test(value ?? "");
export const sameAddress = (left, right) => Boolean(left && right && left.toLowerCase() === right.toLowerCase());
export const word = (number) => BigInt(number).toString(16).padStart(64, "0");
export const quantity = (number) => "0x" + BigInt(number).toString(16);
export const addressWord = (address) => {
  if (!isAddress(address)) throw new Error("Enter a valid Ethereum address.");
  return address.slice(2).toLowerCase().padStart(64, "0");
};
export const uint = (value) => BigInt("0x" + value);
export const addressFromWord = (value) => "0x" + value.slice(-40);

export function positiveInteger(value, label) {
  if (!/^\d+$/.test(value) || BigInt(value) < 1n || BigInt(value) >= 2n ** 256n) {
    throw new Error(label + " must be a positive whole number.");
  }
  return BigInt(value);
}

export function tokenAmount(value) {
  if (!/^\d+(?:\.\d{1,6})?$/.test(value)) {
    throw new Error("Enter a mUSDC amount with up to six decimal places.");
  }
  const [whole, fraction = ""] = value.split(".");
  const amount = BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, "0"));
  if (amount >= 2n ** 256n) throw new Error("The mUSDC amount is too large.");
  return amount;
}

export function formatToken(amount) {
  const value = BigInt(amount);
  const fraction = (value % 1000000n).toString().padStart(6, "0").replace(/0+$/, "");
  return (value / 1000000n).toLocaleString("en-US") + (fraction ? "." + fraction : "");
}

export function formatGasFee(receipt) {
  const { gasUsed, effectiveGasPrice } = receipt;
  const hexQuantity = /^0x[0-9a-f]+$/i;
  if (!hexQuantity.test(gasUsed) || !hexQuantity.test(effectiveGasPrice)) return null;
  const digits = (BigInt(gasUsed) * BigInt(effectiveGasPrice)).toString().padStart(19, "0");
  const whole = digits.slice(0, -18);
  const fraction = digits.slice(-18).replace(/0+$/, "");
  return fraction ? whole + "." + fraction : whole;
}

export function calldata(contract, signature, args = []) {
  const selector = contractsData[contract].selectors[signature];
  if (!selector) throw new Error("The compiled contract does not expose " + signature);
  const types = signature.slice(signature.indexOf("(") + 1, -1).split(",").filter(Boolean);
  if (types.length !== args.length) throw new Error("The contract arguments are incomplete.");
  let tail = "";
  const head = types.map((type, index) => {
    const value = args[index];
    if (type === "address") return addressWord(value);
    if (type.startsWith("uint")) {
      const number = BigInt(value);
      if (number < 0n || number >= 2n ** 256n) throw new Error("Amount is outside the valid range.");
      return word(number);
    }
    if (type === "bytes32" && /^0x[0-9a-f]{64}$/i.test(value)) return value.slice(2);
    if (type === "bytes" && /^0x(?:[0-9a-f]{2})*$/i.test(value)) {
      const offset = types.length * 32 + tail.length / 2;
      const bytes = value.slice(2);
      tail += word(bytes.length / 2) + bytes.padEnd(Math.ceil(bytes.length / 64) * 64, "0");
      return word(offset);
    }
    throw new Error("Invalid " + type + " argument.");
  });
  return "0x" + selector + head.join("") + tail;
}

export async function readWords(request, to, contract, signature, args = []) {
  const data = await request("eth_call", [{ to, data: calldata(contract, signature, args) }, "latest"]);
  if (!/^0x(?:[0-9a-f]{64})+$/i.test(data)) {
    throw new Error("The contract did not return data. Check its address and network.");
  }
  return data.slice(2).match(/.{64}/g);
}

export async function waitForReceipt(request, hash) {
  for (let attempt = 0; attempt < 45; attempt += 1) {
    const receipt = await request("eth_getTransactionReceipt", [hash]);
    if (receipt) return receipt;
    await new Promise((resolve) => setTimeout(resolve, 900));
  }
  throw new Error("Still awaiting confirmation. Check MetaMask Activity before retrying. " + hash);
}
