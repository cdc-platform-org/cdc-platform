/**
 * Pictures for AI lesson videos: the platform's Azure image model through the shared AI gateway, cached on
 * disk by prompt. Any failure returns null and the slide draws its own SVG illustration instead.
 */
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { gatewayImage } from '../aiGateway';
import { isAzureImageConfigured } from '../ai/azureImageService';

const CACHE_DIR = path.join(os.tmpdir(), 'cdc-lesson-images');
// The gateway can queue behind other agents' image work; a lesson video should not wait for ever.
const WAIT_LIMIT_MS = 4 * 60_000;

const style = (subject: string) =>
  `High-end editorial photograph for an online course, cinematic soft light, shallow depth of field, deep navy and teal colour mood. Scene: ${subject}. ` +
  'Absolutely no text, letters, numbers, logos, watermarks or user-interface mock-ups. No recognisable real people.';

export async function lessonPhoto(imagePrompt: string | undefined): Promise<Buffer | null> {
  if (!imagePrompt || !isAzureImageConfigured()) return null;
  const prompt = style(imagePrompt);
  const file = path.join(CACHE_DIR, `${crypto.createHash('sha256').update(prompt).digest('hex')}.jpg`);
  const cached = await fs.promises.readFile(file).catch(() => null);
  if (cached && cached[0] === 0xff && cached[1] === 0xd8) return cached; // JPEG only

  // The gateway cannot be cancelled: a picture that arrives late is still paid for, so it is cached for the next run.
  const request = gatewayImage({ prompt, size: '1536x1024', quality: 'medium', outputFormat: 'jpeg' }, { label: 'lesson-video' }).then(
    async (result) => {
      if (!result.success) {
        console.error(`[lessonImages] no picture: ${result.errorClassification}`);
        return null;
      }
      console.log(`[lessonImages] picture made (${result.usage?.outputTokens ?? '?'} output tokens)`);
      await fs.promises.mkdir(CACHE_DIR, { recursive: true });
      await fs.promises.writeFile(file, result.buffer);
      return result.buffer;
    }
  ).catch((err) => {
    console.error(`[lessonImages] no picture: ${err instanceof Error ? err.message.slice(0, 200) : err}`);
    return null;
  });

  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), WAIT_LIMIT_MS); });
  return Promise.race([request, limit]).finally(() => clearTimeout(timer));
}
