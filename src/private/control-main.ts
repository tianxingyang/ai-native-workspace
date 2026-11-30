import { listen, close } from '../http.js';
import { parseControlConfig, readConfiguration, safeLog } from './config.js';
import { PrivateEngine } from './engine.js';
import { privateService } from './service.js';
import { SnapshotStore } from './store.js';

try {
  const config = parseControlConfig(readConfiguration(), process.env);
  const loopbackWeb = process.argv.includes('--loopback-web');
  // The UI is opt-in and must not reuse the legacy default API port. An operator
  // still must verify nothing proxies the chosen loopback port to public ingress.
  if (loopbackWeb && (config.port < 1024 || config.port === 4317)) throw new Error('explicit_web_port_required');
  const store = new SnapshotStore(config.databasePath);
  const engine = new PrivateEngine(store, config.control, 10000, Date.now, process.argv.includes('--restored-backup'));
  const service = privateService(engine, { web: loopbackWeb });
  try { await listen(service, config.port); } catch (error) { store.close(); throw error; }
  safeLog('control_ready');
  let stopping = false;
  const stop = () => {
    if (stopping) return; stopping = true;
    void close(service).finally(() => store.close());
  };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
} catch { safeLog('startup_failed'); process.exitCode = 1; }
