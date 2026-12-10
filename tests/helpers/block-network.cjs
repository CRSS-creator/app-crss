// Preloaded in every regression worker. External integrations must be explicit mocks.
function blocked() { throw new Error('Regression tests cannot use the network. Mock Supabase, wFirma, email and webhooks.'); }
globalThis.fetch = async () => blocked();
for (const name of ['node:http','node:https']) {
  const module = require(name);
  module.request = blocked;
  module.get = blocked;
}
const net = require('node:net');
net.connect = blocked;
net.createConnection = blocked;
const tls = require('node:tls');
tls.connect = blocked;
