import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { CANONICAL_CONFIG, configToYaml } from './constants.ts';
import { runWebScientificTests, type TestCaseResult } from './tests.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_YAML_PATH = path.resolve(__dirname, '../../configs/default.yaml');

const results: TestCaseResult[] = [...runWebScientificTests()];

// Verify configs/default.yaml on disk matches configToYaml(CANONICAL_CONFIG) byte-for-byte
try {
  const onDisk = fs.readFileSync(DEFAULT_YAML_PATH, 'utf8');
  const expected = configToYaml(CANONICAL_CONFIG);
  const match = onDisk === expected;
  results.push({
    id: 'CFG-YAML',
    scope: 'Web (TS)',
    title: 'configs/default.yaml matches configToYaml(CANONICAL_CONFIG)',
    pass: match,
    detail: match
      ? `Exact match (${expected.length} chars; k_mult=${CANONICAL_CONFIG.nominals.k_mult})`
      : `Drift detected (disk=${onDisk.length} chars, canonical=${expected.length} chars)`,
  });
} catch (err) {
  results.push({
    id: 'CFG-YAML',
    scope: 'Web (TS)',
    title: 'configs/default.yaml matches configToYaml(CANONICAL_CONFIG)',
    pass: false,
    detail: `Failed to read ${DEFAULT_YAML_PATH}: ${err instanceof Error ? err.message : String(err)}`,
  });
}

let failed = 0;
console.log('ID        | STATUS | TITLE                                                    | DETAIL');
console.log('----------+--------+----------------------------------------------------------+----------------------------------------');
for (const r of results) {
  if (!r.pass) failed++;
  const status = r.pass ? 'PASS  ' : 'FAIL  ';
  console.log(`${r.id.padEnd(9)} | ${status} | ${r.title.padEnd(56)} | ${r.detail}`);
}

const passed = results.length - failed;
console.log(`\nSummary: ${passed}/${results.length} passed, ${failed} failed.`);
if (failed > 0) {
  process.exitCode = 1;
}
