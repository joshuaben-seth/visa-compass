import { useLocation } from 'react-router';

function helpUrl(path: string, title?: string) {
  const context = [
    'Hello, I would like help with this VisaCompass page.',
    title,
    'https://visacompass.app' + path,
  ]
    .filter(Boolean)
    .join('\n');
  return 'https://wa.me/2349132740937?text=' + encodeURIComponent(context);
}

export function WhatsAppHelp({
  title,
  className = 'button button-outline',
  children = 'Request manual help',
}: {
  title?: string;
  className?: string;
  children?: React.ReactNode;
}) {
  const location = useLocation();
  return (
    <a
      className={className}
      href={helpUrl(location.pathname, title)}
      target="_blank"
      rel="noreferrer"
      aria-label={
        className.includes('whatsapp-help') ? 'Contact us on WhatsApp' : undefined
      }
      title="Contact us on WhatsApp"
      onClick={(event) => {
        event.currentTarget.href = helpUrl(
          location.pathname,
          title || document.querySelector('main h1')?.textContent || document.title,
        );
      }}
    >
      {children}
    </a>
  );
}

export function WhatsAppHelpdesk() {
  return (
    <WhatsAppHelp className="whatsapp-help">
      <img src="/whatsapp.svg" width="60" height="60" alt="" />
    </WhatsAppHelp>
  );
}
