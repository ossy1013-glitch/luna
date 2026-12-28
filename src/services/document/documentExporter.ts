import { saveAs } from 'file-saver';
import type { DocumentSpec, SpreadsheetSpec } from '../../types/luna';
import { sanitizeFileSlug } from './documentFormatter';
import { generatePDF, generatePDFBlob } from './generatePDF';
import { generateWord, generateWordBlob } from './generateWord';

export { generateWord, generateWordBlob, generatePDF, generatePDFBlob };

export async function exportDocument(
  format: 'pdf' | 'docx',
  spec: Partial<DocumentSpec>,
  customFileName?: string,
): Promise<{ fileName: string; sizeBytes: number; warnings: string[] }> {
  const payload: Partial<DocumentSpec> =
    format === 'pdf' ? { ...spec, sources: undefined } : spec;
  if (format === 'docx') {
    return generateWord(payload, customFileName);
  }
  return generatePDF(payload, customFileName);
}

export async function exportSpreadsheet(
  spreadsheet: SpreadsheetSpec,
): Promise<{ fileName: string; sizeBytes: number }> {
  const res = await fetch('/api/documents/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      format: 'xlsx',
      spreadsheet,
    }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({} as { error?: string }));
    throw new Error(data.error || 'Excel export failed.');
  }
  const blob = await res.blob();
  const fileName = `${sanitizeFileSlug(spreadsheet.title, 'LunaAI-Spreadsheet')}.xlsx`;
  saveAs(blob, fileName);
  return { fileName, sizeBytes: blob.size };
}
