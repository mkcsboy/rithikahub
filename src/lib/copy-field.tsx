'use client';

import { t } from './messages';
import { FILE_ACCEPT } from './tickets';

const LONGEST_SIDE = 2000; // small print stays readable

// A phone photo of 3 MB becomes a few hundred KB. PDFs, and photos that would not shrink, stay as they are.
async function shrink(file: File) {
  if (!file.type.startsWith('image/')) return file;
  const picture = await createImageBitmap(file);
  const scale = Math.min(1, LONGEST_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  const draw = canvas.getContext('2d')!;
  draw.fillStyle = '#fff'; // JPEG has no transparency
  draw.fillRect(0, 0, canvas.width, canvas.height);
  draw.drawImage(picture, 0, 0, canvas.width, canvas.height);
  const small = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.8));
  return small && small.size < file.size ? new File([small], 'photo.jpg', { type: 'image/jpeg' }) : file;
}

export function CopyField() {
  return (
    <label>
      {t.copyFile}
      <input
        type="file"
        name="file"
        accept={FILE_ACCEPT}
        required
        onChange={async (event) => {
          const input = event.currentTarget;
          const file = input.files?.[0];
          if (!file) return;
          input.setCustomValidity(t.preparingPhoto); // holds the form back until done
          try {
            const list = new DataTransfer();
            list.items.add(await shrink(file));
            input.files = list.files;
          } catch {
            // an unreadable picture is sent as it is
          }
          input.setCustomValidity('');
        }}
      />
    </label>
  );
}
