import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import sharp from 'sharp';
import { brandSlide } from '../media';
import { probeVideo, renderPreviewVideo } from '../../productAgent/video/render';

it('renders a real 12-second 9:16 MP4 derivative with Georgian brand overlays', async () => {
  const image = await sharp({ create: { width: 800, height: 1000, channels: 3, background: '#c8b496' } }).jpeg().toBuffer();
  const slides = await Promise.all(['ახალი კოლექცია', 'დეტალები ახლოდან', 'ფერების შეხამება', 'ზომების გზამკვლევი', 'აღმოაჩინეთ პროდუქტი'].map(label => brandSlide(image, label)));
  const { mp4 } = await renderPreviewVideo(slides, { id: 'portrait', width: 1080, height: 1920 }, { targetSeconds: 12, timeoutMs: 210000 });
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'cmo-video-verify-'));
  const file = path.join(directory, 'reel.mp4');
  try {
    await fs.writeFile(file, mp4);
    const probe = await probeVideo(file);
    expect(probe).toMatchObject({ codec: 'h264', pixFmt: 'yuv420p', width: 1080, height: 1920, fps: 30 });
    expect(Math.abs(probe.durationSeconds - 12)).toBeLessThan(0.15);
  } finally { await fs.unlink(file); await fs.rmdir(directory); }
}, 240000);
