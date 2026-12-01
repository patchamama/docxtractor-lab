// Standalone simulator for external senders: watches an Exchange tree and serves the IX subset.
import { fileURLToPath } from 'node:url';
import { createSimulatorBridge, createIxSimulator } from '../lib/simulator.mjs';
import { llmSettingsFromEnv } from '../lib/config.mjs';

const root = process.env.SIM_ROOT || fileURLToPath(new URL('../runtime/simulator', import.meta.url));
const port = Number(process.env.SIM_PORT) || 5300;
const settings = () => llmSettingsFromEnv(process.env);
const bridge = createSimulatorBridge(root, { settings, documentType: () => process.env.SIM_DOCUMENT_TYPE || 'invoice' });
createIxSimulator({ settings }).listen(port, '127.0.0.1', () => {
  console.log(`Indexserver simulator: http://127.0.0.1:${port}/ix-sim`);
  console.log(`Exchange directories:  ${root}\\<subsystem>\\Exchange`);
  console.log(`Extraction provider:   ${settings().provider}`);
});
setInterval(() => bridge.processPending().catch((error) => console.error(error.message)), 2000);
