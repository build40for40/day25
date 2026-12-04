import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { gradeSummary, pickForGrading, type Grade, type Grades } from './grading';
import { sampleWindows } from './windows';

const PORT = Number(process.env.PORT ?? 4545);
const labelsDir = new URL('../labels/', import.meta.url);
const gradesFile = new URL('window-grades.json', labelsDir);
const page = new URL('./grade.html', import.meta.url);
const env = { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY, TYPESAFE_API_KEY: process.env.TYPESAFE_API_KEY };

console.log('Building the window sample (cached answers make this quick after the first run)...');
const windows = pickForGrading(await sampleWindows(env));
if (windows.length === 0) {
  console.log('No windows to grade. It needs drift labels in evals/labels/ and a window45 compare run. See evals/README.md.');
  process.exit(1);
}
const grades: Grades = JSON.parse(await readFile(gradesFile, 'utf8').catch(() => '{}'));

const json = (res: import('node:http').ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
  if (req.method === 'GET' && url.pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(await readFile(page));
  } else if (req.method === 'GET' && url.pathname === '/api/windows') {
    json(res, 200, {
      windows: windows.map(({ id, brief, lines }) => ({ id, brief, lines })),
      grades,
    });
  } else if (req.method === 'POST' && url.pathname === '/api/grade') {
    let body = '';
    for await (const chunk of req) body += chunk;
    const { id, grade } = JSON.parse(body) as { id: string; grade: Grade | null };
    if (!windows.some((w) => w.id === id)) return json(res, 404, { error: 'Unknown window.' });
    if (grade === null) delete grades[id];
    else grades[id] = grade;
    await mkdir(labelsDir, { recursive: true });
    await writeFile(gradesFile, JSON.stringify(grades, null, 2));
    json(res, 200, { ok: true });
  } else if (req.method === 'GET' && url.pathname === '/api/summary') {
    json(res, 200, gradeSummary(windows, grades));
  } else {
    json(res, 404, { error: 'Not found.' });
  }
}).listen(PORT, '127.0.0.1', () => {
  console.log(`Grading ${windows.length} windows at http://localhost:${PORT}/`);
});
