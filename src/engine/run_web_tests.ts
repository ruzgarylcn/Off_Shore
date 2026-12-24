import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { CANONICAL_CONFIG, configToYaml, parseAndValidateConfig } from './constants.ts';
import { FEATURE_REGISTRY, TOTAL_EFFORT_DAYS, assertRegistriesIdentical, generateRegistryPy } from './registry.ts';
import { runWebScientificTests, type TestCaseResult } from './tests.ts';
import { buildPythonRepoFiles } from '../repo/pythonRepo.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_YAML_PATH = path.resolve(__dirname, '../../configs/default.yaml');

const results: TestCaseResult[] = [...runWebScientificTests()];

// Parse configs/default.yaml on disk and assert it equals configToYaml(CANONICAL_CONFIG)
try {
  const onDisk = fs.readFileSync(DEFAULT_YAML_PATH, 'utf8');
  const expected = configToYaml(CANONICAL_CONFIG);
  const parsed = parseAndValidateConfig(onDisk);
  const parsedYaml = parsed.config ? configToYaml(parsed.config) : '';
  const match = parsed.errors.length === 0 && parsed.config !== null && parsedYaml === expected && onDisk === expected;
  results.push({
    id: 'CFG-YAML',
    scope: 'Web (TS)',
    title: 'configs/default.yaml parses and equals configToYaml(CANONICAL_CONFIG)',
    pass: match,
    detail: match
      ? `Parsed OK & exact match (${expected.length} chars; k_mult=${CANONICAL_CONFIG.nominals.k_mult})`
      : parsed.errors.length > 0
      ? `YAML parse/validation errors: ${parsed.errors.join('; ')}`
      : `Drift detected (disk=${onDisk.length} chars, canonical=${expected.length} chars, parsedMatch=${parsedYaml === expected})`,
  });
} catch (err) {
  results.push({
    id: 'CFG-YAML',
    scope: 'Web (TS)',
    title: 'configs/default.yaml parses and equals configToYaml(CANONICAL_CONFIG)',
    pass: false,
    detail: `Failed to read ${DEFAULT_YAML_PATH}: ${err instanceof Error ? err.message : String(err)}`,
  });
}

// Single-source registry & embedded Python repo self-check (N-2 / F34)
try {
  const regPy = generateRegistryPy();
  assertRegistriesIdentical(regPy);
  const files = buildPythonRepoFiles();
  results.push({
    id: 'REG-SYNC',
    scope: 'Web (TS)',
    title: 'TS/Python registry parity & STATUS.md self-check',
    pass: true,
    detail: `${FEATURE_REGISTRY.length} features (${TOTAL_EFFORT_DAYS} days), ${files.length} repo files verified`,
  });
} catch (err) {
  results.push({
    id: 'REG-SYNC',
    scope: 'Web (TS)',
    title: 'TS/Python registry parity & STATUS.md self-check',
    pass: false,
    detail: err instanceof Error ? err.message : String(err),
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
