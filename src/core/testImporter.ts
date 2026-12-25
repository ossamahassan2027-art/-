import type { ImportedTestDraft, TestAnswerOption, TestCategory, TestQuestion } from '../types/system';

function uid(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

/**
 * Minimal offline ZIP reader supporting Stored (0) and Deflate (8) via Web Streams DecompressionStream.
 * Used to parse .docx (Word) and .xlsx (Excel) completely offline without external libraries.
 */
async function extractZipTextEntries(
  buffer: ArrayBuffer,
  targetPrefixes: string[]
): Promise<Record<string, string>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const entries: Record<string, string> = {};

  // Locate End of Central Directory (EOCD)
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return entries;

  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const totalEntries = view.getUint16(eocdOffset + 10, true);
  let ptr = cdOffset;
  const decoder = new TextDecoder('utf-8');

  for (let idx = 0; idx < totalEntries && ptr + 46 <= bytes.length; idx++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const compressionMethod = view.getUint16(ptr + 10, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const fileNameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    const fileName = decoder.decode(bytes.slice(ptr + 46, ptr + 46 + fileNameLen));
    ptr += 46 + fileNameLen + extraLen + commentLen;

    const matches = targetPrefixes.some(
      (p) => fileName === p || fileName.startsWith(p)
    );
    if (!matches) continue;

    if (localHeaderOffset + 30 > bytes.length) continue;
    const lfhNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lfhExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
    const compressedSlice = bytes.slice(dataStart, dataStart + compressedSize);

    if (compressionMethod === 0) {
      entries[fileName] = decoder.decode(compressedSlice);
    } else if (compressionMethod === 8 && typeof DecompressionStream !== 'undefined') {
      try {
        const ds = new DecompressionStream('deflate-raw');
        const writer = ds.writable.getWriter();
        writer.write(compressedSlice);
        writer.close();
        const decompressedBuf = await new Response(ds.readable).arrayBuffer();
        entries[fileName] = decoder.decode(decompressedBuf);
      } catch {
        // Skip unreadable entry gracefully
      }
    }
  }

  return entries;
}

function parseLinesToQuestions(lines: string[]): TestQuestion[] {
  const cleaned = lines.map((l) => l.trim()).filter(Boolean);
  const questions: TestQuestion[] = [];
  let currentQuestion: TestQuestion | null = null;

  const isQuestionLine = (line: string) =>
    /^(\d+[\.\-\)\:]|س\s*\d+|Q\s*\d+)/i.test(line) || line.endsWith('؟') || line.endsWith('?');

  const isOptionLine = (line: string) =>
    /^([أبجدهـ]|[-•*]|\([0-9]+\)|[a-dA-D][\.\)])\s*/.test(line);

  for (const rawLine of cleaned) {
    // Check delimited tabular format: Question | Option | Score | MentalAge | Interpretation
    if (rawLine.includes('|') || rawLine.includes('\t')) {
      const sep = rawLine.includes('\t') ? '\t' : '|';
      const cols = rawLine.split(sep).map((c) => c.trim());
      if (cols.length >= 2) {
        const qText = cols[0];
        const optLabel = cols[1];
        const scoreVal = Number(cols[2] ?? 1);
        const mentalAge = cols[3] ?? '';
        const interp = cols[4] ?? '';

        let existingQ = questions.find((q) => q.text === qText);
        if (!existingQ) {
          existingQ = { id: uid('q'), text: qText, options: [] };
          questions.push(existingQ);
        }
        existingQ.options.push({
          id: uid('opt'),
          label: optLabel,
          score: Number.isFinite(scoreVal) ? scoreVal : 0,
          mentalAgeEquivalent: mentalAge,
          interpretation: interp,
        });
        continue;
      }
    }

    if (isOptionLine(rawLine) && currentQuestion) {
      const scoreMatch = /(?:\(|درجة\s*[:：]?\s*|score\s*[:：]?\s*)(\d+(?:\.\d+)?)\)?/i.exec(
        rawLine
      );
      const score = scoreMatch ? Number(scoreMatch[1]) : currentQuestion.options.length;
      const cleanOpt = rawLine
        .replace(/^([أبجدهـ]|[-•*]|\([0-9]+\)|[a-dA-D][\.\)])\s*/, '')
        .trim();
      currentQuestion.options.push({
        id: uid('opt'),
        label: cleanOpt || rawLine,
        score: Number.isFinite(score) ? score : 0,
        mentalAgeEquivalent: '',
        interpretation: '',
      });
      continue;
    }

    if (isQuestionLine(rawLine) || !currentQuestion) {
      currentQuestion = {
        id: uid('q'),
        text: rawLine.replace(/^(\d+[\.\-\)\:]|س\s*\d+[:：]?|Q\s*\d+[:：]?)\s*/i, '').trim() || rawLine,
        options: [],
      };
      questions.push(currentQuestion);
    } else {
      // Treat follow-up line as an option if question has fewer than 5 options
      currentQuestion.options.push({
        id: uid('opt'),
        label: rawLine,
        score: currentQuestion.options.length,
        mentalAgeEquivalent: '',
        interpretation: '',
      });
    }
  }

  return questions.map((q) =>
    q.options.length > 0
      ? q
      : {
          ...q,
          options: [
            {
              id: uid('opt'),
              label: 'لا ينطبق / 0',
              score: 0,
              mentalAgeEquivalent: '',
              interpretation: '',
            },
            {
              id: uid('opt'),
              label: 'ينطبق جزئياً / 1',
              score: 1,
              mentalAgeEquivalent: '',
              interpretation: '',
            },
            {
              id: uid('opt'),
              label: 'ينطبق تماماً / 2',
              score: 2,
              mentalAgeEquivalent: '',
              interpretation: '',
            },
          ],
        }
  );
}

function parseCsvRow(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if ((ch === ',' || ch === ';') && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function extractLinesFromDocxXml(xml: string): string[] {
  const paragraphs = xml.split(/<\/w:p>/i);
  const lines: string[] = [];
  for (const p of paragraphs) {
    const textMatches = Array.from(p.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/gi));
    const joined = textMatches.map((m) => decodeXmlEntities(m[1])).join('').trim();
    if (joined) lines.push(joined);
  }
  return lines;
}

function extractRowsFromXlsxXml(
  sharedStringsXml: string,
  sheetXml: string
): string[][] {
  const sharedStrings: string[] = [];
  if (sharedStringsXml) {
    const siMatches = Array.from(sharedStringsXml.matchAll(/<si[^>]*>([\s\S]*?)<\/si>/gi));
    for (const si of siMatches) {
      const tMatches = Array.from(si[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/gi));
      sharedStrings.push(tMatches.map((m) => decodeXmlEntities(m[1])).join(''));
    }
  }

  const rows: string[][] = [];
  const rowMatches = Array.from(sheetXml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/gi));
  for (const r of rowMatches) {
    const rowCells: string[] = [];
    const cellMatches = Array.from(r[1].matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/gi));
    for (const c of cellMatches) {
      const attrs = c[1];
      const body = c[2];
      const typeMatch = /t="([^"]+)"/.exec(attrs);
      const cellType = typeMatch ? typeMatch[1] : '';
      const vMatch = /<v[^>]*>([\s\S]*?)<\/v>/i.exec(body);
      const isMatch = /<t[^>]*>([\s\S]*?)<\/t>/i.exec(body);

      let value = '';
      if (cellType === 's' && vMatch) {
        const idx = Number(vMatch[1]);
        value = sharedStrings[idx] ?? '';
      } else if (isMatch) {
        value = decodeXmlEntities(isMatch[1]);
      } else if (vMatch) {
        value = decodeXmlEntities(vMatch[1]);
      }
      rowCells.push(value.trim());
    }
    if (rowCells.some(Boolean)) rows.push(rowCells);
  }
  return rows;
}

function extractReadablePdfLines(buffer: ArrayBuffer): string[] {
  const bytes = new Uint8Array(buffer);
  const rawLatin = new TextDecoder('latin1').decode(bytes);
  const lines: string[] = [];

  // Extract parenthesized PDF text literals inside BT...ET blocks
  const literalMatches = Array.from(rawLatin.matchAll(/\(([^()]{2,300})\)\s*Tj/g));
  for (const m of literalMatches) {
    const text = m[1].replace(/\\([()\\])/g, '$1').trim();
    if (text && /[a-zA-Z0-9\u0600-\u06FF]/.test(text)) {
      lines.push(text);
    }
  }

  // Fallback: extract UTF-8/Arabic readable sequences if uncompressed
  if (lines.length === 0) {
    const utf8Text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    const segments = utf8Text.match(/[\u0600-\u06FF0-9A-Za-z؟?.,:;()\-\s]{6,}/g) ?? [];
    for (const seg of segments) {
      const clean = seg.trim();
      if (clean && !/^(obj|endobj|stream|endstream|xref|trailer)/i.test(clean)) {
        lines.push(clean);
      }
    }
  }

  return lines.slice(0, 200);
}

function rowsToQuestions(rows: string[][]): TestQuestion[] {
  const questions: TestQuestion[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.every((c) => !c)) continue;
    // Skip obvious header row
    if (
      i === 0 &&
      /^(السؤال|question|المجال|البند)/i.test(row[0] ?? '')
    ) {
      continue;
    }
    const qText = row[0] || `سؤال ${questions.length + 1}`;
    const optLabel = row[1] || 'الإجابة';
    const score = Number(row[2] ?? 1);
    const mentalAge = row[3] ?? '';
    const interpretation = row[4] ?? '';

    let existingQ = questions.find((q) => q.text === qText);
    if (!existingQ) {
      existingQ = { id: uid('q'), text: qText, options: [] };
      questions.push(existingQ);
    }

    const opt: TestAnswerOption = {
      id: uid('opt'),
      label: optLabel,
      score: Number.isFinite(score) ? score : 0,
      mentalAgeEquivalent: mentalAge,
      interpretation,
    };
    existingQ.options.push(opt);
  }
  return questions;
}

export async function parseImportedTestFile(file: File): Promise<ImportedTestDraft> {
  const fileName = file.name;
  const lower = fileName.toLowerCase();
  const baseTitle = fileName.replace(/\.[^.]+$/, '').trim();

  // 1. JSON
  if (lower.endsWith('.json')) {
    const text = await file.text();
    const parsed = JSON.parse(text) as Partial<{
      name: string;
      title: string;
      description: string;
      category: TestCategory;
      scoringMethod: string;
      questions: Array<{
        text?: string;
        question?: string;
        options?: Array<{
          label?: string;
          text?: string;
          score?: number;
          mentalAgeEquivalent?: string;
          interpretation?: string;
        }>;
      }>;
    }>;

    const questions: TestQuestion[] = (parsed.questions ?? []).map((q, idx) => ({
      id: uid('q'),
      text: String(q.text ?? q.question ?? `سؤال ${idx + 1}`),
      options: (q.options ?? []).map((o, oIdx) => ({
        id: uid('opt'),
        label: String(o.label ?? o.text ?? `خيار ${oIdx + 1}`),
        score: Number(o.score ?? oIdx),
        mentalAgeEquivalent: String(o.mentalAgeEquivalent ?? ''),
        interpretation: String(o.interpretation ?? ''),
      })),
    }));

    return {
      name: String(parsed.name ?? parsed.title ?? baseTitle),
      description: String(parsed.description ?? ''),
      category: parsed.category ?? 'غيره',
      scoringMethod: String(parsed.scoringMethod ?? 'مجموع درجات الخيارات'),
      questions,
      sourceFileName: fileName,
      sourceFileType: 'json',
    };
  }

  // 2. Image (.png, .jpg, .jpeg, .webp)
  if (/\.(png|jpe?g|webp|gif|bmp)$/i.test(lower)) {
    const dataUrl = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.readAsDataURL(file);
    });

    return {
      name: baseTitle,
      description: '',
      category: 'غيره',
      scoringMethod: 'مجموع درجات الخيارات',
      questions: [
        {
          id: uid('q'),
          text: '',
          options: [
            {
              id: uid('opt'),
              label: 'خيار 1',
              score: 1,
              mentalAgeEquivalent: '',
              interpretation: '',
            },
          ],
        },
      ],
      sourceFileName: fileName,
      sourceFileType: 'image',
      imagePreviewDataUrl: dataUrl,
    };
  }

  // 3. Word (.docx / .doc / .txt)
  if (lower.endsWith('.docx') || lower.endsWith('.doc') || lower.endsWith('.txt')) {
    const buffer = await file.arrayBuffer();
    let lines: string[] = [];

    if (lower.endsWith('.docx')) {
      const entries = await extractZipTextEntries(buffer, ['word/document.xml']);
      if (entries['word/document.xml']) {
        lines = extractLinesFromDocxXml(entries['word/document.xml']);
      }
    }
    if (lines.length === 0) {
      const rawText = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
      lines = rawText.split(/\r?\n/).filter((l) => l.trim().length > 1);
    }

    return {
      name: baseTitle,
      description: '',
      category: 'غيره',
      scoringMethod: 'مجموع درجات الخيارات',
      questions: parseLinesToQuestions(lines),
      sourceFileName: fileName,
      sourceFileType: 'word',
    };
  }

  // 4. Excel (.xlsx / .csv / .tsv)
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv') || lower.endsWith('.tsv')) {
    if (lower.endsWith('.csv') || lower.endsWith('.tsv')) {
      const text = await file.text();
      const rows = text
        .split(/\r?\n/)
        .filter((l) => l.trim())
        .map((l) => (lower.endsWith('.tsv') ? l.split('\t') : parseCsvRow(l)));
      return {
        name: baseTitle,
        description: '',
        category: 'غيره',
        scoringMethod: 'مجموع درجات الخيارات',
        questions: rowsToQuestions(rows),
        sourceFileName: fileName,
        sourceFileType: 'excel',
      };
    }

    const buffer = await file.arrayBuffer();
    const entries = await extractZipTextEntries(buffer, [
      'xl/sharedStrings.xml',
      'xl/worksheets/sheet1.xml',
    ]);
    const sheetXml = entries['xl/worksheets/sheet1.xml'] ?? '';
    const rows = sheetXml
      ? extractRowsFromXlsxXml(entries['xl/sharedStrings.xml'] ?? '', sheetXml)
      : [];

    return {
      name: baseTitle,
      description: '',
      category: 'غيره',
      scoringMethod: 'مجموع درجات الخيارات',
      questions: rowsToQuestions(rows),
      sourceFileName: fileName,
      sourceFileType: 'excel',
    };
  }

  // 5. PDF (.pdf)
  if (lower.endsWith('.pdf')) {
    const buffer = await file.arrayBuffer();
    const lines = extractReadablePdfLines(buffer);
    return {
      name: baseTitle,
      description: '',
      category: 'غيره',
      scoringMethod: 'مجموع درجات الخيارات',
      questions: parseLinesToQuestions(lines),
      sourceFileName: fileName,
      sourceFileType: 'pdf',
    };
  }

  throw new Error('صيغة الملف غير مدعومة. يرجى رفع Word أو Excel أو PDF أو JSON أو صورة.');
}
