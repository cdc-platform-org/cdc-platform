/** Cover image of a tool card. Saved with the rest of the catalog (the "Save changes" button of /admin/tools). */
import { useState } from 'react';
import { bannerErrorMessage, localizeBanner } from '../../../services/bannerLocalizeService';
import { uploadCmsImage } from '../../../services/siteContentService';
import { resolveBlogImageUrl } from '../../../services/blogService';
import ImageField from '../imageField/ImageField';
import AITranslateButton from '../AITranslateButton';
import { L, toolCoverSpec } from '../imageField/imageSpecs';

export interface BannerTranslateContext {
  titleKa?: string;
  titleEn?: string;
  descriptionKa?: string;
  descriptionEn?: string;
  badgeKa?: string;
  badgeEn?: string;
}

export default function CoverImageField({
  value,
  valueEn,
  onChange,
  onChangeEn,
  bannerContext,
}: {
  value?: string;
  valueEn?: string;
  onChange: (url: string) => void;
  onChangeEn?: (url: string) => void;
  bannerContext?: BannerTranslateContext;
}) {
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState('');

  const handleGenerateEnBanner = async () => {
    if (!onChangeEn || generating) return;
    setGenerating(true);
    setGenError('');
    try {
      // With a Georgian banner the English one is drawn from it (same look); without one the server makes a fresh banner.
      const res = await localizeBanner({ ...(bannerContext ?? {}), ...(value ? { sourceUrl: value } : {}) });
      if (res.url) onChangeEn(res.url);
    } catch (err) {
      setGenError(bannerErrorMessage(err, L('EN ბანერის გენერაცია ვერ მოხერხდა.', 'Failed to generate EN banner.')));
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="grid md:grid-cols-2 gap-4">
        <ImageField
          label={L('ქავერის ფოტო — KA (ცარიელი = ხატულა)', 'Cover image — KA (empty = icon)')}
          spec={toolCoverSpec()}
          value={value ?? ''}
          onChange={onChange}
          onUpload={uploadCmsImage}
          resolveSrc={resolveBlogImageUrl}
        />
        {onChangeEn && (
          <div className="space-y-2">
            <ImageField
              label={L('ქავერის ფოტო — EN (ყველა სხვა ენისთვის)', 'Cover image — EN (all other languages)')}
              spec={toolCoverSpec()}
              value={valueEn ?? ''}
              onChange={onChangeEn}
              onUpload={uploadCmsImage}
              resolveSrc={resolveBlogImageUrl}
            />
            <div className="flex flex-wrap items-center gap-2">
              <AITranslateButton
                onClick={handleGenerateEnBanner}
                loading={generating}
                label={L('✨ EN ბანერის გენერაცია (KA-დან)', '✨ Generate EN Banner from KA')}
                loadingLabel={L('გენერირდება...', 'Generating...')}
                className="!mb-0"
              />
              {genError && <span className="text-xs text-red-600">{genError}</span>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
