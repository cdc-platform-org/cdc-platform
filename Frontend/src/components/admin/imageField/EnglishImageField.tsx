/**
 * English twin of a Georgian banner image (course card / course hero): an upload field plus a button that draws the English
 * banner from the Georgian one (same look, English text). The result is only filled in; the caller's Save button stores it.
 * Used by CourseForm and the course agent's CourseImagesPanel.
 */
import { useState } from 'react';
import PrintedTextInput, { canGenerate, printedTextToInput, type PrintedText } from './PrintedTextInput';
import ImageField from './ImageField';
import AITranslateButton from '../AITranslateButton';
import { L, type ImageSpec } from './imageSpecs';
import { uploadCmsImage } from '../../../services/siteContentService';
import { resolveBlogImageUrl } from '../../../services/blogService';
import { bannerErrorMessage, localizeBanner, type LocalizeBannerInput } from '../../../services/bannerLocalizeService';

export default function EnglishImageField({ label, spec, kaUrl, value, onChange, texts }: {
  label: string;
  spec: ImageSpec;
  /** The Georgian image the English one is drawn from. */
  kaUrl: string;
  value: string;
  onChange: (url: string) => void;
  /** Georgian title of the record, offered as the first line of the printed text (the admin can change it). */
  texts?: Omit<LocalizeBannerInput, 'sourceUrl'>;
}) {
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [typed, setTyped] = useState<PrintedText | null>(null);
  // Until the admin edits the box it follows the record's Georgian title.
  const printed: PrintedText = typed ?? { text: texts?.titleKa ?? '', noText: false };

  const generate = async () => {
    if (!kaUrl.trim() || generating || !canGenerate(printed)) return;
    setGenerating(true);
    setError('');
    try {
      onChange((await localizeBanner({ titleEn: texts?.titleEn, sourceUrl: kaUrl.trim(), ...printedTextToInput(printed) })).url);
    } catch (err) {
      setError(bannerErrorMessage(err, L('EN ბანერის გენერაცია ვერ მოხერხდა.', 'Failed to generate the EN banner.')));
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="space-y-2">
      <ImageField label={label} spec={spec} value={value} onChange={onChange} onUpload={uploadCmsImage} resolveSrc={resolveBlogImageUrl} />
      {kaUrl.trim() && <PrintedTextInput value={printed} onChange={setTyped} />}
      <div className="flex flex-wrap items-center gap-2">
        {kaUrl.trim() ? (
          <AITranslateButton onClick={generate} loading={generating} disabled={!canGenerate(printed)} label={L('✨ EN ბანერის გენერაცია (KA-დან)', '✨ Generate EN banner from KA')}
            loadingLabel={L('გენერირდება...', 'Generating...')} className="!mb-0" />
        ) : (
          <span className="text-xs text-gray-500">{L('EN გენერაციისთვის ჯერ ქართული სურათი ატვირთეთ.', 'Upload the Georgian image first to generate the EN one.')}</span>
        )}
        {error && <span role="alert" className="text-xs text-red-600">{error}</span>}
      </div>
    </div>
  );
}
