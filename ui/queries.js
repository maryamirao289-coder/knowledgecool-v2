// Each caller owns its outstanding request. A stale result cannot invalidate
// a different explorer, note picker, search or graph operation.
export function querySlot(bridge) {
  let current = "";
  function cancel() {
    if (!current) return;
    const old = current;
    current = "";
    Promise.resolve(bridge.cancel_search?.(old)).catch(() => {});
  }
  async function run(method, ...params) {
    cancel();
    const ticket = crypto.randomUUID();
    current = ticket;
    try {
      return await bridge[method](...params, ticket);
    } finally {
      if (current === ticket) current = "";
    }
  }
  return { run, cancel };
}
