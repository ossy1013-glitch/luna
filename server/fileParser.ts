import JSZip from 'jszip';
import ExcelJS from 'exceljs';

export interface ParsedFileResult {
  fileName: string;
  format: string;
  extractedText: string;
  summaryMeta: {
    characterCount: number;
    sheetCount?: number;
    slideCount?: number;
  };
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function stripXmlTags(xml: string): string {
  const withBreaks = xml
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/a:p>/g, '\n')
    .replace(/<\/w:tr>/g, '\n')
    .replace(/<\/w:tc>/g, ' | ');
  const plain = withBreaks.replace(/<[^>]+>/g, '');
  return decodeXmlEntities(plain).replace(/\n{3,}/g, '\n\n').trim();
}

export async function extractStructuredFileText(
  fileName: string,
  mimeType: string,
  base64Data: string,
): Promise<ParsedFileResult> {
  const buffer = Buffer.from(base64Data, 'base64');
  const lower = fileName.toLowerCase();

  if (lower.endsWith('.docx') || mimeType.includes('wordprocessingml')) {
    const zip = await JSZip.loadAsync(buffer);
    const docXml = await zip.file('word/document.xml')?.async('string');
    const text = docXml ? stripXmlTags(docXml) : 'Unable to locate document.xml inside DOCX archive.';
    return {
      fileName,
      format: 'DOCX',
      extractedText: text.slice(0, 120000),
      summaryMeta: { characterCount: text.length },
    };
  }

  if (lower.endsWith('.pptx') || mimeType.includes('presentationml')) {
    const zip = await JSZip.loadAsync(buffer);
    const slideNames = Object.keys(zip.files)
      .filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
      .sort((a, b) => {
        const na = Number(a.match(/slide(\d+)\.xml/)?.[1] || 0);
        const nb = Number(b.match(/slide(\d+)\.xml/)?.[1] || 0);
        return na - nb;
      });
    const parts: string[] = [];
    for (let i = 0; i < slideNames.length; i++) {
      const xml = await zip.file(slideNames[i])?.async('string');
      if (xml) {
        parts.push(`--- Slide ${i + 1} ---\n${stripXmlTags(xml)}`);
      }
    }
    const text = parts.join('\n\n') || 'No slide XML content found.';
    return {
      fileName,
      format: 'PPTX',
      extractedText: text.slice(0, 120000),
      summaryMeta: { characterCount: text.length, slideCount: slideNames.length },
    };
  }

  if (lower.endsWith('.xlsx') || mimeType.includes('spreadsheetml')) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    const sheetsText: string[] = [];
    workbook.eachSheet((sheet) => {
      const rows: string[] = [];
      sheet.eachRow({ includeEmpty: false }, (row) => {
        const vals = (row.values as unknown[]).slice(1).map((cell) => {
          if (cell && typeof cell === 'object' && 'result' in cell) {
            return String((cell as { result?: unknown }).result ?? '');
          }
          if (cell && typeof cell === 'object' && 'text' in cell) {
            return String((cell as { text?: unknown }).text ?? '');
          }
          return cell == null ? '' : String(cell);
        });
        rows.push(vals.join(' | '));
      });
      sheetsText.push(`### Sheet: ${sheet.name}\n${rows.slice(0, 400).join('\n')}`);
    });
    const text = sheetsText.join('\n\n') || 'Empty spreadsheet.';
    return {
      fileName,
      format: 'XLSX',
      extractedText: text.slice(0, 120000),
      summaryMeta: { characterCount: text.length, sheetCount: workbook.worksheets.length },
    };
  }

  const plainText = buffer.toString('utf-8');
  const ext = lower.split('.').pop()?.toUpperCase() || 'TEXT';
  return {
    fileName,
    format: ext,
    extractedText: plainText.slice(0, 120000),
    summaryMeta: { characterCount: plainText.length },
  };
}
