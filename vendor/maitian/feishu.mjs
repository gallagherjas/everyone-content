// Host integration: configuration is generated for one account and platform per worker.
import fs from 'node:fs';
export const CFG = process.env.MAITIAN_CONFIG;
if (!CFG) throw new Error('Missing host browser configuration');
export const config = JSON.parse(fs.readFileSync(CFG, 'utf8'));
