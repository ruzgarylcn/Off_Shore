# WAKESAR Workbench

> Synthetic self-consistency test - toy operator - not a measurement of the atmosphere

> Arm: none — synthetic. Arm A (Princess Amalia SAR+SCADA) validates deficit/recovery; Arm B (SMARTEOLE / Hill of Towie / tunnel + IEA 15 MW) validates yaw and loads. No open dataset provides co-located SAR and a wake-steering trial.

This workbench runs a toy observation operator (toy log-law, CMOD5.N-inspired, NOT CMOD5.N; no FLORIS, no OpenFAST, no real SAR tiles), and real-data modules are Tier 2 skeletons raising `NotImplementedError`.

## About

WAKESAR is a CPU-only scientific research workbench with five tabs (`MVP run`, `Identifiability`, `Results`, `Config`, `Research pack`), a TypeScript HTTP server (`node · toy operator`, `python: null`), deterministic browser fallback, and a downloadable two-tier Python research repository generated from `src/repo/pythonRepo.ts`.

## Commands

- `npm run dev` — start the development server on port 3000 (`tsx server.ts`)
- `npm run build` — build the frontend bundle and `server.js` (gitignored build artifact)
- `npm run lint` — run TypeScript type checking (`tsc --noEmit`)
- `npm run test:web` — run Web (TS) scientific self-tests plus canonical `configs/default.yaml` drift verification
