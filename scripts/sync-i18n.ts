import 'dotenv/config';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { SUPPORTED_LANGUAGES } from '../src/i18n/languages';
import type { LanguageCode, LanguageMeta, TranslationDictionary } from '../src/i18n/types';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const LOCALES_DIR = path.join(ROOT_DIR, 'src', 'i18n', 'locales');
const CACHE_PATH = path.join(ROOT_DIR, 'src', 'i18n', '.sync-cache.json');

const PROTECTED_TOKENS = [
  'FSR Studio',
  'WebCodecs',
  'OPFS',
  'MP4',
  'WebM',
  'AAC',
  'H.264',
  'PIP',
  'Chrome',
  'Safari',
  'Firefox',
  'Edge',
  'Brave',
  'YouTube',
];

interface SyncCache {
  version: number;
  hashes: Record<string, string>;
}

function getExportName(code: LanguageCode): string {
  if (code === 'zh-CN') return 'zhCN';
  if (code === 'zh-TW') return 'zhTW';
  return code;
}

function hashValue(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex').slice(0, 16);
}

function flattenEntries(obj: unknown, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  if (Array.isArray(obj)) {
    obj.forEach((item, idx) => {
      const key = `${prefix}[${idx}]`;
      if (item !== null && typeof item === 'object') {
        Object.assign(out, flattenEntries(item, key));
      } else if (item !== undefined) {
        out[key] = String(item);
      }
    });
    return out;
  }
  if (obj !== null && typeof obj === 'object') {
    for (const k of Object.keys(obj as Record<string, unknown>)) {
      const val = (obj as Record<string, unknown>)[k];
      const key = prefix ? `${prefix}.${k}` : k;
      if (val !== null && typeof val === 'object') {
        Object.assign(out, flattenEntries(val, key));
      } else if (val !== undefined) {
        out[key] = String(val);
      }
    }
  }
  return out;
}

function setByPath(target: any, dotPath: string, value: string): void {
  const tokens: Array<string | number> = [];
  const regex = /([^.[\]]+)|\[(\d+)\]/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(dotPath)) !== null) {
    if (match[1] !== undefined) tokens.push(match[1]);
    else if (match[2] !== undefined) tokens.push(Number(match[2]));
  }
  let curr = target;
  for (let i = 0; i < tokens.length - 1; i++) {
    const token = tokens[i];
    const nextToken = tokens[i + 1];
    if (curr[token] === undefined || curr[token] === null || typeof curr[token] !== 'object') {
      curr[token] = typeof nextToken === 'number' ? [] : {};
    }
    curr = curr[token];
  }
  curr[tokens[tokens.length - 1]] = value;
}

function buildSyncedObject(
  enNode: unknown,
  locNode: unknown,
  prefix: string,
  translatedMap: Record<string, string>,
): unknown {
  if (Array.isArray(enNode)) {
    const locArr = Array.isArray(locNode) ? locNode : [];
    return enNode.map((item, idx) =>
      buildSyncedObject(item, locArr[idx], `${prefix}[${idx}]`, translatedMap),
    );
  }
  if (enNode !== null && typeof enNode === 'object') {
    const locObj =
      locNode !== null && typeof locNode === 'object' && !Array.isArray(locNode)
        ? (locNode as Record<string, unknown>)
        : {};
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(enNode as Record<string, unknown>)) {
      const childPrefix = prefix ? `${prefix}.${k}` : k;
      out[k] = buildSyncedObject(
        (enNode as Record<string, unknown>)[k],
        locObj[k],
        childPrefix,
        translatedMap,
      );
    }
    return out;
  }
  if (prefix in translatedMap) {
    return translatedMap[prefix];
  }
  if (typeof locNode === 'string' && locNode.length > 0) {
    return locNode;
  }
  return enNode;
}

function formatTsLiteral(value: unknown, indent = 0): string {
  const pad = '  '.repeat(indent);
  const nextPad = '  '.repeat(indent + 1);

  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
    return String(value);
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    const items = value.map((v) => `${nextPad}${formatTsLiteral(v, indent + 1)},`).join('\n');
    return `[\n${items}\n${pad}]`;
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return '{}';
    const lines = entries.map(([k, v]) => {
      const safeKey = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : JSON.stringify(k);
      return `${nextPad}${safeKey}: ${formatTsLiteral(v, indent + 1)},`;
    });
    return `{\n${lines.join('\n')}\n${pad}}`;
  }
  return 'undefined';
}

function writeLocaleFile(code: LanguageCode, dict: TranslationDictionary): void {
  const varName = getExportName(code);
  const filePath = path.join(LOCALES_DIR, `${code}.ts`);
  const content = `import { TranslationDictionary } from '../types';\n\nexport const ${varName}: TranslationDictionary = ${formatTsLiteral(dict, 0)};\n`;
  fs.writeFileSync(filePath, content, 'utf8');
}

function loadCache(): SyncCache | null {
  if (!fs.existsSync(CACHE_PATH)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8')) as SyncCache;
    if (parsed && typeof parsed.hashes === 'object') return parsed;
  } catch {
    // ignore corrupt cache
  }
  return null;
}

function saveCache(hashes: Record<string, string>): void {
  const payload: SyncCache = { version: 1, hashes };
  fs.writeFileSync(CACHE_PATH, JSON.stringify(payload, null, 2) + '\n', 'utf8');
}

function protectTokens(text: string): { masked: string; tokens: string[] } {
  const tokens: string[] = [];
  let masked = text;
  // Preserve {{var}} or {var} placeholders and key brand terms
  masked = masked.replace(/\{\{[^}]+\}\}|\{[a-zA-Z0-9_]+\}/g, (match) => {
    const idx = tokens.length;
    tokens.push(match);
    return `__PH_${idx}__`;
  });
  for (const brand of PROTECTED_TOKENS) {
    const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\b${escaped}\\b`, 'g');
    masked = masked.replace(re, (match) => {
      const idx = tokens.length;
      tokens.push(match);
      return `__PH_${idx}__`;
    });
  }
  return { masked, tokens };
}

function restoreTokens(text: string, tokens: string[]): string {
  return text.replace(/__PH_(\d+)__/g, (_, idxStr) => tokens[Number(idxStr)] ?? '');
}

async function translateWithClients5(text: string, targetLang: string): Promise<string> {
  if (!text.trim()) return text;
  const { masked, tokens } = protectTokens(text);
  const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=en&tl=${encodeURIComponent(
    targetLang,
  )}&q=${encodeURIComponent(masked)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`Clients5 HTTP ${res.status}`);
  const data = (await res.json()) as unknown;
  let translated = text;
  if (Array.isArray(data) && typeof data[0] === 'string') {
    translated = data[0];
  } else if (Array.isArray(data) && Array.isArray(data[0]) && typeof data[0][0] === 'string') {
    translated = data[0][0];
  }
  return restoreTokens(translated, tokens).trim() || text;
}

async function translateWithGoogleGtx(
  text: string,
  targetLang: string,
  attempt = 0,
): Promise<string> {
  if (!text.trim()) return text;
  const { masked, tokens } = protectTokens(text);
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=${encodeURIComponent(
    targetLang,
  )}&dt=t&q=${encodeURIComponent(masked)}`;

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    const data = (await res.json()) as Array<Array<[string]>>;
    const translated = (data[0] || []).map((seg) => seg[0] || '').join('');
    return restoreTokens(translated, tokens).trim() || text;
  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (status === 429) {
      return translateWithClients5(text, targetLang);
    }
    if (attempt < 2) {
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      return translateWithGoogleGtx(text, targetLang, attempt + 1);
    }
    throw err;
  }
}

async function translateBatchWithGemini(
  entries: Record<string, string>,
  lang: LanguageMeta,
): Promise<Record<string, string> | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const prompt = [
      `Translate the following UI and website JSON values from English into ${lang.name} (${lang.nativeName}, code: ${lang.code}).`,
      `Rules:`,
      `- Return ONLY a valid JSON object with the exact same keys.`,
      `- Preserve product/brand terms: FSR Studio, WebCodecs, OPFS, MP4, WebM, PIP, Chrome, Safari, Firefox, Edge, YouTube.`,
      `- Keep placeholders like {count} or {{name}} intact.`,
      `- Match natural, concise software UI tone.`,
      ``,
      JSON.stringify(entries, null, 2),
    ].join('\n');

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
      },
    });

    const raw = response.text?.trim();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, string>;
    return parsed;
  } catch (err) {
    console.warn(`  [gemini fallback -> gtx for ${lang.code}]: ${(err as Error).message}`);
    return null;
  }
}

async function translateEntries(
  entries: Record<string, string>,
  lang: LanguageMeta,
): Promise<Record<string, string>> {
  const keys = Object.keys(entries);
  if (keys.length === 0) return {};

  // Try Gemini in chunks of 60 keys if GEMINI_API_KEY is available
  if (process.env.GEMINI_API_KEY) {
    const result: Record<string, string> = {};
    let allOk = true;
    for (let i = 0; i < keys.length; i += 60) {
      const chunkKeys = keys.slice(i, i + 60);
      const chunkObj: Record<string, string> = {};
      for (const k of chunkKeys) chunkObj[k] = entries[k];
      const translatedChunk = await translateBatchWithGemini(chunkObj, lang);
      if (!translatedChunk) {
        allOk = false;
        break;
      }
      for (const k of chunkKeys) {
        result[k] = typeof translatedChunk[k] === 'string' ? translatedChunk[k] : entries[k];
      }
    }
    if (allOk) return result;
  }

  // Zero-config Google Translate GTX (batched) with MyMemory fallback
  const result: Record<string, string> = {};
  const BATCH_SEP = '\n[[[SEP]]]\n';
  const batches: string[][] = [];
  let currentBatch: string[] = [];
  let currentLen = 0;

  for (const k of keys) {
    const len = entries[k].length;
    if (currentBatch.length >= 10 || (currentBatch.length > 0 && currentLen + len > 1400)) {
      batches.push(currentBatch);
      currentBatch = [];
      currentLen = 0;
    }
    currentBatch.push(k);
    currentLen += len;
  }
  if (currentBatch.length > 0) batches.push(currentBatch);

  for (const batch of batches) {
    if (batch.length === 1) {
      const k = batch[0];
      result[k] = await translateWithGoogleGtx(entries[k], lang.code);
      await new Promise((r) => setTimeout(r, 120));
      continue;
    }
    const joined = batch.map((k) => entries[k]).join(BATCH_SEP);
    try {
      const translatedJoined = await translateWithGoogleGtx(joined, lang.code);
      const parts = translatedJoined.split(/\n?\[\[\[SEP\]\]\]\n?/);
      if (parts.length === batch.length) {
        batch.forEach((k, idx) => {
          result[k] = parts[idx].trim() || entries[k];
        });
        await new Promise((r) => setTimeout(r, 120));
        continue;
      }
    } catch {
      // Fall back to individual translation below
    }
    let cursor = 0;
    const workers = Array.from({ length: Math.min(5, batch.length) }, async () => {
      while (cursor < batch.length) {
        const k = batch[cursor++];
        result[k] = await translateWithGoogleGtx(entries[k], lang.code);
      }
    });
    await Promise.all(workers);
  }
  return result;
}

async function loadEnglishModule(): Promise<TranslationDictionary> {
  const enUrl = `${pathToFileURL(path.join(LOCALES_DIR, 'en.ts')).href}?t=${Date.now()}`;
  const mod = await import(enUrl);
  return mod.en as TranslationDictionary;
}

async function loadLocaleModule(code: LanguageCode): Promise<Partial<TranslationDictionary>> {
  const filePath = path.join(LOCALES_DIR, `${code}.ts`);
  if (!fs.existsSync(filePath)) return {};
  const modUrl = `${pathToFileURL(filePath).href}?t=${Date.now()}`;
  const mod = await import(modUrl);
  return (mod[getExportName(code)] || {}) as Partial<TranslationDictionary>;
}

async function runSync(options: { checkOnly: boolean; strict: boolean; force: boolean }): Promise<number> {
  const enDict = await loadEnglishModule();
  const enFlat = flattenEntries(enDict);
  const enKeys = Object.keys(enFlat);
  const currentHashes: Record<string, string> = {};
  for (const k of enKeys) {
    currentHashes[k] = hashValue(enFlat[k]);
  }

  const cache = loadCache();
  const changedKeys = cache
    ? new Set(enKeys.filter((k) => cache.hashes[k] !== currentHashes[k]))
    : new Set<string>();

  let totalPending = 0;
  const targetLangs = SUPPORTED_LANGUAGES.filter((l) => l.code !== 'en');

  for (const lang of targetLangs) {
    const locDict = await loadLocaleModule(lang.code);
    const locFlat = flattenEntries(locDict);

    const toTranslate: Record<string, string> = {};
    for (const k of enKeys) {
      const missing = !(k in locFlat) || !locFlat[k]?.trim();
      const stale = changedKeys.has(k);
      if (options.force || missing || stale) {
        toTranslate[k] = enFlat[k];
      }
    }

    const pendingCount = Object.keys(toTranslate).length;
    totalPending += pendingCount;

    if (options.checkOnly) {
      if (pendingCount > 0) {
        console.log(`  ${lang.code.padEnd(6)} ${pendingCount} missing/outdated key(s)`);
      }
      continue;
    }

    if (pendingCount === 0) {
      // Still normalize structure/prune removed keys if needed
      const locExtraKeys = Object.keys(locFlat).filter((k) => !(k in enFlat));
      if (locExtraKeys.length > 0) {
        const cleaned = buildSyncedObject(enDict, locDict, '', {}) as TranslationDictionary;
        writeLocaleFile(lang.code, cleaned);
        console.log(`  ${lang.code.padEnd(6)} pruned ${locExtraKeys.length} removed key(s)`);
      } else {
        console.log(`  ${lang.code.padEnd(6)} up to date`);
      }
      continue;
    }

    process.stdout.write(`  ${lang.code.padEnd(6)} translating ${pendingCount} key(s)... `);
    const translated = await translateEntries(toTranslate, lang);
    const merged = buildSyncedObject(enDict, locDict, '', translated) as TranslationDictionary;

    // Ensure every translated dot-path was applied cleanly
    for (const [k, v] of Object.entries(translated)) {
      setByPath(merged, k, v);
    }

    writeLocaleFile(lang.code, merged);
    console.log('done');
  }

  if (options.checkOnly) {
    if (totalPending === 0) {
      console.log(`All ${targetLangs.length} locales are 100% in sync with en.ts (${enKeys.length} keys).`);
      return 0;
    }
    console.log(`\nFound ${totalPending} total untranslated/outdated entries across locales. Run "npm run i18n:sync" to translate them.`);
    return options.strict ? 1 : 0;
  }

  saveCache(currentHashes);
  console.log(`\nSynced ${targetLangs.length} locales against en.ts (${enKeys.length} keys).`);
  return 0;
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const checkOnly = args.has('--check');
  const strict = args.has('--strict');
  const force = args.has('--force');
  const watch = args.has('--watch');

  if (watch) {
    console.log('Watching src/i18n/locales/en.ts for changes... (Ctrl+C to stop)');
    await runSync({ checkOnly: false, strict: false, force: false });

    let timer: NodeJS.Timeout | null = null;
    let running = false;
    const enPath = path.join(LOCALES_DIR, 'en.ts');
    fs.watch(enPath, () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(async () => {
        if (running) return;
        running = true;
        try {
          console.log('\nDetected change in en.ts, syncing translations...');
          await runSync({ checkOnly: false, strict: false, force: false });
        } catch (err) {
          console.error('Sync failed:', err);
        } finally {
          running = false;
        }
      }, 1000);
    });
    return;
  }

  const exitCode = await runSync({ checkOnly, strict, force });
  process.exit(exitCode);
}

main().catch((err) => {
  console.error('i18n sync error:', err);
  process.exit(1);
});
