import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FileLoader } from "./file.loader";

function createPdf(text: string): Uint8Array {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${44 + text.length - "Test PDF page".length} >>\nstream\nBT /F1 12 Tf 50 250 Td (${text}) Tj ET\nendstream`,
  ];
  let content = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(content));
    content += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = Buffer.byteLength(content);
  content += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) {
    content += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  content += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(content);
}

describe("FileLoader", () => {
  it("loads Markdown and extracts PDF page text", async () => {
    const directory = await mkdtemp(join(tmpdir(), "ingestion-file-"));
    try {
      const markdownPath = join(directory, "policy.md");
      const pdfPath = join(directory, "runbook.pdf");
      await writeFile(markdownPath, "# Policy\nPatch affected assets.");
      await writeFile(pdfPath, createPdf("Test PDF page"));
      const loader = new FileLoader();
      expect((await loader.load(markdownPath)).pages[0].text).toContain("Patch affected assets");
      const pdf = await loader.load(pdfPath);
      expect(pdf.pages[0].page).toBe(1);
      expect(pdf.pages[0].text).toContain("Test PDF page");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
