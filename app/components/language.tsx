import { FormProgress } from './ui.tsx';
import { useEffect, useState } from 'react';
import { useLocation, useRevalidator } from 'react-router';
import { Icon } from './icon.tsx';
import { Button, ErrorMessage, Field, Modal, Select } from './ui.tsx';

const basic = ['en', 'es', 'ca', 'eo', 'gl', 'hr'];

const extended = [
  'ar',
  'bn',
  'bg',
  'cs',
  'da',
  'de',
  'el',
  'fa',
  'fi',
  'fr',
  'gu',
  'ha',
  'he',
  'hi',
  'hu',
  'id',
  'ig',
  'it',
  'ja',
  'ko',
  'mr',
  'ms',
  'nl',
  'no',
  'pa',
  'pl',
  'pt',
  'ro',
  'ru',
  'sq',
  'sv',
  'sw',
  'ta',
  'te',
  'th',
  'tr',
  'uk',
  'ur',
  'vi',
  'yo',
  'zh-CN',
  'zh-TW',
];

const originals = new WeakMap<Node, { source: string; shown: string }>();

const cache = new Map<string, Map<string, string>>();

export function LanguageChooser({
  enabled,
  excluded,
}: {
  enabled: boolean;
  excluded: boolean;
}) {
  const [language, setLanguage] = useState('en');
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [translating, setTranslating] = useState(false);
  const location = useLocation();
  const revalidator = useRevalidator();
  const choices = enabled ? [...basic, ...extended] : basic;
  useEffect(() => {
    try {
      const saved = localStorage.getItem('vc-reading-language');
      if (saved && choices.includes(saved)) setLanguage(saved);
    } catch {}
  }, []);
  useEffect(() => {
    if (revalidator.state !== 'idle') return;
    const target = excluded ? 'en' : language;
    const controller = new AbortController();
    let live = true;
    document.documentElement.lang = target;
    document.documentElement.dir = ['ar', 'he', 'fa', 'ur'].includes(target)
      ? 'rtl'
      : 'ltr';
    const translate = async () => {
      const nodes: { node: Node; record: { source: string; shown: string } }[] = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const parent = node.parentElement;
        if (
          !node.nodeValue?.trim() ||
          !parent ||
          parent.closest(
            'script,style,svg,input,textarea,option,[translate="no"],.brand,#account,.document-name,.note-text,dialog,#toast,[role="status"]',
          )
        )
          continue;
        let record = originals.get(node);
        if (!record || node.nodeValue !== record.shown) {
          record = { source: node.nodeValue, shown: node.nodeValue };
          originals.set(node, record);
        }
        nodes.push({ node, record });
      }
      const memo = cache.get(target) || new Map<string, string>();
      cache.set(target, memo);
      const phrases =
        target === 'en'
          ? []
          : [...new Set(nodes.map(({ record }) => record.source.trim()))].filter(
              (value) => !memo.has(value),
            );
      setTranslating(phrases.length > 0);
      while (phrases.length) {
        const batch: string[] = [];
        let length = 0;
        while (
          phrases.length &&
          batch.length < 64 &&
          length + phrases[0].length <= 6000
        ) {
          const phrase = phrases.shift();
          if (phrase === undefined) break;
          batch.push(phrase);
          length += phrase.length;
        }
        if (!batch.length) {
          phrases.shift();
          continue;
        }
        const response = await fetch('/api/translate', {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phrases: batch, target }),
        });
        const result = (await response.json()) as {
          translations?: string[];
          error?: string;
        };
        if (
          !response.ok ||
          !result.translations ||
          result.translations.length !== batch.length
        )
          throw new Error(result.error || 'Translation is unavailable.');
        const translations = result.translations;
        batch.forEach((phrase, index) => memo.set(phrase, translations[index]));
      }
      if (!live) return;
      for (const { node, record } of nodes) {
        if (!node.isConnected || node.nodeValue !== record.shown) continue;
        const value = target === 'en' ? record.source : memo.get(record.source.trim());
        if (value !== undefined)
          node.nodeValue = record.shown =
            target === 'en'
              ? value
              : record.source.replace(record.source.trim(), () => value);
      }
    };
    void translate()
      .catch((error) => {
        if (live && error.name !== 'AbortError') setError(error.message);
      })
      .finally(() => {
        if (live) setTranslating(false);
      });
    return () => {
      live = false;
      controller.abort();
    };
  }, [language, location.key, revalidator.state, excluded]);
  if (excluded) return null;
  return (
    <>
      <Button
        className="text-action"
        id="language-button"
        translate="no"
        aria-label="Website language"
        onClick={() => setOpen(true)}
      >
        <Icon name="language" />
        <span>Language</span>
      </Button>
      {open && (
        <Modal title="Website language" onClose={() => setOpen(false)}>
          <Field label="Reading language">
            <Select
              name="reading-language"
              searchable
              value={language}
              onChange={(value) => {
                setLanguage(value);
                setError('');
                try {
                  localStorage.setItem('vc-reading-language', value);
                } catch {}
              }}
              options={choices.map((code) => [
                code,
                new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code,
              ])}
            />
          </Field>
          {translating && <FormProgress label="Translating page text" />}
          <ErrorMessage message={error} />
          <Button onClick={() => setOpen(false)}>Done</Button>
        </Modal>
      )}
    </>
  );
}
