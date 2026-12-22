// Scanned PDFs, from the page images to what the caller is told. The PDF reader and the AI provider are faked; everything between them is
// real. Covers: every page carries the caller's azureOnly (companyCourse.ts), and an AI outage is never reported as a bad document.
import { AiAgentError, callTextModel } from '../../ai/aiAgentService';
import { extractTextFromFile } from '../sources/fileExtractors';
import { readSubmissionFile } from '../submissionContent';

const PAGES = 4;
jest.mock('pdf-parse', () => ({
  PDFParse: class {
    getText = async () => ({ text: '', total: PAGES }); // no text layer: a scan
    getInfo = async () => ({ total: PAGES });
    getScreenshot = async () => ({ pages: [{ data: new Uint8Array([1, 2, 3]) }] });
    destroy = async () => undefined;
  },
}));
jest.mock('../../ai/aiAgentService', () => ({ ...jest.requireActual('../../ai/aiAgentService'), callTextModel: jest.fn() }));

const textModel = jest.mocked(callTextModel);
const azureFlags = () => textModel.mock.calls.map((call) => call[3]?.azureOnly);
const scan = { buffer: Buffer.from('%PDF-1.4'), originalname: 'scan.pdf', mimetype: 'application/pdf' };
const extract = (azureOnly: boolean) => extractTextFromFile(scan.buffer, scan.originalname, scan.mimetype, { azureOnly });
const outage = () => new AiAgentError('The AI service is temporarily unavailable. Please retry.', 503);

beforeEach(() => {
  textModel.mockReset();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

it.each([true, false])('every page is read with the azureOnly of the caller (%s)', async (azureOnly) => {
  textModel.mockResolvedValue('{"text":"page text"}');
  await expect(extract(azureOnly)).resolves.toMatchObject({ ocrPages: PAGES, note: `OCR: ${PAGES} pages` });
  expect(azureFlags()).toEqual(Array(PAGES).fill(azureOnly));
});

it('says how many pages could not be read when some of them were', async () => {
  textModel.mockRejectedValueOnce(outage()).mockResolvedValue('{"text":"page text"}');
  const res = await extract(true);
  expect(res.note).toBe(`OCR: ${PAGES} pages, 1 could not be read`);
  expect(res.text).toContain('page text');
});

it('with the AI service down it fails with that reason, instead of an empty document whose pages are charged', async () => {
  textModel.mockRejectedValue(outage());
  await expect(extract(true)).rejects.toThrow('temporarily unavailable');
});

it("an employee's scan is not called damaged while the AI service is down, and is read on Azure only", async () => {
  textModel.mockRejectedValue(outage());
  await expect(readSubmissionFile(scan, undefined, true)).rejects.toBeInstanceOf(AiAgentError);
  expect(new Set(azureFlags())).toEqual(new Set([true]));
});

it('a scan the model answered but could not read is still refused as unreadable', async () => {
  textModel.mockResolvedValue('{"text":""}');
  await expect(readSubmissionFile(scan)).rejects.toMatchObject({ status: 422, code: 'UNREADABLE_FILE' });
});
