import { runModelCompletion } from './modelCatalog.ts';

export interface ColumnSummary {
  name: string;
  type: 'numeric' | 'categorical' | 'mixed';
  count: number;
  missing: number;
  unique: number;
  min?: number;
  max?: number;
  mean?: number;
  median?: number;
  stdDev?: number;
  topValues?: Array<{ label: string; count: number }>;
}

export interface CorrelationPair {
  colA: string;
  colB: string;
  r: number;
}

export interface OutlierEntry {
  column: string;
  rowIndex: number;
  value: number;
  zScore: number;
}

export interface ChartSuggestion {
  title: string;
  type: 'bar' | 'line';
  labels: string[];
  values: number[];
  unit?: string;
}

export interface DataAnalysisResult {
  rowCount: number;
  columnCount: number;
  columns: ColumnSummary[];
  correlations: CorrelationPair[];
  outliers: OutlierEntry[];
  charts: ChartSuggestion[];
  sampleRows: Array<Record<string, string | number | null>>;
  insights: string;
  modelUsed?: string;
}

function parseDelimitedLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function parseTabularInput(input: {
  data?: string;
  rows?: Array<Record<string, unknown>>;
}): { headers: string[]; rows: Array<Record<string, string | number | null>> } {
  if (Array.isArray(input.rows) && input.rows.length > 0) {
    const headerSet = new Set<string>();
    for (const r of input.rows.slice(0, 5000)) {
      if (r && typeof r === 'object') {
        Object.keys(r).forEach((k) => headerSet.add(k));
      }
    }
    const headers = Array.from(headerSet).slice(0, 40);
    const rows = input.rows.slice(0, 5000).map((r) => {
      const clean: Record<string, string | number | null> = {};
      for (const h of headers) {
        const val = r[h];
        if (val === null || val === undefined || val === '') clean[h] = null;
        else if (typeof val === 'number' && Number.isFinite(val)) clean[h] = val;
        else clean[h] = String(val);
      }
      return clean;
    });
    return { headers, rows };
  }

  const raw = (input.data || '').trim();
  if (!raw) {
    throw new Error('Provide CSV, TSV, or JSON tabular data to analyze.');
  }

  if (raw.startsWith('[') || raw.startsWith('{')) {
    const parsed = JSON.parse(raw) as unknown;
    const arr = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { data?: unknown[] }).data)
        ? (parsed as { data: unknown[] }).data
        : null;
    if (arr && arr.length > 0 && typeof arr[0] === 'object' && arr[0] !== null) {
      return parseTabularInput({ rows: arr as Array<Record<string, unknown>> });
    }
    throw new Error('JSON input must be a non-empty array of row objects.');
  }

  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new Error('Tabular data must include a header row and at least one data row.');
  }

  const delimiter = lines[0].includes('\t') ? '\t' : lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  const headers = parseDelimitedLine(lines[0], delimiter)
    .map((h, i) => h || `column_${i + 1}`)
    .slice(0, 40);

  const rows: Array<Record<string, string | number | null>> = [];
  for (let i = 1; i < Math.min(lines.length, 5001); i++) {
    const vals = parseDelimitedLine(lines[i], delimiter);
    const row: Record<string, string | number | null> = {};
    for (let c = 0; c < headers.length; c++) {
      const cell = (vals[c] ?? '').trim();
      if (!cell) {
        row[headers[c]] = null;
      } else {
        const numericCandidate = cell.replace(/[$€£,%\s]/g, '');
        if (/^-?\d+(\.\d+)?$/.test(numericCandidate) && numericCandidate.length <= 18) {
          row[headers[c]] = Number(numericCandidate);
        } else {
          row[headers[c]] = cell;
        }
      }
    }
    rows.push(row);
  }
  return { headers, rows };
}

function round(val: number, decimals = 2): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

function pearson(xs: number[], ys: number[]): number | null {
  if (xs.length < 3 || xs.length !== ys.length) return null;
  const n = xs.length;
  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const denom = Math.sqrt(denX * denY);
  if (denom === 0) return null;
  return num / denom;
}

export async function analyzeTabularData(opts: {
  data?: string;
  rows?: Array<Record<string, unknown>>;
  question?: string;
  model?: string;
}): Promise<DataAnalysisResult> {
  const { headers, rows } = parseTabularInput({ data: opts.data, rows: opts.rows });

  const columns: ColumnSummary[] = [];
  const numericCols: Array<{ name: string; values: Array<number | null>; mean: number; stdDev: number }> = [];
  const outliers: OutlierEntry[] = [];
  const charts: ChartSuggestion[] = [];

  for (const col of headers) {
    const rawVals = rows.map((r) => r[col]);
    const nonNull = rawVals.filter((v): v is string | number => v !== null);
    const missing = rawVals.length - nonNull.length;
    const unique = new Set(nonNull.map((v) => String(v))).size;
    const numericVals = nonNull
      .map((v) => (typeof v === 'number' ? v : Number(String(v).replace(/[$€£,%\s]/g, ''))))
      .filter((n) => Number.isFinite(n));

    const isNumeric = nonNull.length > 0 && numericVals.length >= nonNull.length * 0.8;

    if (isNumeric && numericVals.length > 0) {
      const sorted = [...numericVals].sort((a, b) => a - b);
      const min = sorted[0];
      const max = sorted[sorted.length - 1];
      const mean = numericVals.reduce((a, b) => a + b, 0) / numericVals.length;
      const mid = Math.floor(sorted.length / 2);
      const median = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
      const variance =
        numericVals.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / numericVals.length;
      const stdDev = Math.sqrt(variance);

      columns.push({
        name: col,
        type: numericVals.length === nonNull.length ? 'numeric' : 'mixed',
        count: nonNull.length,
        missing,
        unique,
        min: round(min),
        max: round(max),
        mean: round(mean),
        median: round(median),
        stdDev: round(stdDev),
      });

      const aligned = rawVals.map((v) => {
        if (typeof v === 'number' && Number.isFinite(v)) return v;
        if (typeof v === 'string') {
          const n = Number(v.replace(/[$€£,%\s]/g, ''));
          return Number.isFinite(n) ? n : null;
        }
        return null;
      });
      numericCols.push({ name: col, values: aligned, mean, stdDev });

      if (stdDev > 0) {
        aligned.forEach((v, idx) => {
          if (v === null) return;
          const z = (v - mean) / stdDev;
          if (Math.abs(z) >= 2.5 && outliers.length < 15) {
            outliers.push({
              column: col,
              rowIndex: idx + 1,
              value: round(v),
              zScore: round(z),
            });
          }
        });
      }
    } else {
      const freq = new Map<string, number>();
      for (const v of nonNull) {
        const key = String(v).slice(0, 48);
        freq.set(key, (freq.get(key) || 0) + 1);
      }
      const topValues = Array.from(freq.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([label, count]) => ({ label, count }));
      columns.push({
        name: col,
        type: 'categorical',
        count: nonNull.length,
        missing,
        unique,
        topValues,
      });
    }
  }

  // Compute correlations across numeric columns
  const correlations: CorrelationPair[] = [];
  for (let i = 0; i < numericCols.length; i++) {
    for (let j = i + 1; j < numericCols.length; j++) {
      const xs: number[] = [];
      const ys: number[] = [];
      for (let r = 0; r < rows.length; r++) {
        const a = numericCols[i].values[r];
        const b = numericCols[j].values[r];
        if (a !== null && b !== null) {
          xs.push(a);
          ys.push(b);
        }
      }
      const rVal = pearson(xs, ys);
      if (rVal !== null && Number.isFinite(rVal)) {
        correlations.push({
          colA: numericCols[i].name,
          colB: numericCols[j].name,
          r: round(rVal, 3),
        });
      }
    }
  }
  correlations.sort((a, b) => Math.abs(b.r) - Math.abs(a.r));

  // Build ready-to-render charts
  const firstCat = columns.find((c) => c.type === 'categorical' && c.topValues && c.topValues.length > 0);
  if (firstCat && firstCat.topValues) {
    charts.push({
      title: `Top ${firstCat.name} Distribution`,
      type: 'bar',
      labels: firstCat.topValues.map((t) => t.label),
      values: firstCat.topValues.map((t) => t.count),
      unit: 'rows',
    });
  }
  const firstNum = numericCols[0];
  if (firstNum) {
    const labelCol = headers.find((h) => h !== firstNum.name && columns.find((c) => c.name === h)?.type === 'categorical');
    const sliceLen = Math.min(rows.length, 16);
    const labels = rows.slice(0, sliceLen).map((r, i) => (labelCol && r[labelCol] ? String(r[labelCol]).slice(0, 18) : `Row ${i + 1}`));
    const values = firstNum.values.slice(0, sliceLen).map((v) => (v === null ? 0 : round(v)));
    charts.push({
      title: `${firstNum.name} Series`,
      type: sliceLen > 6 ? 'line' : 'bar',
      labels,
      values,
    });
  }

  let insights = 'Statistical analysis completed directly from your dataset.';
  let modelUsed: string | undefined;

  try {
    const digest = {
      rowCount: rows.length,
      columnCount: headers.length,
      columns: columns.map((c) => ({
        name: c.name,
        type: c.type,
        missing: c.missing,
        min: c.min,
        max: c.max,
        mean: c.mean,
        median: c.median,
        topValues: c.topValues?.slice(0, 5),
      })),
      topCorrelations: correlations.slice(0, 5),
      outliers: outliers.slice(0, 5),
    };
    const aiRes = await runModelCompletion({
      model: opts.model,
      systemInstruction:
        'You are a concise, precise data analyst. Write 4-6 crisp bullet insights strictly grounded in the provided dataset statistics. Do not invent numbers. Highlight trends, anomalies, correlations, and one concrete next step.',
      contents: `Dataset summary:\n${JSON.stringify(digest, null, 2)}\n\nUser question: ${opts.question || 'Provide key insights and recommendations.'}`,
    });
    if (aiRes.text) {
      insights = aiRes.text;
      modelUsed = aiRes.modelUsed;
    }
  } catch {
    // Keep grounded statistical summary if no AI provider is configured
    const summaryParts = [
      `• Analyzed **${rows.length} rows** across **${headers.length} columns**.`,
    ];
    if (correlations[0]) {
      summaryParts.push(
        `• Strongest correlation: **${correlations[0].colA}** vs **${correlations[0].colB}** (r = ${correlations[0].r}).`,
      );
    }
    if (outliers.length > 0) {
      summaryParts.push(`• Detected **${outliers.length} potential outlier(s)** (|z| >= 2.5).`);
    }
    insights = summaryParts.join('\n');
  }

  return {
    rowCount: rows.length,
    columnCount: headers.length,
    columns,
    correlations: correlations.slice(0, 12),
    outliers,
    charts,
    sampleRows: rows.slice(0, 12),
    insights,
    modelUsed,
  };
}
