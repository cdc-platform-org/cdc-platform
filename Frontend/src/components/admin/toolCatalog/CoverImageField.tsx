/** Cover image of a tool card. Saved with the rest of the catalog (the "Save changes" button of /admin/tools). */
import { uploadCmsImage } from '../../../services/siteContentService';
import { resolveBlogImageUrl } from '../../../services/blogService';
import ImageField from '../imageField/ImageField';
import { L, toolCoverSpec } from '../imageField/imageSpecs';

export default function CoverImageField({ value, onChange }: { value?: string; onChange: (url: string) => void }) {
  return (
    <ImageField
      label={L('ქავერის ფოტო (ცარიელი = ხატულა)', 'Cover image (empty = icon)')}
      spec={toolCoverSpec()}
      value={value ?? ''}
      onChange={onChange}
      onUpload={uploadCmsImage}
      resolveSrc={resolveBlogImageUrl}
    />
  );
}
