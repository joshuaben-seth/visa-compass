import { LoadingImage } from './loading-image.tsx';
import { useState } from 'react';
import { PdfPreview } from './pdf-preview.tsx';
import { Button, Modal } from './ui.tsx';

export function DocumentLink({
  file,
  base = '/api/documents/',
}: {
  file: { id: string; name: string; mime?: string };
  base?: string;
}) {
  const [open, setOpen] = useState(false);
  const url = base + encodeURIComponent(file.id);
  const image = file.mime === 'image/jpeg' || file.mime === 'image/png';
  const extension =
    file.mime === 'application/pdf'
      ? 'PDF'
      : file.name.match(/\.([a-z0-9]{1,8})$/i)?.[1].toUpperCase() || 'FILE';
  return (
    <>
      <Button
        className="button text-action document-name"
        aria-haspopup="dialog"
        translate="no"
        onClick={() => setOpen(true)}
      >
        {image ? (
          <LoadingImage
            key={url}
            thumbnail
            className="document-thumbnail"
            src={url + '?preview=image'}
            alt=""
            loading="lazy"
            decoding="async"
          />
        ) : (
          <svg
            className="document-thumbnail file-glyph"
            viewBox="0 0 96 80"
            aria-hidden="true"
            focusable="false"
          >
            <path
              d="M23 5h34l16 16v54H23z M57 5v16h16"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            />
            <text x="48" y="54" textAnchor="middle">
              {extension}
            </text>
          </svg>
        )}
        <span className="document-label">{file.name}</span>
      </Button>
      {open && (
        <Modal
          title={file.name}
          size="large"
          onClose={() => setOpen(false)}
          actions={
            <a className="button button-outline" href={url} download>
              Download
            </a>
          }
        >
          {image ? (
            <div className="document-preview">
              <LoadingImage
                key={url}
                src={url + '?preview=image'}
                alt={file.name}
                label={'Loading ' + file.name}
              />
            </div>
          ) : file.mime === 'application/pdf' ? (
            <PdfPreview url={url} />
          ) : (
            <p>A preview is unavailable for this file. Download it to open it.</p>
          )}
        </Modal>
      )}
    </>
  );
}
