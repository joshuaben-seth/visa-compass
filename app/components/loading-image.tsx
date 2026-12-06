import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { Skeleton } from './skeleton.tsx';

/** Key this component by src when changing the displayed document. */
export function LoadingImage({
  label = 'Loading image',
  thumbnail = false,
  className = '',
  ...props
}: ComponentProps<'img'> & { label?: string; thumbnail?: boolean }) {
  const image = useRef<HTMLImageElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  useEffect(() => {
    setState(
      image.current?.complete
        ? image.current.naturalWidth > 0
          ? 'ready'
          : 'error'
        : 'loading',
    );
  }, [props.src]);
  return (
    <span className={'loading-image ' + className} aria-busy={state === 'loading'}>
      {state === 'loading' && <Skeleton inline label={label} variant="image" />}
      {state === 'error' && !thumbnail && (
        <span role="alert">
          This image could not be opened. You can still download the file.
        </span>
      )}
      <img
        {...props}
        ref={image}
        className={className}
        style={{ ...props.style, visibility: state === 'ready' ? 'visible' : 'hidden' }}
        onLoad={(event) => {
          setState('ready');
          props.onLoad?.(event);
        }}
        onError={(event) => {
          setState('error');
          props.onError?.(event);
        }}
      />
    </span>
  );
}
