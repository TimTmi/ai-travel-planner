// Set up before every unit and contract test: the global fetch fails, so no test reaches Fireworks
// or any other service through it. The Fireworks client is only ever built with a fake fetch.
globalThis.fetch = () =>
  Promise.reject(new Error('Tests make no network calls: pass a fake fetch instead.'));
