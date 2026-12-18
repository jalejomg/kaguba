import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

// Number of pages to ignore at the beginning and end of each PDF.
const PAGES_TO_SKIP_AT_START = 4;
const PAGES_TO_SKIP_AT_END = 14;

// Set this to false if the output should preserve the capitalization in the PDF.
const CONVERT_WORDS_TO_LOWERCASE = true;

/**
 * Read the text from the requested PDF pages and write its unique words to a CSV.
 * Usage: node extract-words.js <input.pdf> [output.csv]
 */
async function main() {
  const [inputArgument, outputArgument, ...extraArguments] = process.argv.slice(2);

  if (!inputArgument || extraArguments.length > 0) {
    throw new Error('Usage: node extract-words.js <input.pdf> [output.csv]');
  }

  const inputPath = path.resolve(inputArgument);
  const outputPath = outputArgument
    ? path.resolve(outputArgument)
    : path.join(path.dirname(inputPath), `${path.basename(inputPath, path.extname(inputPath))}.csv`);

  if (inputPath === outputPath) {
    throw new Error('The output CSV path must be different from the input PDF path.');
  }

  const pdfData = new Uint8Array(await readFile(inputPath));
  const pdf = await getDocument({ data: pdfData }).promise;

  try {
    const firstPage = PAGES_TO_SKIP_AT_START + 1;
    const lastPage = pdf.numPages - PAGES_TO_SKIP_AT_END;

    if (lastPage < firstPage) {
      throw new Error(
        `The PDF has ${pdf.numPages} pages; it must have at least ${PAGES_TO_SKIP_AT_START + PAGES_TO_SKIP_AT_END + 1} pages to leave any pages to process.`,
      );
    }

    const words = new Set();

    // PDF.js page numbers start at 1, so these bounds directly exclude the requested pages.
    for (let pageNumber = firstPage; pageNumber <= lastPage; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const textContent = await page.getTextContent();
      let pageText = '';

      // Text items retain their own spaces; hasEOL marks a line break between items.
      for (const item of textContent.items) {
        if (typeof item.str !== 'string') {
          continue;
        }

        pageText += item.str;
        if (item.hasEOL) {
          pageText += '\n';
        }
      }

      // Words are separated only on whitespace. Remove everything that is not a
      // letter at the edges (punctuation, numbers such as verse or page numbers
      // glued to a word like "12el"), while retaining letters (including accents)
      // and internal punctuation.
      for (const rawWord of pageText.split(/\s+/u)) {
        let word = rawWord.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');

        // Skip numbers (they become empty after trimming) and any remaining
        // token that still has a digit inside it, so only real words are added.
        if (!word || /\p{N}/u.test(word)) {
          continue;
        }

        if (CONVERT_WORDS_TO_LOWERCASE) {
          word = word.toLocaleLowerCase('es');
        }
        words.add(word);
      }

      page.cleanup();
    }

    // Spanish collation keeps accented letters and ñ in their expected alphabetic order.
    const collator = new Intl.Collator('es');
    const sortedWords = [...words].sort((first, second) => collator.compare(first, second));
    const csv = ['word', ...sortedWords.map(toCsvCell)].join('\n') + '\n';

    await writeFile(outputPath, csv, 'utf8');
    console.log(`Wrote ${sortedWords.length} unique words to ${outputPath}`);
  } finally {
    await pdf.destroy();
  }
}

// Quote CSV values only when needed and escape any quote characters inside them.
function toCsvCell(value) {
  if (!/[",\r\n]/u.test(value)) {
    return value;
  }
  return `"${value.replaceAll('"', '""')}"`;
}

main().catch((error) => {
  console.error(`Error: ${error.message}`);
  process.exitCode = 1;
});