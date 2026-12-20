import { Skeleton } from './skeleton.tsx';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { useEffect, useRef, useState } from 'react';
import { Button, ErrorMessage, Field, Input } from './ui.tsx';

export function PdfPreview({ url }: { url: string }) {
  const document = useRef<PDFDocumentProxy | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const unlock = useRef<((password: string) => void) | null>(null);
  const [password, setPassword] = useState('');
  const [needsPassword, setNeedsPassword] = useState(false);
  const [pages, setPages] = useState(0);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setBusy(true);
    setError('');
    setNeedsPassword(false);
    setPages(0);
    setPage(1);
    document.current = null;
    let destroy: (() => Promise<void>) | undefined;
    const load = async () => {
      const response = await fetch(url, {
        signal: controller.signal,
        cache: 'no-store',
        redirect: 'error',
      });
      if (!response.ok) throw new Error('This document could not be opened.');
      const pdf = await import('pdfjs-dist');
      if (controller.signal.aborted) return;
      pdf.GlobalWorkerOptions.workerSrc = workerUrl;
      const loading = pdf.getDocument({
        data: await response.arrayBuffer(),
        useWasm: false,
        maxImageSize: 16_000_000,
      });
      destroy = () => loading.destroy();
      loading.onPassword = (accept: (password: string) => void) => {
        unlock.current = accept;
        setNeedsPassword(true);
        setBusy(false);
      };
      const loaded = await loading.promise;
      if (controller.signal.aborted) return;
      document.current = loaded;
      setNeedsPassword(false);
      setPages(loaded.numPages);
    };
    void load().catch((failure) => {
      if (!controller.signal.aborted) {
        setError(
          failure instanceof Error ? failure.message : 'This PDF could not be opened.',
        );
        setBusy(false);
      }
    });
    return () => {
      controller.abort();
      void destroy?.();
    };
  }, [url]);
  useEffect(() => {
    const target = canvas.current;
    const pdf = document.current;
    if (!target || !pdf || !pages) return;
    let cancelled = false;
    let render: RenderTask | undefined;
    setBusy(true);
    const draw = async () => {
      const sheet = await pdf.getPage(page);
      if (cancelled) return;
      const unit = sheet.getViewport({ scale: 1 });
      if (
        !Number.isFinite(unit.width) ||
        !Number.isFinite(unit.height) ||
        unit.width <= 0 ||
        unit.height <= 0
      )
        throw new Error('Invalid PDF page dimensions.');
      const viewport = sheet.getViewport({
        scale: Math.min(2000 / unit.width, 2800 / unit.height),
      });
      target.width = Math.ceil(viewport.width);
      target.height = Math.ceil(viewport.height);
      render = sheet.render({ canvas: target, viewport });
      await render.promise;
      if (!cancelled) setBusy(false);
    };
    void draw().catch(() => {
      if (!cancelled) {
        setError('This PDF page could not be displayed.');
        setBusy(false);
      }
    });
    return () => {
      cancelled = true;
      render?.cancel();
    };
  }, [page, pages]);
  return (
    <div className="document-preview" aria-busy={busy}>
      {needsPassword && (
        <div className="flow">
          <Field label="PDF password">
            <Input
              type="password"
              autoComplete="off"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </Field>
          <Button
            onClick={() => {
              setBusy(true);
              unlock.current?.(password);
            }}
          >
            Unlock PDF
          </Button>
        </div>
      )}
      {busy && (
        <Skeleton
          variant="document"
          label={
            pages ? 'Loading page ' + page + ' of ' + pages : 'Loading document preview'
          }
        />
      )}
      <ErrorMessage message={error} />
      <canvas
        ref={canvas}
        role="img"
        aria-label={'Page ' + page + ' of ' + pages}
        hidden={!pages || busy || Boolean(error)}
      />
      {pages > 0 && (
        <div className="row">
          <Button
            className="button button-outline"
            disabled={page === 1 || busy}
            onClick={() => setPage(page - 1)}
          >
            Previous page
          </Button>
          <span aria-live="polite">
            Page {page} of {pages}
          </span>
          <Button
            className="button button-outline"
            disabled={page === pages || busy}
            onClick={() => setPage(page + 1)}
          >
            Next page
          </Button>
        </div>
      )}
    </div>
  );
}
