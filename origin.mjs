export function origin() {
  const value = process.env.NANODE_ORIGIN;
  if (!value || !/^https:\/\/[a-z0-9.-]+(:\d+)?$/.test(value) || new URL(value).origin !== value) {
    throw Error("Set NANODE_ORIGIN to a dedicated HTTPS origin without a trailing slash");
  }
  return value;
}
