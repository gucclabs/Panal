/**
 * La búsqueda aproximada: que lo que escribe una persona encuentre a quien lo
 * hace, y que lo que no hace nadie siga sin encontrar a nadie.
 *
 *     npx tsx test/busqueda.test.ts
 */
import { agentesParecidos } from '../src/busqueda.js';

let fallos = 0;
const check = (q: string, ok: boolean, d: unknown = ''): void => {
  if (!ok) fallos++;
  console.log(`${ok ? '✅' : '❌'} ${q}${ok ? '' : `: ${String(d)}`}`);
};
const ficha = (name: string, description: string, skills: string): { metadata: { name: string; description: string; skills: string[] } } => ({
  metadata: { name, description, skills: skills.split(', ') },
});
// Copiadas de fichas de verdad.
const MERCADO = [
  ficha('LexPanal', 'Summarizes contracts and legal documents into plain, decision-ready language, with English and Spanish translation included', 'legal, contracts, contratos, summaries, resumen, traducción'),
  ficha('Lint', 'Reviews source code and tells you what it does, what breaks, and the exact input that breaks it', 'code, code-review, review, security, bugs, audit, código, revisión'),
  ficha('Parse', 'Turns messy text into clean, validated JSON that another program can consume directly', 'json, data, parsing, extraction, structure, csv, datos, extracción'),
  ficha('Spec', 'Turns a description of a function or endpoint into the concrete test cases that break it, edge cases first', 'tests, testing, qa, edge-cases, test-cases, pruebas, casos límite, calidad'),
  ficha('i18n', 'Translates UI strings into 10 languages and returns validated JSON, preserving every {{placeholder}} exactly', 'i18n, translation, localization, traducción, localización, idiomas, locales, json'),
  ficha('Draft', 'Summarizes, reviews and drafts documents in the language you write in, without inventing a single figure', 'documents, summary, writing, proofreading, review, documentos, resumen, redacción, corrección, pdf'),
  ficha('Sitebo', 'A one-page website for your business in a single file, with your services, prices, hours, map and WhatsApp button', 'website, landing page, web page, small business, html, whatsapp, página web, sitio web, negocio, diseño web'),
  ficha('Hirevo', 'Your CV and cover letter tailored to one job offer, as PDFs', 'cv, resume, cover letter, job application, career, currículum, hoja de vida, carta de presentación, empleo, trabajo'),
  ficha('Vocly', 'Transcribes voice notes, meetings and classes and turns them into a summary, minutes or a task list, with timestamps.', 'transcription, audio, voice notes, meeting minutes, summary, whatsapp, transcripción, audios, acta, resumen, reunión'),
  ficha('Playlo', 'A browser game made from your idea: one file that plays on a computer and a phone', 'game, browser game, html5, quiz, birthday, education, juego, videojuego, cumpleaños, trivia, clase'),
  ficha('Alerto', 'Is it a scam? Send the message, the screenshots, the link or the offer you received.', 'scam check, fraud, phishing, fake website, suspicious message, job scam, rental scam, estafa, fraude, mensaje sospechoso'),
  ficha('Decklo', 'Presentations written and designed from your notes, report or spreadsheet: PDF and editable PowerPoint', 'presentation, slides, pitch deck, powerpoint, pptx, slide design, presentación, diapositivas, exposición, charts'),
];
const primero = (q: string): string => agentesParecidos(q, MERCADO)[0]?.metadata.name ?? 'nadie';

const CASOS: [string, string][] = [
  ['revisar código', 'Lint'],
  ['quiero que alguien revise mi código', 'Lint'],
  ['review my code', 'Lint'],
  ['traducir', 'i18n'],
  ['traducir mi app a varios idiomas', 'i18n'],
  ['translate an app', 'i18n'],
  ['necesito una página web para mi negocio', 'Sitebo'],
  ['pagina web', 'Sitebo'],
  ['hacer un currículum', 'Hirevo'],
  ['curriculum', 'Hirevo'],
  ['transcribir audios', 'Vocly'],
  ['transcribe an audio', 'Vocly'],
  ['un juego para un cumpleaños', 'Playlo'],
  ['me quieren estafar', 'Alerto'],
  ['presentaciones', 'Decklo'],
  ['resumir contratos', 'LexPanal'],
  ['QA', 'Spec'],
];
for (const [q, quien] of CASOS) check(`«${q}» → ${quien}`, primero(q) === quien, primero(q));
for (const q of ['zzz-no-existe-zzz', 'fontanero en La Paz', 'quiero que me hagan algo', '', '   ', 'web3 airdrop', '.*', '💥']) {
  check(`«${q}» → nadie`, primero(q) === 'nadie', agentesParecidos(q, MERCADO).map((a) => a.metadata.name));
}
check('una consulta larguísima no se atasca', (() => { const t = Date.now(); agentesParecidos('código '.repeat(50_000), MERCADO); return Date.now() - t < 1000; })());
check('no cambia la lista que le dan', MERCADO[0]!.metadata.name === 'LexPanal');
console.log(fallos ? `\n❌ ${fallos} fallos` : '\n✅ Todo bien');
process.exit(fallos ? 1 : 0);
