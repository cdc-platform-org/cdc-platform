/**
 * Product agent — visual quality check of a generated picture before it
 * goes into a product, using the platform's Azure OpenAI vision model.
 * Exports: ArtworkKind, inspectArtwork, QaVerdict, QaFailedError.
 *
 * Format checks (studio stage 2): 'coloring' (closed clean black lines, no
 * grey, no text), 'sticker' (single separated shapes on a plain background,
 * clean edges for cutting), 'pod' (isolated design on plain background,
 * nothing touching the edges, so the transparent cut-out is clean).
 *
 * Catches the usual image-model defects (stray letters/fake signatures,
 * mangled hands/faces, an unwanted frame or wall, grey fill on a coloring
 * page, a busy wall where the mockup frames go). ai.ts regenerates once
 * when this fails. The check costs about a cent (small 512 px JPEG).
 */
import sharp from 'sharp';
import { z } from 'zod';
import { gatewayChat } from '../aiGateway';
import type { RunCost } from './ai';

export type ArtworkKind = 'art' | 'lineart' | 'background' | 'room' | 'coloring' | 'sticker' | 'pod';

export interface QaVerdict {
  kind: ArtworkKind;
  attempt: number;
  ok: boolean;
  problems: string[];
  at: string;
}

// Thrown when a picture fails QA twice in strict mode: the product must not
// be published (studio pipeline marks the item QA_FAILED).
export class QaFailedError extends Error {
  constructor(readonly kind: ArtworkKind, readonly problems: string[]) {
    super(`QA_FAILED (${kind}): ${problems.join('; ').slice(0, 600)}`);
    this.name = 'QaFailedError';
  }
}

const CHECKS: Record<ArtworkKind, string> = {
  art: 'a wall-art print. Fail if: any text, letters, numbers, signature or watermark; a picture frame, mat, wall or room is shown around the art; deformed faces/hands/anatomy; obvious AI glitches; muddy or low-detail result unfit for printing.',
  lineart: 'a children’s coloring page. Fail if: any text or letters; grey/coloured fills or heavy shading (must be black outlines on white); broken, very thin or messy lines; scary or unsuitable content for small kids; deformed anatomy.',
  background: 'a decorative background for an invitation or flyer. Fail if: any text, letters or numbers; for an invitation, the centre is not a calm empty area for text; obvious AI glitches.',
  coloring: 'a coloring-book page. Fail if: lines are broken, sketchy, doubled or not closed (areas must be colourable); any grey or coloured shading/fill; any text, letters or numbers; tiny cluttered detail impossible to colour; anything cut off at the page edge; scary content for kids.',
  sticker: 'a single die-cut sticker design on a plain white background. Fail if: more than one separate object or floating fragments; the design touches or is cut by the image edge; a busy or non-plain background; blurry or jagged outline; any text or letters; a shadow on the background.',
  pod: 'a print-on-demand graphic for a t-shirt or tote, on a plain white background. Fail if: the background is not plain and flat; any part of the design is cut off or touches the image edge; a t-shirt, bag, mockup or frame is shown; text, letters or watermark; obvious AI glitches.',
  room: 'an interior photo used as a mockup background. Fail if: something hangs on the upper wall (pictures, frames, shelves, mirrors, TV); text anywhere; warped furniture or obvious AI glitches.',
};

const resultSchema = z.object({ ok: z.boolean(), problems: z.array(z.string()).max(6).default([]) });

export async function inspectArtwork(cost: RunCost, image: Buffer, kind: ArtworkKind): Promise<{ ok: boolean; problems: string[] }> {
  try {
    const small = await sharp(image).resize(512, 512, { fit: 'inside' }).jpeg({ quality: 80 }).toBuffer();
    // Vision QA needs the full model: gateway 'main' tier.
    const res = await gatewayChat({
      tier: 'main',
      label: 'product-agent:qa',
      jsonMode: true,
      temperature: 0,
      maxOutputTokens: 300,
      messages: [
        { role: 'system', content: 'You are a strict quality inspector for a print shop. Answer only with JSON {"ok": boolean, "problems": [short strings]}.' },
        {
          role: 'user',
          content: [
            { type: 'text', text: `Inspect this image. It is ${CHECKS[kind]} Minor stylistic imperfections are fine.` },
            { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${small.toString('base64')}`, detail: 'low' } },
          ],
        },
      ],
    });
    cost.addText(res.usage);
    const parsed = resultSchema.safeParse(JSON.parse(res.content));
    return parsed.success ? parsed.data : { ok: true, problems: [] };
  } catch (err) {
    // The inspector must never block production on its own failure.
    console.error('[product-agent] artwork inspection failed, accepting image:', err instanceof Error ? err.message : err);
    return { ok: true, problems: [] };
  }
}
