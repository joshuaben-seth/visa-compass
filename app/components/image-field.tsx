import { Skeleton } from './skeleton.tsx';
import { encodeImage } from '@/lib/image.ts';
import { useRef, useState } from 'react';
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
  const [busy, setBusy] = useState(false);
  const revision = useRef(0);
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
          const current = ++revision.current;
          setBusy(Boolean(file));
          setError('');
          setImage('');
          if (!file) {
            input.setCustomValidity('');
            return;
          }
          input.setCustomValidity('Please wait while the image is prepared.');
          try {
            const encoded = await encodeImage(file, width, height);
            if (current !== revision.current) return;
            setImage(encoded);
            input.setCustomValidity('');
          } catch (failure) {
            if (current !== revision.current) return;
            const message =
              failure instanceof Error
                ? failure.message
                : 'This image could not be opened.';
            setError(message);
            input.setCustomValidity(message);
          } finally {
            if (current === revision.current) setBusy(false);
          }
        }}
      />
      {busy && <Skeleton variant="image" label={'Preparing ' + label.toLowerCase()} />}
      {image && <input name={name} type="hidden" value={image} />}
      <ErrorMessage message={error} />
    </>
  );
}
