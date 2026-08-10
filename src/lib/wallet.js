const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;

function normalizeWalletAddress(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!EVM_ADDRESS_RE.test(trimmed)) return null;
  return trimmed.toLowerCase();
}

module.exports = { normalizeWalletAddress, EVM_ADDRESS_RE };
