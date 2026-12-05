import { encodeImage } from '@/lib/image.ts';
import { useState } from 'react';
import { ErrorMessage, FileField } from './ui.tsx';

export function ImageField({
  name,
  label,
  width,
  height = width,
}: {
  name: string;
  label: string;
  width: number;
  height?: number;
}) {
  const [image, setImage] = useState('');
  const [error, setError] = useState('');
  return (
    <>
      <FileField
        name={name + '-file'}
        label={label}
        required={false}
        accept="image/jpeg,image/png,image/webp"
        onChange={async (event) => {
          const input = event.currentTarget;
          const file = input.files?.[0];
          setError('');
          setImage('');
          if (!file) {
            input.setCustomValidity('');
            return;
          }
          input.setCustomValidity('Please wait while the image is prepared.');
          try {
            setImage(await encodeImage(file, width, height));
            input.setCustomValidity('');
          } catch (failure) {
            const message =
              failure instanceof Error
                ? failure.message
                : 'This image could not be opened.';
            setError(message);
            input.setCustomValidity(message);
          }
        }}
      />
      {image && <input name={name} type="hidden" value={image} />}
      <ErrorMessage message={error} />
    </>
  );
}
